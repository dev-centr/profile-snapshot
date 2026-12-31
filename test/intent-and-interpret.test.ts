import { describe, expect, it } from "vitest";
import { classifyIntent, computeIntentBreakdown } from "../src/analytics/intent.js";
import { interpretEffectiveness } from "../src/analytics/interpret.js";

describe("intent classification", () => {
  it("filters bots and buckets capabilities, craft, and fixes accurately", () => {
    expect(classifyIntent("chore: refresh profile stats cards")).toBe("bot");
    expect(classifyIntent("Merge pull request #12 from org/branch")).toBe("bot");
    expect(classifyIntent("feat(ui): add stratified calendar view")).toBe("capabilities");
    expect(classifyIntent("refactor: extract AUC scorer")).toBe("craft");
    expect(classifyIntent("chore(release): v1.2.0")).toBe("craft");
    expect(classifyIntent("fix: handle HTTP 502 backoff")).toBe("fixes");
    expect(classifyIntent("Improve layout", ["enhancement"])).toBe("capabilities");
    expect(classifyIntent("Weird button behavior", ["bug"])).toBe("fixes");
  });

  it("computes shares excluding bot noise and duplicates", () => {
    const breakdown = computeIntentBreakdown(
      [
        { repo: "o/a", headline: "feat: add alpha", committedDate: "2026-12-01" },
        { repo: "o/a", headline: "feat: add alpha", committedDate: "2026-12-02" },
        { repo: "o/a", headline: "add beta engine", committedDate: "2026-12-03" },
        { repo: "o/a", headline: "docs: document architecture", committedDate: "2026-12-04" },
        { repo: "o/a", headline: "fix: guard null pointer", committedDate: "2026-12-05" },
        { repo: "o/a", headline: "chore: refresh profile stats cards", committedDate: "2026-12-06" },
      ],
      []
    );

    expect(breakdown.botFiltered).toBe(1);
    expect(breakdown.sampleSize).toBe(4);
    expect(breakdown.capabilities.count).toBe(2);
    expect(breakdown.craft.count).toBe(1);
    expect(breakdown.fixes.count).toBe(1);
    expect(breakdown.capabilities.share).toBeCloseTo(0.5);
  });
});

describe("interpretEffectiveness", () => {
  it("produces 5 signal rows with interpreted contributor types and deterministic archetype", () => {
    const res = interpretEffectiveness({
      totals: {
        totalCommits: 5000,
        totalPRs: 200,
        totalIssues: 120,
        totalReviews: 15,
        totalNewRepos: 20,
        restrictedCount: 0,
        calendarTotal: 5335,
      },
      intent: {
        sampleSize: 100,
        botFiltered: 10,
        unclassified: 5,
        capabilities: { count: 55, share: 0.55 },
        craft: { count: 25, share: 0.25 },
        fixes: { count: 20, share: 0.2 },
        examples: { capabilities: [], craft: [], fixes: [] },
      },
      followThrough: {
        totalReleases: 42,
        releasedRepos: 12,
        activeNonForkRepos: 30,
        graduatedRepos: 18,
        docsOrCiCoverage: 0.8,
        docsCount: 20,
        ciCount: 24,
        changelogCount: 15,
      },
      cadence: {
        activeDays: 310,
        activeWeeks: 50,
        totalWeeks: 52,
        longestActiveWeekStreak: 40,
        currentActiveWeekStreak: 12,
        longestDailyStreak: 30,
        currentDailyStreak: 5,
        externalCommitShare: 0.08,
        externalCommitCount: 40,
        ownEcosystemCommitCount: 460,
      },
      languages: [
        { name: "D", color: "#ba595e", effectiveBytes: 900_000, rawBytes: 900_000, share: 0.6, layer: "Systems", repoCount: 12 },
        { name: "TypeScript", color: "#3178c6", effectiveBytes: 450_000, rawBytes: 450_000, share: 0.3, layer: "Web / UI", repoCount: 10 },
      ],
      layers: [
        { layer: "Systems", share: 0.6, effectiveBytes: 900_000, topLanguages: ["D"] },
        { layer: "Web / UI", share: 0.3, effectiveBytes: 450_000, topLanguages: ["TypeScript"] },
      ],
      activeOrgsCount: 10,
      totalStars: 55,
      significantOrgs: [],
    });

    expect(res.signals).toHaveLength(5);
    expect(res.archetype.title).toBe("Ecosystem Architect");
    expect(res.archetype.subtitle).toBe("Greenfield Builder");
    expect(res.signals[1]?.contributorType).toBe("Idea-Maker & Originator");
    expect(res.signals[2]?.contributorType).toBe("Production Shipper");
    for (const row of res.signals) {
      expect(row.contributorType.length).toBeGreaterThan(0);
      expect(row.interpretation.length).toBeGreaterThan(0);
    }
  });
});
