import type {
  AuthoredCommitSample,
  AuthoredPrSample,
  CalendarDay,
  DailyRepoCommit,
  LanguageEntry,
  RawGitHubData,
  RawYearWindow,
  RepoMetadata,
  SnapshotConfig,
} from "./types.js";

const GRAPHQL_ENDPOINT = "https://api.github.com/graphql";
const MAX_RETRY_ATTEMPTS = 4;
const MIN_BISECT_DAYS = 7;
const MAX_REPOS_PER_WINDOW = 100;

interface GraphQLErrorItem {
  message: string;
  type?: string;
}

interface GraphQLResponse<T> {
  data?: T;
  errors?: GraphQLErrorItem[];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addDaysUtc(d: Date, days: number): Date {
  const next = new Date(d.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function buildMonthlySlices(start: Date, end: Date): Array<{ from: Date; to: Date }> {
  const slices: Array<{ from: Date; to: Date }> = [];
  let cursor = new Date(start.getTime());
  while (cursor.getTime() < end.getTime()) {
    const next = addDaysUtc(cursor, 30);
    const sliceEnd = next.getTime() < end.getTime() ? next : new Date(end.getTime());
    slices.push({ from: new Date(cursor.getTime()), to: sliceEnd });
    cursor = new Date(sliceEnd.getTime() + 1000);
  }
  return slices;
}

export class GitHubClient {
  private readonly token: string;
  private readonly fetchImpl: typeof fetch;

  constructor(token: string, fetchImpl: typeof fetch = fetch) {
    this.token = token;
    this.fetchImpl = fetchImpl;
  }

  async graphql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
    let lastError: Error | null = null;

    for (let attempt = 0; attempt < MAX_RETRY_ATTEMPTS; attempt++) {
      try {
        const res = await this.fetchImpl(GRAPHQL_ENDPOINT, {
          method: "POST",
          headers: {
            Authorization: `bearer ${this.token}`,
            "Content-Type": "application/json",
            "User-Agent": "dev-centr-profile-snapshot",
          },
          body: JSON.stringify({ query, variables }),
        });

        if (res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504) {
          const retryAfter = Number(res.headers.get("retry-after") ?? "0");
          const waitMs = retryAfter > 0 ? retryAfter * 1000 : 1200 * 2 ** attempt;
          lastError = new Error(`GitHub GraphQL HTTP ${res.status}`);
          await sleep(waitMs);
          continue;
        }

        if (!res.ok) {
          const text = await res.text();
          throw new Error(`GitHub GraphQL HTTP ${res.status}: ${text.slice(0, 300)}`);
        }

        const payload = (await res.json()) as GraphQLResponse<T>;
        if (payload.errors && payload.errors.length > 0 && !payload.data) {
          const joined = payload.errors.map((e) => e.message).join("; ");
          if (/timeout|something went wrong|rate limit/i.test(joined) && attempt < MAX_RETRY_ATTEMPTS - 1) {
            lastError = new Error(joined);
            await sleep(1200 * 2 ** attempt);
            continue;
          }
          throw new Error(`GitHub GraphQL error: ${joined}`);
        }
        if (!payload.data) {
          throw new Error("GitHub GraphQL returned empty data");
        }
        return payload.data;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        if (attempt < MAX_RETRY_ATTEMPTS - 1) {
          await sleep(1000 * 2 ** attempt);
        }
      }
    }

    throw lastError ?? new Error("GitHub GraphQL request failed");
  }
}

interface RawRepoNode {
  nameWithOwner: string;
  name: string;
  isFork: boolean;
  isPrivate: boolean;
  isArchived: boolean;
  stargazerCount: number;
  createdAt: string;
  pushedAt: string;
  owner: { login: string; __typename: "User" | "Organization" };
  primaryLanguage: { name: string; color: string | null } | null;
  languages?: {
    edges: Array<{ size: number; node: { name: string; color: string | null } }>;
  };
  releases?: { totalCount: number };
  hasDocs?: { __typename: string } | null;
  hasChangelogMd?: { __typename: string } | null;
  hasChangelogAdoc?: { __typename: string } | null;
  hasWorkflows?: { __typename: string } | null;
}

function normalizeRepo(node: RawRepoNode): RepoMetadata {
  const languages: LanguageEntry[] = (node.languages?.edges ?? []).map((e) => ({
    name: e.node.name,
    color: e.node.color ?? "#8b949e",
    size: e.size,
  }));
  return {
    nameWithOwner: node.nameWithOwner,
    name: node.name,
    owner: node.owner.login,
    ownerType: node.owner.__typename,
    isFork: node.isFork,
    isPrivate: node.isPrivate,
    isArchived: node.isArchived,
    stargazerCount: node.stargazerCount,
    createdAt: node.createdAt,
    pushedAt: node.pushedAt,
    primaryLanguage: node.primaryLanguage
      ? { name: node.primaryLanguage.name, color: node.primaryLanguage.color ?? "#8b949e" }
      : null,
    languages,
    releaseCount: node.releases?.totalCount ?? 0,
    hasDocs: Boolean(node.hasDocs),
    hasChangelog: Boolean(node.hasChangelogMd || node.hasChangelogAdoc),
    hasWorkflows: Boolean(node.hasWorkflows),
  };
}

const REPO_METADATA_FIELDS = `
  nameWithOwner
  name
  isFork
  isPrivate
  isArchived
  stargazerCount
  createdAt
  pushedAt
  owner { login __typename }
  primaryLanguage { name color }
  languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
    edges { size node { name color } }
  }
  releases(first: 1) { totalCount }
  hasDocs: object(expression: "HEAD:docs") { __typename }
  hasChangelogMd: object(expression: "HEAD:CHANGELOG.md") { __typename }
  hasChangelogAdoc: object(expression: "HEAD:CHANGELOG.adoc") { __typename }
  hasWorkflows: object(expression: "HEAD:.github/workflows") { __typename }
`;

interface UserHeaderResponse {
  user: {
    id: string;
    login: string;
    name: string | null;
    createdAt: string;
    avatarUrl: string;
    contributionsCollection: {
      contributionYears: number[];
    };
  } | null;
}

interface CalendarResponse {
  user: {
    contributionsCollection: {
      totalCommitContributions: number;
      totalPullRequestContributions: number;
      totalIssueContributions: number;
      totalPullRequestReviewContributions: number;
      totalRepositoryContributions: number;
      restrictedContributionsCount: number;
      contributionCalendar: {
        totalContributions: number;
        weeks: Array<{
          contributionDays: Array<{
            date: string;
            contributionCount: number;
            weekday: number;
          }>;
        }>;
      };
    };
  };
}

interface CommitSliceResponse {
  user: {
    contributionsCollection: {
      commitContributionsByRepository: Array<{
        repository: {
          nameWithOwner: string;
          name: string;
          isFork: boolean;
          isPrivate: boolean;
          isArchived: boolean;
          stargazerCount: number;
          createdAt: string;
          pushedAt: string;
          owner: { login: string; __typename: "User" | "Organization" };
          primaryLanguage: { name: string; color: string | null } | null;
        };
        contributions: {
          totalCount: number;
          nodes: Array<{ occurredAt: string; commitCount: number }>;
        };
      }>;
    };
  };
}

async function fetchWindowCommits(
  client: GitHubClient,
  login: string,
  from: Date,
  to: Date,
  dailyMap: Map<string, DailyRepoCommit>,
  repoCounts: Map<string, number>,
  repoStubs: Map<string, RepoMetadata>,
  onSliceLog?: (msg: string) => void
): Promise<void> {
  const query = `
    query($login: String!, $from: DateTime!, $to: DateTime!) {
      user(login: $login) {
        contributionsCollection(from: $from, to: $to) {
          commitContributionsByRepository(maxRepositories: 100) {
            repository {
              nameWithOwner
              name
              isFork
              isPrivate
              isArchived
              stargazerCount
              createdAt
              pushedAt
              owner { login __typename }
              primaryLanguage { name color }
            }
            contributions(first: 100) {
              totalCount
              nodes { occurredAt commitCount }
            }
          }
        }
      }
    }
  `;

  const spanDays = (to.getTime() - from.getTime()) / (24 * 60 * 60 * 1000);
  const data = await client.graphql<CommitSliceResponse>(query, {
    login,
    from: from.toISOString(),
    to: to.toISOString(),
  });

  const repos = data.user.contributionsCollection.commitContributionsByRepository;

  // Bisect dense windows where GitHub caps at 100 repos
  if (repos.length >= MAX_REPOS_PER_WINDOW && spanDays > MIN_BISECT_DAYS) {
    const midMs = Math.floor((from.getTime() + to.getTime()) / 2);
    const midDate = new Date(midMs);
    const nextAfterMid = new Date(midMs + 1000);
    onSliceLog?.(`Bisecting dense window ${toIsoDate(from)}..${toIsoDate(to)} (${repos.length} repos)`);
    await fetchWindowCommits(client, login, from, midDate, dailyMap, repoCounts, repoStubs, onSliceLog);
    await fetchWindowCommits(client, login, nextAfterMid, to, dailyMap, repoCounts, repoStubs, onSliceLog);
    return;
  }

  for (const item of repos) {
    const r = item.repository;
    const key = r.nameWithOwner;
    if (!repoStubs.has(key)) {
      repoStubs.set(key, {
        nameWithOwner: r.nameWithOwner,
        name: r.name,
        owner: r.owner.login,
        ownerType: r.owner.__typename,
        isFork: r.isFork,
        isPrivate: r.isPrivate,
        isArchived: r.isArchived,
        stargazerCount: r.stargazerCount,
        createdAt: r.createdAt,
        pushedAt: r.pushedAt,
        primaryLanguage: r.primaryLanguage
          ? { name: r.primaryLanguage.name, color: r.primaryLanguage.color ?? "#8b949e" }
          : null,
        languages: [],
        releaseCount: 0,
        hasDocs: false,
        hasChangelog: false,
        hasWorkflows: false,
      });
    }

    // Track per-day counts from nodes; avoid double counting on identical (repo, date) across slices
    for (const node of item.contributions.nodes) {
      const date = node.occurredAt.slice(0, 10);
      const dayKey = `${key}|${date}`;
      const existing = dailyMap.get(dayKey);
      if (existing) {
        existing.commitCount = Math.max(existing.commitCount, node.commitCount);
      } else {
        dailyMap.set(dayKey, {
          repo: key,
          owner: r.owner.login,
          date,
          commitCount: node.commitCount,
          primaryLanguage: r.primaryLanguage
            ? { name: r.primaryLanguage.name, color: r.primaryLanguage.color ?? "#8b949e" }
            : null,
        });
      }
    }

    // Keep track of counts by summing daily nodes after all slices finish (below)
    if (item.contributions.nodes.length === 0 && item.contributions.totalCount > 0) {
      repoCounts.set(key, (repoCounts.get(key) ?? 0) + item.contributions.totalCount);
    }
  }
}

async function fetchYearWindow(
  client: GitHubClient,
  login: string,
  label: string,
  start: Date,
  end: Date,
  onProgress?: (msg: string) => void
): Promise<RawYearWindow> {
  const calQuery = `
    query($login: String!, $from: DateTime!, $to: DateTime!) {
      user(login: $login) {
        contributionsCollection(from: $from, to: $to) {
          totalCommitContributions
          totalPullRequestContributions
          totalIssueContributions
          totalPullRequestReviewContributions
          totalRepositoryContributions
          restrictedContributionsCount
          contributionCalendar {
            totalContributions
            weeks {
              contributionDays {
                date
                contributionCount
                weekday
              }
            }
          }
        }
      }
    }
  `;

  const calRes = await client.graphql<CalendarResponse>(calQuery, {
    login,
    from: start.toISOString(),
    to: end.toISOString(),
  });
  const cc = calRes.user.contributionsCollection;
  const calendarDays: CalendarDay[] = [];
  for (const w of cc.contributionCalendar.weeks) {
    for (const d of w.contributionDays) {
      calendarDays.push({ date: d.date, count: d.contributionCount, weekday: d.weekday });
    }
  }

  const dailyMap = new Map<string, DailyRepoCommit>();
  const fallbackRepoCounts = new Map<string, number>();
  const repoStubs = new Map<string, RepoMetadata>();
  const slices = buildMonthlySlices(start, end);

  for (const slice of slices) {
    await fetchWindowCommits(client, login, slice.from, slice.to, dailyMap, fallbackRepoCounts, repoStubs, onProgress);
  }

  // Reconcile repo commit counts from deduplicated dailyMap
  const repoCommitCounts: Record<string, number> = {};
  for (const entry of dailyMap.values()) {
    repoCommitCounts[entry.repo] = (repoCommitCounts[entry.repo] ?? 0) + entry.commitCount;
  }
  for (const [repo, count] of fallbackRepoCounts.entries()) {
    if (!repoCommitCounts[repo]) {
      repoCommitCounts[repo] = count;
    }
  }

  return {
    label,
    from: start.toISOString(),
    to: end.toISOString(),
    startDate: toIsoDate(start),
    endDate: toIsoDate(end),
    totals: {
      totalCommits: cc.totalCommitContributions,
      totalPRs: cc.totalPullRequestContributions,
      totalIssues: cc.totalIssueContributions,
      totalReviews: cc.totalPullRequestReviewContributions,
      totalNewRepos: cc.totalRepositoryContributions,
      restrictedCount: cc.restrictedContributionsCount,
      calendarTotal: cc.contributionCalendar.totalContributions,
    },
    calendarDays,
    dailyRepoCommits: Array.from(dailyMap.values()),
    repoCommitCounts,
    repoMetaStubs: Object.fromEntries(repoStubs.entries()),
  };
}

async function fetchOwnedRepos(client: GitHubClient, login: string): Promise<RepoMetadata[]> {
  const results: RepoMetadata[] = [];
  let cursor: string | null = null;
  const query = `
    query($login: String!, $cursor: String) {
      user(login: $login) {
        repositories(ownerAffiliations: OWNER, isFork: false, first: 50, after: $cursor, orderBy: { field: PUSHED_AT, direction: DESC }) {
          pageInfo { hasNextPage endCursor }
          nodes { ${REPO_METADATA_FIELDS} }
        }
      }
    }
  `;

  while (true) {
    const data: {
      user: {
        repositories: {
          pageInfo: { hasNextPage: boolean; endCursor: string | null };
          nodes: RawRepoNode[];
        };
      };
    } = await client.graphql(query, { login, cursor });
    for (const node of data.user.repositories.nodes) {
      results.push(normalizeRepo(node));
    }
    if (!data.user.repositories.pageInfo.hasNextPage || !data.user.repositories.pageInfo.endCursor) {
      break;
    }
    cursor = data.user.repositories.pageInfo.endCursor;
    if (results.length >= 250) break;
  }
  return results;
}

async function fetchOrgRepos(client: GitHubClient, org: string, onProgress?: (msg: string) => void): Promise<RepoMetadata[]> {
  const results: RepoMetadata[] = [];
  let cursor: string | null = null;
  const query = `
    query($org: String!, $cursor: String) {
      organization(login: $org) {
        repositories(isFork: false, first: 50, after: $cursor, orderBy: { field: PUSHED_AT, direction: DESC }) {
          pageInfo { hasNextPage endCursor }
          nodes { ${REPO_METADATA_FIELDS} }
        }
      }
    }
  `;

  try {
    while (true) {
      const data: {
        organization: {
          repositories: {
            pageInfo: { hasNextPage: boolean; endCursor: string | null };
            nodes: RawRepoNode[];
          };
        } | null;
      } = await client.graphql(query, { org, cursor });
      if (!data.organization) {
        onProgress?.(`Org "${org}" not found or inaccessible, skipping`);
        break;
      }
      for (const node of data.organization.repositories.nodes) {
        results.push(normalizeRepo(node));
      }
      if (!data.organization.repositories.pageInfo.hasNextPage || !data.organization.repositories.pageInfo.endCursor) {
        break;
      }
      cursor = data.organization.repositories.pageInfo.endCursor;
      if (results.length >= 200) break;
    }
  } catch (err) {
    onProgress?.(`Warning fetching org "${org}": ${err instanceof Error ? err.message : String(err)}`);
  }
  return results;
}

async function fetchAuthoredPRs(client: GitHubClient, login: string): Promise<AuthoredPrSample[]> {
  const query = `
    query($login: String!) {
      user(login: $login) {
        pullRequests(first: 100, orderBy: { field: CREATED_AT, direction: DESC }) {
          nodes {
            title
            state
            merged
            createdAt
            repository {
              nameWithOwner
              owner { login }
            }
            labels(first: 5) {
              nodes { name }
            }
          }
        }
      }
    }
  `;

  const data = await client.graphql<{
    user: {
      pullRequests: {
        nodes: Array<{
          title: string;
          state: string;
          merged: boolean;
          createdAt: string;
          repository: { nameWithOwner: string; owner: { login: string } };
          labels: { nodes: Array<{ name: string }> };
        }>;
      };
    };
  }>(query, { login });

  return data.user.pullRequests.nodes.map((n) => ({
    title: n.title,
    state: n.state,
    merged: n.merged,
    createdAt: n.createdAt,
    repo: n.repository.nameWithOwner,
    owner: n.repository.owner.login,
    labels: n.labels.nodes.map((l) => l.name),
  }));
}

async function fetchCommitSamples(
  client: GitHubClient,
  userId: string,
  topRepos: string[],
  sinceIso: string
): Promise<AuthoredCommitSample[]> {
  const samples: AuthoredCommitSample[] = [];
  const batchSize = 6;
  const targets = topRepos.slice(0, 18);

  for (let i = 0; i < targets.length; i += batchSize) {
    const batch = targets.slice(i, i + batchSize);
    const aliases = batch
      .map((fullName, idx) => {
        const parts = fullName.split("/");
        const owner = parts[0];
        const name = parts[1];
        if (!owner || !name) return "";
        return `
          r${idx}: repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) {
            nameWithOwner
            defaultBranchRef {
              target {
                ... on Commit {
                  history(first: 20, author: { id: $authorId }, since: $since) {
                    nodes { messageHeadline committedDate }
                  }
                }
              }
            }
          }
        `;
      })
      .filter(Boolean)
      .join("\n");

    if (!aliases) continue;
    const query = `query($authorId: ID!, $since: GitTimestamp!) { ${aliases} }`;

    try {
      const data = await client.graphql<
        Record<
          string,
          {
            nameWithOwner: string;
            defaultBranchRef?: {
              target?: {
                history?: { nodes: Array<{ messageHeadline: string; committedDate: string }> };
              };
            } | null;
          } | null
        >
      >(query, { authorId: userId, since: sinceIso });

      for (const value of Object.values(data)) {
        const nodes = value?.defaultBranchRef?.target?.history?.nodes;
        if (!value || !nodes) continue;
        for (const n of nodes) {
          samples.push({
            repo: value.nameWithOwner,
            headline: n.messageHeadline,
            committedDate: n.committedDate,
          });
        }
      }
    } catch {
      // Non-fatal: continue with remaining batches
    }
  }

  return samples;
}

export async function collectGitHubData(
  config: SnapshotConfig,
  onProgress?: (msg: string) => void
): Promise<RawGitHubData> {
  const client = new GitHubClient(config.token);

  onProgress?.(`Fetching profile header for ${config.username}...`);
  const header = await client.graphql<UserHeaderResponse>(
    `
    query($login: String!) {
      user(login: $login) {
        id
        login
        name
        createdAt
        avatarUrl
        contributionsCollection {
          contributionYears
        }
      }
    }
    `,
    { login: config.username }
  );

  if (!header.user) {
    throw new Error(`GitHub user "${config.username}" not found.`);
  }

  const now = config.asOfDate ? new Date(config.asOfDate.getTime()) : new Date();
  const rollingEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59));
  const rollingStart = new Date(addDaysUtc(rollingEnd, -364).getTime());
  rollingStart.setUTCHours(0, 0, 0, 0);

  onProgress?.(`Fetching rolling 365d window (${toIsoDate(rollingStart)}..${toIsoDate(rollingEnd)})...`);
  const rolling = await fetchYearWindow(
    client,
    header.user.login,
    "Last 365 days",
    rollingStart,
    rollingEnd,
    onProgress
  );

  const extraYears: Record<number, RawYearWindow> = {};
  for (const year of config.years) {
    if (!Number.isFinite(year) || year < 2008 || year > now.getUTCFullYear()) continue;
    const start = new Date(Date.UTC(year, 0, 1, 0, 0, 0));
    const end =
      year === now.getUTCFullYear()
        ? rollingEnd
        : new Date(Date.UTC(year, 11, 31, 23, 59, 59));
    // Reuse the rolling window directly when it covers the exact same calendar range
    if (rolling.startDate === toIsoDate(start) && rolling.endDate === toIsoDate(end)) {
      onProgress?.(`Reusing rolling window for calendar year ${year}...`);
      extraYears[year] = { ...rolling, label: String(year) };
      continue;
    }
    onProgress?.(`Fetching calendar year ${year}...`);
    extraYears[year] = await fetchYearWindow(client, header.user.login, String(year), start, end, onProgress);
  }

  onProgress?.(`Fetching owned personal repositories...`);
  const ownedRepos = await fetchOwnedRepos(client, header.user.login);

  const orgRepos: Record<string, RepoMetadata[]> = {};
  const uniqueOrgs = Array.from(new Set(config.orgs.map((o) => o.trim()).filter(Boolean)));
  for (const org of uniqueOrgs) {
    onProgress?.(`Fetching repositories for org ${org}...`);
    orgRepos[org] = await fetchOrgRepos(client, org, onProgress);
  }

  onProgress?.(`Fetching authored pull requests...`);
  const prs = await fetchAuthoredPRs(client, header.user.login);

  const excludeSet = new Set(config.excludeRepos.map((r) => r.toLowerCase()));
  const topActiveRepos = Object.entries(rolling.repoCommitCounts)
    .filter(([fullName]) => {
      const lower = fullName.toLowerCase();
      const short = lower.split("/")[1] ?? lower;
      return !excludeSet.has(lower) && !excludeSet.has(short);
    })
    .sort((a, b) => b[1] - a[1])
    .slice(0, 18)
    .map(([fullName]) => fullName);

  onProgress?.(`Sampling authored commit headlines across ${topActiveRepos.length} active repos...`);
  const commitSamples = await fetchCommitSamples(client, header.user.id, topActiveRepos, rollingStart.toISOString());

  return {
    user: {
      id: header.user.id,
      login: header.user.login,
      name: header.user.name ?? header.user.login,
      createdAt: header.user.createdAt,
      avatarUrl: header.user.avatarUrl,
      contributionYears: header.user.contributionsCollection.contributionYears,
    },
    rolling,
    extraYears,
    ownedRepos,
    orgRepos,
    prs,
    commitSamples,
  };
}
