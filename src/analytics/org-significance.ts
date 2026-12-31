import type { DailyRepoCommit, OrgSignificance } from "../types.js";

export interface OrgSignificanceOptions {
  halfLifeDays?: number;
  maxVisibleLanes?: number;
  minShare?: number;
}

export function buildDateRange(startDate: string, endDate: string): string[] {
  const dates: string[] = [];
  const cursor = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  while (cursor.getTime() <= end.getTime()) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid] ?? 0;
  }
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

function maxSlidingWindowSum(arr: number[], windowSize: number): number {
  if (arr.length === 0) return 0;
  const w = Math.min(windowSize, arr.length);
  let sum = 0;
  for (let i = 0; i < w; i++) sum += arr[i] ?? 0;
  let best = sum;
  for (let i = w; i < arr.length; i++) {
    sum += (arr[i] ?? 0) - (arr[i - w] ?? 0);
    if (sum > best) best = sum;
  }
  return best;
}

export function computeOrgSignificance(
  dailyRepoCommits: DailyRepoCommit[],
  dates: string[],
  options: OrgSignificanceOptions = {}
): { lanes: OrgSignificance[]; allOrgs: OrgSignificance[] } {
  const halfLifeDays = options.halfLifeDays ?? 120;
  const maxVisibleLanes = options.maxVisibleLanes ?? 8;
  const minShare = options.minShare ?? 0.025;

  const dateIndex = new Map<string, number>();
  dates.forEach((d, idx) => dateIndex.set(d, idx));
  const lastIdx = Math.max(0, dates.length - 1);

  interface OrgAcc {
    org: string;
    dailyCounts: number[];
    repoCounts: Map<string, number>;
  }

  const accMap = new Map<string, OrgAcc>();

  for (const entry of dailyRepoCommits) {
    const idx = dateIndex.get(entry.date);
    if (idx === undefined) continue;
    let acc = accMap.get(entry.owner);
    if (!acc) {
      acc = {
        org: entry.owner,
        dailyCounts: new Array<number>(dates.length).fill(0),
        repoCounts: new Map<string, number>(),
      };
      accMap.set(entry.owner, acc);
    }
    acc.dailyCounts[idx] = (acc.dailyCounts[idx] ?? 0) + entry.commitCount;
    acc.repoCounts.set(entry.repo, (acc.repoCounts.get(entry.repo) ?? 0) + entry.commitCount);
  }

  const rawRecords: Array<{
    org: string;
    rawCommits: number;
    decayedAuc: number;
    activeDays: number;
    peak30dCommits: number;
    daysSinceLastCommit: number;
    topRepos: Array<{ name: string; commits: number }>;
    dailyCounts: number[];
  }> = [];

  for (const acc of accMap.values()) {
    let rawCommits = 0;
    let decayedAuc = 0;
    let activeDays = 0;
    let lastActiveIdx = -1;

    for (let i = 0; i < acc.dailyCounts.length; i++) {
      const c = acc.dailyCounts[i] ?? 0;
      if (c > 0) {
        rawCommits += c;
        activeDays += 1;
        lastActiveIdx = i;
        const daysAgo = lastIdx - i;
        decayedAuc += c * Math.pow(2, -daysAgo / halfLifeDays);
      }
    }

    if (rawCommits <= 0) continue;

    const topRepos = Array.from(acc.repoCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, commits]) => ({ name, commits }));

    rawRecords.push({
      org: acc.org,
      rawCommits,
      decayedAuc,
      activeDays,
      peak30dCommits: maxSlidingWindowSum(acc.dailyCounts, 30),
      daysSinceLastCommit: lastActiveIdx >= 0 ? lastIdx - lastActiveIdx : dates.length,
      topRepos,
      dailyCounts: acc.dailyCounts,
    });
  }

  rawRecords.sort((a, b) => b.decayedAuc - a.decayedAuc || b.rawCommits - a.rawCommits);

  const totalAuc = rawRecords.reduce((sum, r) => sum + r.decayedAuc, 0);
  const aucValues = rawRecords.map((r) => r.decayedAuc);
  const medAuc = median(aucValues);
  const meanAuc = aucValues.length > 0 ? totalAuc / aucValues.length : 0;
  const statisticalThreshold = Math.max(medAuc, 0.35 * meanAuc);

  const allOrgs: OrgSignificance[] = rawRecords.map((r, idx) => {
    const share = totalAuc > 0 ? r.decayedAuc / totalAuc : 0;
    const significant = share >= minShare || r.decayedAuc >= statisticalThreshold;
    return {
      org: r.org,
      rawCommits: r.rawCommits,
      decayedAuc: Math.round(r.decayedAuc * 100) / 100,
      share,
      activeDays: r.activeDays,
      peak30dCommits: r.peak30dCommits,
      daysSinceLastCommit: r.daysSinceLastCommit,
      significant,
      colorIndex: idx,
      topRepos: r.topRepos,
      dailyCounts: r.dailyCounts,
    };
  });

  const kept: OrgSignificance[] = [];
  const overflow: OrgSignificance[] = [];

  for (const org of allOrgs) {
    if (org.significant && kept.length < maxVisibleLanes) {
      kept.push({ ...org, colorIndex: kept.length });
    } else {
      overflow.push(org);
    }
  }

  // Ensure at least the top org is shown if data exists
  if (kept.length === 0 && allOrgs.length > 0) {
    const first = allOrgs[0];
    if (first) {
      kept.push({ ...first, significant: true, colorIndex: 0 });
      overflow.shift();
    }
  }

  const lanes: OrgSignificance[] = [...kept];

  if (overflow.length > 0) {
    const otherDaily = new Array<number>(dates.length).fill(0);
    let otherRaw = 0;
    let otherAuc = 0;
    let otherActiveDays = 0;
    let otherLastIdx = -1;
    const repoSums = new Map<string, number>();

    for (const o of overflow) {
      otherRaw += o.rawCommits;
      otherAuc += o.decayedAuc;
      for (let i = 0; i < o.dailyCounts.length; i++) {
        const c = o.dailyCounts[i] ?? 0;
        otherDaily[i] = (otherDaily[i] ?? 0) + c;
      }
      for (const r of o.topRepos) {
        repoSums.set(r.name, (repoSums.get(r.name) ?? 0) + r.commits);
      }
    }

    for (let i = 0; i < otherDaily.length; i++) {
      if ((otherDaily[i] ?? 0) > 0) {
        otherActiveDays += 1;
        otherLastIdx = i;
      }
    }

    const otherTopRepos = Array.from(repoSums.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, commits]) => ({ name, commits }));

    lanes.push({
      org: `Other (${overflow.length})`,
      rawCommits: otherRaw,
      decayedAuc: Math.round(otherAuc * 100) / 100,
      share: totalAuc > 0 ? otherAuc / totalAuc : 0,
      activeDays: otherActiveDays,
      peak30dCommits: maxSlidingWindowSum(otherDaily, 30),
      daysSinceLastCommit: otherLastIdx >= 0 ? lastIdx - otherLastIdx : dates.length,
      significant: false,
      isOther: true,
      colorIndex: lanes.length,
      topRepos: otherTopRepos,
      dailyCounts: otherDaily,
    });
  }

  return { lanes, allOrgs };
}
