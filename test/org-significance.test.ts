import { describe, expect, it } from "vitest";
import { buildDateRange, computeOrgSignificance } from "../src/analytics/org-significance.js";
import type { DailyRepoCommit } from "../src/types.js";

describe("computeOrgSignificance", () => {
  it("retains an intense 1-month burst 5 months ago and culls tiny noise orgs into Other", () => {
    const dates = buildDateRange("2026-01-01", "2026-12-31");
    const commits: DailyRepoCommit[] = [];

    // Continuous active org throughout the year
    for (let i = 0; i < dates.length; i += 3) {
      commits.push({
        repo: "dev-centr/core",
        owner: "dev-centr",
        date: dates[i]!,
        commitCount: 5,
        primaryLanguage: { name: "D", color: "#ba595e" },
      });
    }

    // Intense 1-month burst ~150 days before end (index ~215..245)
    for (let i = 215; i <= 244; i++) {
      commits.push({
        repo: "sprint-org/launch",
        owner: "sprint-org",
        date: dates[i]!,
        commitCount: 12,
        primaryLanguage: { name: "TypeScript", color: "#3178c6" },
      });
    }

    // Tiny noise org (1 commit 300 days ago)
    commits.push({
      repo: "noise-org/typo",
      owner: "noise-org",
      date: dates[60]!,
      commitCount: 1,
      primaryLanguage: { name: "Shell", color: "#89e051" },
    });

    const { lanes, allOrgs } = computeOrgSignificance(commits, dates, {
      halfLifeDays: 120,
      maxVisibleLanes: 8,
      minShare: 0.025,
    });

    const laneNames = lanes.map((l) => l.org);
    expect(laneNames).toContain("dev-centr");
    expect(laneNames).toContain("sprint-org");
    expect(laneNames).not.toContain("noise-org");
    expect(laneNames.some((n) => n.startsWith("Other ("))).toBe(true);

    const sprint = allOrgs.find((o) => o.org === "sprint-org");
    expect(sprint?.significant).toBe(true);
    expect(sprint?.peak30dCommits).toBe(360);

    const noise = allOrgs.find((o) => o.org === "noise-org");
    expect(noise?.significant).toBe(false);
  });

  it("orders orgs by decayed AUC rather than raw commit count", () => {
    const dates = buildDateRange("2026-01-01", "2026-12-31");
    const commits: DailyRepoCommit[] = [
      // 100 commits 300 days ago (decays to ~17.7 with H=120)
      {
        repo: "old-org/a",
        owner: "old-org",
        date: dates[64]!,
        commitCount: 100,
        primaryLanguage: null,
      },
      // 60 commits on the final day (stays at 60)
      {
        repo: "fresh-org/b",
        owner: "fresh-org",
        date: dates[364]!,
        commitCount: 60,
        primaryLanguage: null,
      },
    ];

    const { allOrgs } = computeOrgSignificance(commits, dates, { halfLifeDays: 120 });
    expect(allOrgs[0]?.org).toBe("fresh-org");
    expect(allOrgs[1]?.org).toBe("old-org");
  });
});
