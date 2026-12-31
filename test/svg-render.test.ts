import { describe, expect, it } from "vitest";
import { renderHeatmapSvg } from "../src/render/svg-heatmap.js";
import { renderOverviewSvg } from "../src/render/svg-overview.js";
import { generateExplorerHtml } from "../src/web/generate-explorer.js";
import type { SnapshotData } from "../src/types.js";

function sampleSnapshot(): SnapshotData {
  return {
    schemaVersion: 1,
    generatorVersion: "0.1.0",
    generatedAt: "2026-12-31T00:00:00Z",
    user: { login: "octodev", name: "Octo Dev", createdAt: "2018-01-01T00:00:00Z", availableYears: [2026, 2025] },
    scope: {
      orgsConfigured: ["dev-centr", "FreeCLI"],
      orgsActiveInWindow: 2,
      reposAnalyzed: 25,
      excludedRepos: ["gso-site"],
      excludedLanguages: ["HTML", "Markdown"],
      halfLifeDays: 120,
      windowStart: "2026-01-01",
      windowEnd: "2026-01-10",
    },
    archetype: {
      title: "Ecosystem Architect",
      subtitle: "Greenfield Builder",
      summary: "80% creation & craft work across D and TypeScript, 15 shipped releases across 2 orgs · 2/2 active weeks.",
    },
    kpis: {
      totalContributions: 120,
      totalCommits: 100,
      totalPRs: 12,
      totalIssues: 5,
      totalReviews: 3,
      totalReleases: 15,
      totalStars: 24,
      personalStars: 6,
      orgStars: 18,
      activeOrgs: 2,
      activeWeeks: 2,
      totalWeeks: 2,
      graduatedRepos: 6,
    },
    signals: [
      {
        axis: "Work Shape",
        metricLabel: "Commits · PRs · Reviews · Issues",
        rawValue: "100 · 12 · 3 · 5",
        barSegments: [{ label: "Commits", value: 100, share: 0.83, colorRole: "accent" }],
        contributorType: "Direct Builder",
        interpretation: "Primarily commits directly.",
      },
    ],
    languages: {
      commitWeighted: [
        { name: "D", color: "#ba595e", effectiveBytes: 500_000, rawBytes: 500_000, share: 0.7, layer: "Systems", repoCount: 4 },
        { name: "TypeScript", color: "#3178c6", effectiveBytes: 214_000, rawBytes: 214_000, share: 0.3, layer: "Web / UI", repoCount: 3 },
      ],
      ownedFootprint: [],
      layers: [
        { layer: "Systems", share: 0.7, effectiveBytes: 500_000, topLanguages: ["D"] },
        { layer: "Web / UI", share: 0.3, effectiveBytes: 214_000, topLanguages: ["TypeScript"] },
      ],
    },
    intent: {
      sampleSize: 20,
      botFiltered: 2,
      unclassified: 1,
      capabilities: { count: 11, share: 0.55 },
      craft: { count: 5, share: 0.25 },
      fixes: { count: 4, share: 0.2 },
      examples: { capabilities: ["feat: new engine"], craft: [], fixes: [] },
    },
    followThrough: {
      totalReleases: 15,
      releasedRepos: 4,
      activeNonForkRepos: 8,
      graduatedRepos: 6,
      docsOrCiCoverage: 0.75,
      docsCount: 6,
      ciCount: 6,
      changelogCount: 4,
    },
    cadence: {
      activeDays: 8,
      activeWeeks: 2,
      totalWeeks: 2,
      longestActiveWeekStreak: 2,
      currentActiveWeekStreak: 2,
      longestDailyStreak: 5,
      currentDailyStreak: 2,
      externalCommitShare: 0.1,
      externalCommitCount: 10,
      ownEcosystemCommitCount: 90,
    },
    dates: ["2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04", "2026-01-05", "2026-01-06", "2026-01-07", "2026-01-08", "2026-01-09", "2026-01-10"],
    dailyTotals: [10, 5, 0, 12, 8, 20, 0, 15, 25, 25],
    orgHeatmapLanes: [
      {
        org: "dev-centr",
        rawCommits: 80,
        decayedAuc: 78,
        share: 0.7,
        activeDays: 6,
        peak30dCommits: 80,
        daysSinceLastCommit: 0,
        significant: true,
        colorIndex: 0,
        topRepos: [{ name: "dev-centr/core", commits: 80 }],
        dailyCounts: [5, 5, 0, 10, 8, 12, 0, 10, 15, 15],
      },
      {
        org: "FreeCLI",
        rawCommits: 40,
        decayedAuc: 38,
        share: 0.3,
        activeDays: 4,
        peak30dCommits: 40,
        daysSinceLastCommit: 1,
        significant: true,
        colorIndex: 1,
        topRepos: [{ name: "FreeCLI/prohelp", commits: 40 }],
        dailyCounts: [5, 0, 0, 2, 0, 8, 0, 5, 10, 10],
      },
    ],
    allOrgs: [],
    yearsExported: [2026, 2025],
  };
}

describe("SVG renderers & explorer", () => {
  const data = sampleSnapshot();

  for (const mode of ["light", "dark", "adaptive"] as const) {
    it(`renders overview SVG cleanly in ${mode} mode`, () => {
      const svg = renderOverviewSvg(data, mode);
      expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
      expect(svg).toContain('role="img"');
      expect(svg).toContain("<title");
      expect(svg).toContain("<desc");
      expect(svg).toContain("viewBox=");
      expect(svg).not.toContain("<script");
      expect(svg).not.toContain("<foreignObject");
      expect(svg).toContain("Ecosystem Architect");
      if (mode === "adaptive") {
        expect(svg).toContain("@media (prefers-color-scheme: dark)");
        expect(svg).toContain("var(--themed-svg-snapshot-");
      } else {
        expect(svg).not.toContain("@media");
        expect(svg).not.toContain("var(");
      }
    });

    it(`renders heatmap SVG cleanly in ${mode} mode`, () => {
      const svg = renderHeatmapSvg(data, mode);
      expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
      expect(svg).toContain('role="img"');
      expect(svg).toContain("<title");
      expect(svg).toContain("<desc");
      expect(svg).not.toContain("<script");
      expect(svg).toContain("dev-centr");
      expect(svg).toContain("FreeCLI");
      if (mode === "adaptive") {
        expect(svg).toContain("@media (prefers-color-scheme: dark)");
      } else {
        expect(svg).not.toContain("@media");
        expect(svg).not.toContain("var(");
      }
    });
  }

  it("generates self-contained explorer HTML without external CDN links", () => {
    const html = generateExplorerHtml(data);
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("Stratified Day Calendar");
    expect(html).toContain("Org Swimlanes");
    expect(html).toContain("contrastLangColor");
    expect(html).not.toMatch(/https?:\/\/(cdn|fonts\.googleapis|unpkg|jsdelivr)/i);
  });

  it("renders long org names untruncated in heatmap SVG and lifts ultra-dark language colors in dark mode", () => {
    const custom: SnapshotData = {
      ...data,
      languages: {
        ...data.languages,
        commitWeighted: [
          { name: "PowerShell", color: "#012456", effectiveBytes: 500_000, rawBytes: 500_000, share: 1, layer: "Tooling", repoCount: 2 },
        ],
      },
      orgHeatmapLanes: [
        {
          org: "antora-supplemental",
          rawCommits: 100,
          decayedAuc: 95,
          share: 1,
          activeDays: 10,
          peak30dCommits: 100,
          daysSinceLastCommit: 0,
          significant: true,
          colorIndex: 0,
          topRepos: [],
          dailyCounts: [10, 5, 0, 12, 8, 20, 0, 15, 25, 5],
        },
      ],
    };

    const heatmap = renderHeatmapSvg(custom, "dark");
    expect(heatmap).toContain(">antora-supplemental<");

    const overviewDark = renderOverviewSvg(custom, "dark");
    expect(overviewDark).not.toContain("#012456");
  });
});
