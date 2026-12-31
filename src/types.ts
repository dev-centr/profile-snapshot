export interface SnapshotConfig {
  username: string;
  orgs: string[];
  excludeRepos: string[];
  excludeLanguages: string[];
  outDir: string;
  years: number[];
  halfLifeDays: number;
  generateWeb: boolean;
  token: string;
  asOfDate?: Date;
}

export interface LanguageEntry {
  name: string;
  color: string;
  size: number;
}

export interface RepoMetadata {
  nameWithOwner: string;
  name: string;
  owner: string;
  ownerType: "User" | "Organization";
  isFork: boolean;
  isPrivate: boolean;
  isArchived: boolean;
  stargazerCount: number;
  createdAt: string;
  pushedAt: string;
  primaryLanguage: { name: string; color: string } | null;
  languages: LanguageEntry[];
  releaseCount: number;
  hasDocs: boolean;
  hasChangelog: boolean;
  hasWorkflows: boolean;
}

export interface DailyRepoCommit {
  repo: string;
  owner: string;
  date: string; // YYYY-MM-DD
  commitCount: number;
  primaryLanguage: { name: string; color: string } | null;
}

export interface AuthoredCommitSample {
  repo: string;
  headline: string;
  committedDate: string;
}

export interface AuthoredPrSample {
  title: string;
  state: string;
  merged: boolean;
  createdAt: string;
  repo: string;
  owner: string;
  labels: string[];
}

export interface ContributionTotals {
  totalCommits: number;
  totalPRs: number;
  totalIssues: number;
  totalReviews: number;
  totalNewRepos: number;
  restrictedCount: number;
  calendarTotal: number;
}

export interface CalendarDay {
  date: string;
  count: number;
  weekday: number;
}

export interface RawYearWindow {
  label: string;
  from: string; // ISO
  to: string; // ISO
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  totals: ContributionTotals;
  calendarDays: CalendarDay[];
  dailyRepoCommits: DailyRepoCommit[];
  repoCommitCounts: Record<string, number>;
  repoMetaStubs: Record<string, RepoMetadata>;
}

export interface RawGitHubData {
  user: {
    id: string;
    login: string;
    name: string;
    createdAt: string;
    avatarUrl: string;
    contributionYears: number[];
  };
  rolling: RawYearWindow;
  extraYears: Record<number, RawYearWindow>;
  ownedRepos: RepoMetadata[];
  orgRepos: Record<string, RepoMetadata[]>;
  prs: AuthoredPrSample[];
  commitSamples: AuthoredCommitSample[];
}

export interface OrgSignificance {
  org: string;
  rawCommits: number;
  decayedAuc: number;
  share: number; // 0..1
  activeDays: number;
  peak30dCommits: number;
  daysSinceLastCommit: number;
  significant: boolean;
  isOther?: boolean;
  colorIndex: number;
  topRepos: Array<{ name: string; commits: number }>;
  dailyCounts: number[]; // aligned with dates array
}

export interface LanguageShare {
  name: string;
  color: string;
  effectiveBytes: number;
  rawBytes: number;
  share: number; // 0..1
  layer: LanguageLayer;
  repoCount: number;
}

export type LanguageLayer =
  | "Systems"
  | "Web / UI"
  | "Tooling"
  | "Data / Science"
  | "JVM / Managed"
  | "Other";

export interface LayerShare {
  layer: LanguageLayer;
  share: number;
  effectiveBytes: number;
  topLanguages: string[];
}

export type IntentBucket = "capabilities" | "craft" | "fixes" | "bot" | "unclassified";

export interface IntentBreakdown {
  sampleSize: number;
  botFiltered: number;
  unclassified: number;
  capabilities: { count: number; share: number };
  craft: { count: number; share: number };
  fixes: { count: number; share: number };
  examples: {
    capabilities: string[];
    craft: string[];
    fixes: string[];
  };
}

export interface BarSegment {
  label: string;
  value: number;
  share: number; // 0..1
  colorRole: "accent" | "blue" | "teal" | "amber" | "violet" | "muted";
}

export interface SignalRow {
  axis: string;
  metricLabel: string;
  rawValue: string;
  barSegments?: BarSegment[];
  interpretation: string;
  contributorType: string;
}

export interface FollowThroughMetrics {
  totalReleases: number;
  releasedRepos: number;
  activeNonForkRepos: number;
  graduatedRepos: number;
  docsOrCiCoverage: number; // 0..1
  docsCount: number;
  ciCount: number;
  changelogCount: number;
}

export interface CadenceMetrics {
  activeDays: number;
  activeWeeks: number;
  totalWeeks: number;
  longestActiveWeekStreak: number;
  currentActiveWeekStreak: number;
  longestDailyStreak: number;
  currentDailyStreak: number;
  externalCommitShare: number; // 0..1
  externalCommitCount: number;
  ownEcosystemCommitCount: number;
}

export interface YearActivityData {
  year: number;
  label: string;
  startDate: string;
  endDate: string;
  dates: string[];
  totalContributions: number;
  totals: ContributionTotals;
  dailyTotals: number[];
  orgLanes: Array<{
    org: string;
    rawCommits: number;
    decayedAuc: number;
    share: number;
    activeDays: number;
    colorIndex: number;
    dailyCounts: number[];
    topRepos: Array<{ name: string; commits: number }>;
  }>;
  allOrgs: Array<{
    org: string;
    rawCommits: number;
    decayedAuc: number;
    share: number;
    activeDays: number;
    peak30dCommits: number;
    daysSinceLastCommit: number;
    significant: boolean;
  }>;
  dailyRepoDetails: Record<string, Array<{ repo: string; org: string; count: number }>>;
}

export interface SnapshotData {
  schemaVersion: number;
  generatorVersion: string;
  generatedAt: string;
  user: {
    login: string;
    name: string;
    createdAt: string;
    availableYears: number[];
  };
  scope: {
    orgsConfigured: string[];
    orgsActiveInWindow: number;
    reposAnalyzed: number;
    excludedRepos: string[];
    excludedLanguages: string[];
    halfLifeDays: number;
    windowStart: string;
    windowEnd: string;
  };
  archetype: {
    title: string;
    subtitle: string;
    summary: string;
  };
  kpis: {
    totalContributions: number;
    totalCommits: number;
    totalPRs: number;
    totalIssues: number;
    totalReviews: number;
    totalReleases: number;
    totalStars: number;
    personalStars: number;
    orgStars: number;
    activeOrgs: number;
    activeWeeks: number;
    totalWeeks: number;
    graduatedRepos: number;
  };
  signals: SignalRow[];
  languages: {
    commitWeighted: LanguageShare[];
    ownedFootprint: LanguageShare[];
    layers: LayerShare[];
  };
  intent: IntentBreakdown;
  followThrough: FollowThroughMetrics;
  cadence: CadenceMetrics;
  dates: string[];
  dailyTotals: number[];
  orgHeatmapLanes: OrgSignificance[];
  allOrgs: OrgSignificance[];
  yearsExported: number[];
}
