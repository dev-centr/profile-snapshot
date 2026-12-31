import { describe, expect, it } from "vitest";
import { computeLanguageAnalytics } from "../src/analytics/languages.js";
import type { RepoMetadata } from "../src/types.js";

function makeRepo(overrides: Partial<RepoMetadata>): RepoMetadata {
  return {
    nameWithOwner: "owner/repo",
    name: "repo",
    owner: "owner",
    ownerType: "Organization",
    isFork: false,
    isPrivate: false,
    isArchived: false,
    stargazerCount: 0,
    createdAt: "2025-01-01T00:00:00Z",
    pushedAt: "2026-12-01T00:00:00Z",
    primaryLanguage: null,
    languages: [],
    releaseCount: 0,
    hasDocs: false,
    hasChangelog: false,
    hasWorkflows: false,
    ...overrides,
  };
}

describe("computeLanguageAnalytics", () => {
  it("zeros out dormant vendored repos, caps drive-by PRs, and ranks active org D #1", () => {
    const repos: RepoMetadata[] = [
      // Dormant personal vendored dump (0 commits in window)
      makeRepo({
        nameWithOwner: "AMDphreak/gso-site",
        name: "gso-site",
        owner: "AMDphreak",
        ownerType: "User",
        languages: [{ name: "JavaScript", color: "#f1e05a", size: 965_000 }],
      }),
      // Tiny-JS docs repo with many commits (capped at actual 12 KB JS bytes)
      makeRepo({
        nameWithOwner: "dev-centr/agent-rules",
        name: "agent-rules",
        owner: "dev-centr",
        languages: [
          { name: "JavaScript", color: "#f1e05a", size: 12_000 },
          { name: "Markdown", color: "#083fa1", size: 500_000 },
        ],
      }),
      // Huge external repo with 1 drive-by commit (capped at 25 KB)
      makeRepo({
        nameWithOwner: "huge-ext/monorepo",
        name: "monorepo",
        owner: "huge-ext",
        languages: [{ name: "Java", color: "#b07219", size: 50_000_000 }],
      }),
      // Active D org codebase
      makeRepo({
        nameWithOwner: "dev-centr/devhome",
        name: "devhome",
        owner: "dev-centr",
        languages: [{ name: "D", color: "#ba595e", size: 1_200_000 }],
      }),
    ];

    const commitCounts: Record<string, number> = {
      "AMDphreak/gso-site": 0,
      "dev-centr/agent-rules": 240,
      "huge-ext/monorepo": 1,
      "dev-centr/devhome": 130,
    };

    const result = computeLanguageAnalytics(
      repos,
      new Set(["amdphreak", "dev-centr"]),
      commitCounts,
      {
        excludeRepos: [],
        excludeLanguages: ["HTML", "Markdown"],
      }
    );

    expect(result.commitWeighted[0]?.name).toBe("D");
    expect(result.commitWeighted[0]?.layer).toBe("Systems");

    const js = result.commitWeighted.find((l) => l.name === "JavaScript");
    expect(js?.effectiveBytes).toBe(12_000);

    const java = result.commitWeighted.find((l) => l.name === "Java");
    expect(java?.effectiveBytes).toBe(25_000);

    const md = result.commitWeighted.find((l) => l.name === "Markdown");
    expect(md).toBeUndefined();
  });
});
