import type {
  CadenceMetrics,
  FollowThroughMetrics,
  RawGitHubData,
  RawYearWindow,
  RepoMetadata,
  SnapshotConfig,
  SnapshotData,
  YearActivityData,
} from "../types.js";
import { VERSION } from "../version.js";
import { computeIntentBreakdown } from "./intent.js";
import { interpretEffectiveness } from "./interpret.js";
import { computeLanguageAnalytics } from "./languages.js";
import { buildDateRange, computeOrgSignificance } from "./org-significance.js";

function computeCadence(
  dates: string[],
  dailyTotals: number[],
  repoCommitCounts: Record<string, number>,
  ownedSet: Set<string>
): CadenceMetrics {
  let activeDays = 0;
  let longestDaily = 0;
  let runDaily = 0;

  for (const count of dailyTotals) {
    if (count > 0) {
      activeDays += 1;
      runDaily += 1;
      if (runDaily > longestDaily) longestDaily = runDaily;
    } else {
      runDaily = 0;
    }
  }

  let currentDaily = 0;
  for (let i = dailyTotals.length - 1; i >= 0; i--) {
    if ((dailyTotals[i] ?? 0) > 0) {
      currentDaily += 1;
    } else if (i < dailyTotals.length - 1) {
      // Allow today (last index) to still be 0 without breaking yesterday's streak
      break;
    }
  }

  // Group into 7-day weeks
  const totalWeeks = Math.max(1, Math.ceil(dates.length / 7));
  const weekHasCommit: boolean[] = [];
  for (let w = 0; w < totalWeeks; w++) {
    let any = false;
    for (let d = w * 7; d < Math.min(dates.length, (w + 1) * 7); d++) {
      if ((dailyTotals[d] ?? 0) > 0) {
        any = true;
        break;
      }
    }
    weekHasCommit.push(any);
  }

  let activeWeeks = 0;
  let longestWeek = 0;
  let runWeek = 0;
  for (const active of weekHasCommit) {
    if (active) {
      activeWeeks += 1;
      runWeek += 1;
      if (runWeek > longestWeek) longestWeek = runWeek;
    } else {
      runWeek = 0;
    }
  }

  let currentWeek = 0;
  for (let i = weekHasCommit.length - 1; i >= 0; i--) {
    if (weekHasCommit[i]) currentWeek += 1;
    else break;
  }

  let externalCount = 0;
  let ownCount = 0;
  for (const [repo, count] of Object.entries(repoCommitCounts)) {
    const owner = (repo.split("/")[0] ?? "").toLowerCase();
    if (ownedSet.has(owner)) {
      ownCount += count;
    } else {
      externalCount += count;
    }
  }

  const totalRepoCommits = ownCount + externalCount;

  return {
    activeDays,
    activeWeeks,
    totalWeeks,
    longestActiveWeekStreak: longestWeek,
    currentActiveWeekStreak: currentWeek,
    longestDailyStreak: longestDaily,
    currentDailyStreak: currentDaily,
    externalCommitShare: totalRepoCommits > 0 ? externalCount / totalRepoCommits : 0,
    externalCommitCount: externalCount,
    ownEcosystemCommitCount: ownCount,
  };
}

function buildYearActivity(
  year: number,
  window: RawYearWindow,
  halfLifeDays: number
): YearActivityData {
  const dates = buildDateRange(window.startDate, window.endDate);
  const dateIndex = new Map<string, number>();
  dates.forEach((d, idx) => dateIndex.set(d, idx));

  const dailyTotals = new Array<number>(dates.length).fill(0);
  for (const day of window.calendarDays) {
    const idx = dateIndex.get(day.date);
    if (idx !== undefined) {
      dailyTotals[idx] = day.count;
    }
  }

  const { lanes, allOrgs } = computeOrgSignificance(window.dailyRepoCommits, dates, {
    halfLifeDays,
    maxVisibleLanes: 12,
  });

  const dailyRepoDetails: Record<string, Array<{ repo: string; org: string; count: number }>> = {};
  for (const item of window.dailyRepoCommits) {
    let arr = dailyRepoDetails[item.date];
    if (!arr) {
      arr = [];
      dailyRepoDetails[item.date] = arr;
    }
    arr.push({ repo: item.repo, org: item.owner, count: item.commitCount });
  }
  for (const arr of Object.values(dailyRepoDetails)) {
    arr.sort((a, b) => b.count - a.count);
  }

  return {
    year,
    label: window.label,
    startDate: window.startDate,
    endDate: window.endDate,
    dates,
    totalContributions: window.totals.calendarTotal,
    totals: window.totals,
    dailyTotals,
    orgLanes: lanes.map((l) => ({
      org: l.org,
      rawCommits: l.rawCommits,
      decayedAuc: l.decayedAuc,
      share: l.share,
      activeDays: l.activeDays,
      colorIndex: l.colorIndex,
      dailyCounts: l.dailyCounts,
      topRepos: l.topRepos,
    })),
    allOrgs: allOrgs.map((o) => ({
      org: o.org,
      rawCommits: o.rawCommits,
      decayedAuc: o.decayedAuc,
      share: o.share,
      activeDays: o.activeDays,
      peak30dCommits: o.peak30dCommits,
      daysSinceLastCommit: o.daysSinceLastCommit,
      significant: o.significant,
    })),
    dailyRepoDetails,
  };
}

export function analyzeSnapshot(
  raw: RawGitHubData,
  config: SnapshotConfig
): { snapshot: SnapshotData; yearExports: YearActivityData[] } {
  const ownedSet = new Set<string>([
    raw.user.login.toLowerCase(),
    ...config.orgs.map((o) => o.trim().toLowerCase()).filter(Boolean),
  ]);

  // Merge rich repo metadata with stubs from commit contributions
  const repoMap = new Map<string, RepoMetadata>();
  for (const r of raw.ownedRepos) {
    repoMap.set(r.nameWithOwner, r);
  }
  for (const list of Object.values(raw.orgRepos)) {
    for (const r of list) {
      repoMap.set(r.nameWithOwner, r);
    }
  }
  for (const [key, stub] of Object.entries(raw.rolling.repoMetaStubs)) {
    if (!repoMap.has(key)) {
      repoMap.set(key, stub);
    }
  }

  const allRepos = Array.from(repoMap.values());
  const excludeReposLower = new Set(config.excludeRepos.map((r) => r.toLowerCase()));

  // Dates & daily totals for rolling 365d
  const dates = buildDateRange(raw.rolling.startDate, raw.rolling.endDate);
  const dateIndex = new Map<string, number>();
  dates.forEach((d, idx) => dateIndex.set(d, idx));

  const dailyTotals = new Array<number>(dates.length).fill(0);
  for (const day of raw.rolling.calendarDays) {
    const idx = dateIndex.get(day.date);
    if (idx !== undefined) {
      dailyTotals[idx] = day.count;
    }
  }

  const { lanes: orgHeatmapLanes, allOrgs } = computeOrgSignificance(
    raw.rolling.dailyRepoCommits,
    dates,
    { halfLifeDays: config.halfLifeDays, maxVisibleLanes: 8 }
  );

  const languages = computeLanguageAnalytics(
    allRepos,
    ownedSet,
    raw.rolling.repoCommitCounts,
    {
      excludeRepos: config.excludeRepos,
      excludeLanguages: config.excludeLanguages,
    }
  );

  const intent = computeIntentBreakdown(raw.commitSamples, raw.prs);

  // Follow-through & stars across owned personal + configured org repos
  let personalStars = 0;
  let orgStars = 0;
  let totalReleases = 0;
  let releasedRepos = 0;
  let activeNonForkRepos = 0;
  let graduatedRepos = 0;
  let docsCount = 0;
  let ciCount = 0;
  let changelogCount = 0;
  let docsOrCiCount = 0;

  for (const repo of allRepos) {
    const isOwnedOwner = ownedSet.has(repo.owner.toLowerCase());
    if (!isOwnedOwner) continue;
    if (repo.isFork) continue;

    if (repo.owner.toLowerCase() === raw.user.login.toLowerCase()) {
      personalStars += repo.stargazerCount;
    } else {
      orgStars += repo.stargazerCount;
    }

    totalReleases += repo.releaseCount;
    if (repo.releaseCount > 0) releasedRepos += 1;

    const fullLower = repo.nameWithOwner.toLowerCase();
    const shortLower = repo.name.toLowerCase();
    if (repo.isArchived || excludeReposLower.has(fullLower) || excludeReposLower.has(shortLower)) {
      continue;
    }

    const commits = raw.rolling.repoCommitCounts[repo.nameWithOwner] ?? 0;
    const isActive = commits > 0 || repo.releaseCount > 0;
    if (isActive) {
      activeNonForkRepos += 1;
      if (repo.hasDocs) docsCount += 1;
      if (repo.hasWorkflows) ciCount += 1;
      if (repo.hasChangelog) changelogCount += 1;
      if (repo.hasDocs || repo.hasWorkflows || repo.hasChangelog) docsOrCiCount += 1;
      if (
        repo.releaseCount > 0 ||
        (commits >= 10 && (repo.hasDocs || repo.hasWorkflows || repo.hasChangelog))
      ) {
        graduatedRepos += 1;
      }
    }
  }

  const followThrough: FollowThroughMetrics = {
    totalReleases,
    releasedRepos,
    activeNonForkRepos,
    graduatedRepos,
    docsOrCiCoverage: activeNonForkRepos > 0 ? docsOrCiCount / activeNonForkRepos : 0,
    docsCount,
    ciCount,
    changelogCount,
  };

  const cadence = computeCadence(dates, dailyTotals, raw.rolling.repoCommitCounts, ownedSet);
  const totalStars = personalStars + orgStars;
  const activeOrgsCount = allOrgs.filter(
    (o) => o.org.toLowerCase() !== raw.user.login.toLowerCase()
  ).length;

  const { signals, archetype } = interpretEffectiveness({
    totals: raw.rolling.totals,
    intent,
    followThrough,
    cadence,
    languages: languages.commitWeighted,
    layers: languages.layers,
    activeOrgsCount,
    totalStars,
    significantOrgs: allOrgs.filter((o) => o.significant),
  });

  const yearExports: YearActivityData[] = [];
  for (const [yearStr, win] of Object.entries(raw.extraYears)) {
    const yearNum = Number(yearStr);
    yearExports.push(buildYearActivity(yearNum, win, config.halfLifeDays));
  }
  yearExports.sort((a, b) => b.year - a.year);

  const snapshot: SnapshotData = {
    schemaVersion: 1,
    generatorVersion: VERSION,
    generatedAt: new Date().toISOString(),
    user: {
      login: raw.user.login,
      name: raw.user.name,
      createdAt: raw.user.createdAt,
      availableYears: raw.user.contributionYears,
    },
    scope: {
      orgsConfigured: config.orgs,
      orgsActiveInWindow: activeOrgsCount,
      reposAnalyzed: allRepos.length,
      excludedRepos: config.excludeRepos,
      excludedLanguages: config.excludeLanguages,
      halfLifeDays: config.halfLifeDays,
      windowStart: raw.rolling.startDate,
      windowEnd: raw.rolling.endDate,
    },
    archetype,
    kpis: {
      totalContributions: raw.rolling.totals.calendarTotal,
      totalCommits: raw.rolling.totals.totalCommits,
      totalPRs: raw.rolling.totals.totalPRs,
      totalIssues: raw.rolling.totals.totalIssues,
      totalReviews: raw.rolling.totals.totalReviews,
      totalReleases,
      totalStars,
      personalStars,
      orgStars,
      activeOrgs: activeOrgsCount,
      activeWeeks: cadence.activeWeeks,
      totalWeeks: cadence.totalWeeks,
      graduatedRepos,
    },
    signals,
    languages,
    intent,
    followThrough,
    cadence,
    dates,
    dailyTotals,
    orgHeatmapLanes,
    allOrgs,
    yearsExported: yearExports.map((y) => y.year),
  };

  return { snapshot, yearExports };
}
