#!/usr/bin/env node

// src/cli.ts
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve as resolve2 } from "node:path";

// src/run.ts
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

// package.json
var package_default = {
  name: "@devcentr/profile-snapshot",
  version: "0.1.0",
  description: "Org-inclusive GitHub developer profile analytics, interpreted effectiveness cards, and static multi-year explorer.",
  type: "module",
  license: "MIT",
  bin: {
    "profile-snapshot": "./dist/cli.mjs"
  },
  files: [
    "dist",
    "help.kdl",
    "action.yml",
    "README.md",
    "docs"
  ],
  engines: {
    node: ">=22.0.0"
  },
  scripts: {
    build: "node scripts/build.mjs",
    typecheck: "tsc --noEmit",
    test: "vitest run",
    start: "node dist/cli.mjs"
  },
  devDependencies: {
    "@types/node": "^24.0.0",
    esbuild: "^0.25.0",
    typescript: "^5.8.0",
    vitest: "^3.1.0"
  }
};

// src/version.ts
var VERSION = package_default.version;

// src/analytics/intent.ts
var BOT_PATTERNS = [
  /^chore:\s*refresh profile stats cards/i,
  /^chore\(deps\)/i,
  /^build\(deps\)/i,
  /^bump\s+\S+\s+from\s+/i,
  /^dependabot/i,
  /^merge (branch|pull request|remote-tracking branch)\b/i,
  /^auto-?update\b/i,
  /\[bot\]/i,
  /^ci:\s*update snapshots?/i
];
var CAPABILITY_PREFIX = /^(feat|feature|add|implement|create|introduce|design|rfc|spec|initial|scaffold|launch|support|enable|new|init|ship|wire|build)\b(\([^)]*\))?!?\s*[:\-–]/i;
var CAPABILITY_VERB = /\b(add|adds|added|adding|implement|implements|implemented|create|creates|created|introduce|introduces|design|rfc|spec|scaffold|launch|support|enable|new\s+feature|initial\s+commit)\b/i;
var CRAFT_PREFIX = /^(refactor|arch|perf|optimize|docs|doc|test|tests|style|ui|ux|clean|cleanup|simplify|extract|migrate|build|ci|release|chore\(release\)|format|polish|reorganize|rename|move|split)\b(\([^)]*\))?!?\s*[:\-–]/i;
var CRAFT_VERB = /\b(refactor|refactors|architecture|perf|performance|optimiz|docs|documentation|readme|changelog|test|tests|testing|benchmark|cleanup|simplify|migrate|migration|ci\b|workflow|release\s+v?\d|polish|ux\b|ui\b|a11y|accessibility)\b/i;
var FIX_PREFIX = /^(fix|bug|bugfix|hotfix|patch|revert|chore|deps|dep|bump|lint|typo|workaround|repair|resolve|sec|security)\b(\([^)]*\))?!?\s*[:\-–]/i;
var FIX_VERB = /\b(fix|fixes|fixed|fixing|bug|hotfix|patch|revert|regression|crash|error|broken|typo|lint|workaround|repair|resolve|fallback|guard)\b/i;
function classifyIntent(title, labels = []) {
  const trimmed = title.trim();
  if (!trimmed) return "bot";
  for (const pat of BOT_PATTERNS) {
    if (pat.test(trimmed)) return "bot";
  }
  const lowerLabels = labels.map((l) => l.toLowerCase());
  if (lowerLabels.some((l) => l.includes("enhancement") || l.includes("feature") || l === "rfc")) {
    return "capabilities";
  }
  if (lowerLabels.some((l) => l.includes("bug") || l.includes("regression") || l.includes("hotfix"))) {
    return "fixes";
  }
  if (lowerLabels.some((l) => l.includes("docs") || l.includes("refactor") || l.includes("perf") || l.includes("test"))) {
    return "craft";
  }
  if (FIX_PREFIX.test(trimmed)) {
    if (/^chore\(\s*release\s*\)/i.test(trimmed)) return "craft";
    return "fixes";
  }
  if (CAPABILITY_PREFIX.test(trimmed)) return "capabilities";
  if (CRAFT_PREFIX.test(trimmed)) return "craft";
  if (CAPABILITY_VERB.test(trimmed)) return "capabilities";
  if (FIX_VERB.test(trimmed)) return "fixes";
  if (CRAFT_VERB.test(trimmed)) return "craft";
  return "unclassified";
}
function computeIntentBreakdown(commits, prs) {
  let botFiltered = 0;
  let unclassified = 0;
  let cap = 0;
  let craft = 0;
  let fixes = 0;
  const examples = {
    capabilities: [],
    craft: [],
    fixes: []
  };
  const seen = /* @__PURE__ */ new Set();
  const ingest = (text, labels = []) => {
    const norm = text.trim().toLowerCase();
    if (!norm || seen.has(norm)) return;
    seen.add(norm);
    const bucket = classifyIntent(text, labels);
    if (bucket === "bot") {
      botFiltered += 1;
      return;
    }
    if (bucket === "unclassified") {
      unclassified += 1;
      return;
    }
    if (bucket === "capabilities") {
      cap += 1;
      if (examples.capabilities.length < 3) examples.capabilities.push(text.trim());
    } else if (bucket === "craft") {
      craft += 1;
      if (examples.craft.length < 3) examples.craft.push(text.trim());
    } else if (bucket === "fixes") {
      fixes += 1;
      if (examples.fixes.length < 3) examples.fixes.push(text.trim());
    }
  };
  for (const pr of prs) {
    ingest(pr.title, pr.labels);
  }
  for (const c of commits) {
    ingest(c.headline);
  }
  const classified = cap + craft + fixes;
  return {
    sampleSize: classified,
    botFiltered,
    unclassified,
    capabilities: { count: cap, share: classified > 0 ? cap / classified : 0 },
    craft: { count: craft, share: classified > 0 ? craft / classified : 0 },
    fixes: { count: fixes, share: classified > 0 ? fixes / classified : 0 },
    examples
  };
}

// src/analytics/interpret.ts
function pct(share) {
  return `${Math.round(share * 100)}%`;
}
function fmtCompact(n) {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e4) return `${(n / 1e3).toFixed(1)}k`;
  if (n >= 1e3) return n.toLocaleString("en-US");
  return String(n);
}
function interpretEffectiveness(input) {
  const { totals, intent, followThrough, cadence, languages, layers, activeOrgsCount, totalStars } = input;
  const workTotal = Math.max(
    1,
    totals.totalCommits + totals.totalPRs + totals.totalReviews + totals.totalIssues
  );
  const commitShare = totals.totalCommits / workTotal;
  const prShare = totals.totalPRs / workTotal;
  const reviewShare = totals.totalReviews / workTotal;
  const issueShare = totals.totalIssues / workTotal;
  let workType = "Balanced Contributor";
  let workNote = "Even mix of coding, pull requests, and collaboration.";
  if (reviewShare >= 0.12) {
    workType = "Collaborative Reviewer";
    workNote = `Reviews make up ${pct(reviewShare)} of activity \u2014 mentors and unblocks teammates.`;
  } else if (commitShare >= 0.85 && totals.totalPRs >= 50) {
    workType = "High-Output Solo Architect";
    workNote = "Drives direct implementation at scale while still shipping via PRs and issues.";
  } else if (commitShare >= 0.85) {
    workType = "Direct Builder";
    workNote = "Primarily commits directly to owned codebases with low process overhead.";
  } else if (prShare >= 0.25) {
    workType = "Maintainer & Integrator";
    workNote = "Routes substantial work through pull requests for structured delivery.";
  } else if (issueShare >= 0.2) {
    workType = "Spec & Issue Driver";
    workNote = "Shapes scope through design specs, triage, and tracked issues.";
  }
  let intentType = "Balanced Feature Builder";
  let intentNote = "Splits time evenly between new capabilities, craft, and bug fixing.";
  if (intent.sampleSize === 0) {
    intentType = "Insufficient Sample";
    intentNote = "No non-bot authored commit or PR headlines available to classify.";
  } else if (intent.capabilities.share >= 0.48) {
    intentType = "Idea-Maker & Originator";
    intentNote = `${pct(intent.capabilities.share)} new capabilities vs ${pct(intent.fixes.share)} fixes (n=${intent.sampleSize}).`;
  } else if (intent.craft.share >= 0.42) {
    intentType = "Systems Refiner & Documenter";
    intentNote = `Heavy investment in architecture, tests, perf & docs (${pct(intent.craft.share)}, n=${intent.sampleSize}).`;
  } else if (intent.fixes.share >= 0.5) {
    intentType = "Reliability & Maintenance Lead";
    intentNote = `${pct(intent.fixes.share)} fixes/maintenance \u2014 stabilizes and hardens existing systems.`;
  } else if (intent.capabilities.share + intent.craft.share >= 0.68) {
    intentType = "Builder & Systems Thinker";
    intentNote = `${pct(intent.capabilities.share)} new work + ${pct(intent.craft.share)} craft/docs (n=${intent.sampleSize}).`;
  } else {
    intentNote = `${pct(intent.capabilities.share)} new \xB7 ${pct(intent.craft.share)} craft \xB7 ${pct(intent.fixes.share)} fixes (n=${intent.sampleSize}).`;
  }
  let followType = "Early-Stage Prototyper";
  let followNote = "Focused on exploration before formal releases or CI pipelines.";
  if (followThrough.totalReleases >= 20 && followThrough.graduatedRepos >= 8) {
    followType = "Production Shipper";
    followNote = `${fmtCompact(followThrough.totalReleases)} releases shipped; ${pct(followThrough.docsOrCiCoverage)} of active repos have docs/CI.`;
  } else if (followThrough.graduatedRepos >= 5 || followThrough.totalReleases >= 5) {
    followType = "Consistent Finisher";
    followNote = `${followThrough.graduatedRepos} graduated repos, ${fmtCompact(followThrough.totalReleases)} tagged releases, ${pct(followThrough.docsOrCiCoverage)} docs/CI.`;
  } else if (followThrough.docsOrCiCoverage >= 0.5) {
    followType = "Disciplined Builder";
    followNote = `${pct(followThrough.docsOrCiCoverage)} docs/CI coverage across active repos.`;
  }
  const topLayer = layers[0];
  const secondLayer = layers[1];
  const topLangName = languages[0]?.name ?? "Polyglot";
  let stackType = "Focused Specialist";
  if (activeOrgsCount >= 5 && topLayer && secondLayer && secondLayer.share >= 0.15) {
    stackType = "Ecosystem Systems Architect";
  } else if (topLayer && secondLayer && secondLayer.share >= 0.2) {
    stackType = `Full-Stack (${topLayer.layer} + ${secondLayer.layer})`;
  } else if (topLayer?.layer === "Systems") {
    stackType = "Native Systems Engineer";
  } else if (topLayer?.layer === "Web / UI") {
    stackType = "Web Platform Engineer";
  } else if (topLayer?.layer === "Data / Science") {
    stackType = "Data & Compute Engineer";
  } else if (activeOrgsCount >= 4) {
    stackType = "Multi-Org Tooling Builder";
  }
  const layerSummary = layers.slice(0, 3).map((l) => `${l.layer} ${pct(l.share)}`).join(" \xB7 ");
  const stackNote = layerSummary ? `${layerSummary} across ${activeOrgsCount} orgs (${fmtCompact(totalStars)}\u2605).` : `Primary stack: ${topLangName} across ${activeOrgsCount} orgs.`;
  const weekRatio = cadence.totalWeeks > 0 ? cadence.activeWeeks / cadence.totalWeeks : 0;
  let cadenceType = "Burst / Sprint Builder";
  if (weekRatio >= 0.9 && cadence.externalCommitShare >= 0.15) {
    cadenceType = "Sustained + Upstream Contributor";
  } else if (weekRatio >= 0.9) {
    cadenceType = "Sustained Year-Round Execution";
  } else if (weekRatio >= 0.65) {
    cadenceType = "Steady Multi-Quarter Cadence";
  } else if (weekRatio >= 0.35) {
    cadenceType = "Focused Project Cycles";
  }
  const extPct = pct(cadence.externalCommitShare);
  const cadenceNote = cadence.externalCommitCount > 0 ? `${cadence.longestActiveWeekStreak}w peak streak \xB7 ${extPct} external upstream commits.` : `${cadence.longestActiveWeekStreak}w peak week streak \xB7 ${cadence.activeDays} active days.`;
  const signals = [
    {
      axis: "Work Shape",
      metricLabel: "Commits \xB7 PRs \xB7 Reviews \xB7 Issues",
      rawValue: `${fmtCompact(totals.totalCommits)} \xB7 ${fmtCompact(totals.totalPRs)} \xB7 ${fmtCompact(totals.totalReviews)} \xB7 ${fmtCompact(totals.totalIssues)}`,
      barSegments: [
        { label: "Commits", value: totals.totalCommits, share: commitShare, colorRole: "accent" },
        { label: "PRs", value: totals.totalPRs, share: prShare, colorRole: "blue" },
        { label: "Reviews", value: totals.totalReviews, share: reviewShare, colorRole: "teal" },
        { label: "Issues", value: totals.totalIssues, share: issueShare, colorRole: "amber" }
      ],
      contributorType: workType,
      interpretation: workNote
    },
    {
      axis: "Change Intent",
      metricLabel: `New \xB7 Craft \xB7 Fixes (n=${intent.sampleSize})`,
      rawValue: `${pct(intent.capabilities.share)} \xB7 ${pct(intent.craft.share)} \xB7 ${pct(intent.fixes.share)}`,
      barSegments: [
        { label: "New Capabilities", value: intent.capabilities.count, share: intent.capabilities.share, colorRole: "teal" },
        { label: "Craft & Docs", value: intent.craft.count, share: intent.craft.share, colorRole: "violet" },
        { label: "Fixes & Maint.", value: intent.fixes.count, share: intent.fixes.share, colorRole: "amber" }
      ],
      contributorType: intentType,
      interpretation: intentNote
    },
    {
      axis: "Follow-Through",
      metricLabel: "Releases \xB7 Graduated \xB7 Docs/CI",
      rawValue: `${fmtCompact(followThrough.totalReleases)} \xB7 ${followThrough.graduatedRepos} \xB7 ${pct(followThrough.docsOrCiCoverage)}`,
      barSegments: [
        { label: "Graduated", value: followThrough.graduatedRepos, share: followThrough.activeNonForkRepos > 0 ? followThrough.graduatedRepos / followThrough.activeNonForkRepos : 0, colorRole: "teal" },
        { label: "Early/Other", value: Math.max(0, followThrough.activeNonForkRepos - followThrough.graduatedRepos), share: followThrough.activeNonForkRepos > 0 ? Math.max(0, followThrough.activeNonForkRepos - followThrough.graduatedRepos) / followThrough.activeNonForkRepos : 0, colorRole: "muted" }
      ],
      contributorType: followType,
      interpretation: followNote
    },
    {
      axis: "Stack & Leverage",
      metricLabel: "Layers \xB7 Orgs \xB7 Combined Stars",
      rawValue: `${topLangName} \xB7 ${activeOrgsCount} orgs \xB7 ${fmtCompact(totalStars)}\u2605`,
      barSegments: layers.slice(0, 4).map((l, idx) => ({
        label: l.layer,
        value: l.effectiveBytes,
        share: l.share,
        colorRole: ["accent", "blue", "violet", "teal"][idx] ?? "muted"
      })),
      contributorType: stackType,
      interpretation: stackNote
    },
    {
      axis: "Cadence & Reach",
      metricLabel: "Active Weeks \xB7 Streak \xB7 Upstream",
      rawValue: `${cadence.activeWeeks}/${cadence.totalWeeks}w \xB7 ${cadence.longestActiveWeekStreak}w \xB7 ${extPct}`,
      barSegments: [
        { label: "Active weeks", value: cadence.activeWeeks, share: weekRatio, colorRole: "blue" },
        { label: "Quiet weeks", value: Math.max(0, cadence.totalWeeks - cadence.activeWeeks), share: Math.max(0, 1 - weekRatio), colorRole: "muted" }
      ],
      contributorType: cadenceType,
      interpretation: cadenceNote
    }
  ];
  const primaryTitle = activeOrgsCount >= 5 && (topLayer?.layer === "Systems" || secondLayer?.layer === "Systems") ? "Ecosystem Architect" : stackType;
  const secondaryTitle = intent.capabilities.share >= 0.45 ? "Greenfield Builder" : intent.craft.share >= 0.4 ? "Systems Refiner" : followThrough.totalReleases >= 10 ? "Production Shipper" : workType;
  const topTwoLangs = languages.slice(0, 2).map((l) => l.name).join(" and ");
  const summaryParts = [];
  if (intent.sampleSize > 0) {
    summaryParts.push(
      `${pct(intent.capabilities.share + intent.craft.share)} creation & craft work across ${topTwoLangs || topLangName}`
    );
  } else {
    summaryParts.push(`Active ${topTwoLangs || topLangName} builder`);
  }
  if (followThrough.totalReleases > 0) {
    summaryParts.push(`${fmtCompact(followThrough.totalReleases)} shipped releases across ${activeOrgsCount} orgs`);
  } else {
    summaryParts.push(`contributing across ${activeOrgsCount} orgs`);
  }
  summaryParts.push(`${cadence.activeWeeks}/${cadence.totalWeeks} active weeks.`);
  const summary = summaryParts.join(", ").replace(/, (\d+\/\d+ active weeks\.)$/, " \xB7 $1");
  return {
    signals,
    archetype: {
      title: primaryTitle,
      subtitle: secondaryTitle,
      summary
    }
  };
}

// src/analytics/languages.ts
var BYTES_PER_COMMIT_CAP = 25e3;
var LAYER_MAP = {
  // Systems
  D: "Systems",
  Rust: "Systems",
  C: "Systems",
  "C++": "Systems",
  Zig: "Systems",
  Go: "Systems",
  Assembly: "Systems",
  GLSL: "Systems",
  HLSL: "Systems",
  // Web / UI
  TypeScript: "Web / UI",
  JavaScript: "Web / UI",
  Astro: "Web / UI",
  CSS: "Web / UI",
  SCSS: "Web / UI",
  Less: "Web / UI",
  Vue: "Web / UI",
  Svelte: "Web / UI",
  Dart: "Web / UI",
  QML: "Web / UI",
  Swift: "Web / UI",
  Kotlin: "Web / UI",
  // Tooling & Automation
  Shell: "Tooling",
  PowerShell: "Tooling",
  Batchfile: "Tooling",
  Makefile: "Tooling",
  CMake: "Tooling",
  Nix: "Tooling",
  Dockerfile: "Tooling",
  Ruby: "Tooling",
  Perl: "Tooling",
  Lua: "Tooling",
  Nushell: "Tooling",
  // Data / Science
  Python: "Data / Science",
  Julia: "Data / Science",
  R: "Data / Science",
  MATLAB: "Data / Science",
  SQL: "Data / Science",
  Jupyter: "Data / Science",
  "Jupyter Notebook": "Data / Science",
  Haskell: "Data / Science",
  OCaml: "Data / Science",
  // JVM / Managed
  Java: "JVM / Managed",
  "C#": "JVM / Managed",
  "F#": "JVM / Managed",
  Scala: "JVM / Managed",
  PHP: "JVM / Managed",
  Elixir: "JVM / Managed",
  Erlang: "JVM / Managed",
  Clojure: "JVM / Managed"
};
var DEFAULT_COLORS = {
  D: "#ba595e",
  TypeScript: "#3178c6",
  JavaScript: "#f1e05a",
  Rust: "#dea584",
  Astro: "#ff5a03",
  CSS: "#663399",
  Shell: "#89e051",
  PowerShell: "#012456",
  Python: "#3572a5",
  Go: "#00add8",
  Dart: "#00b4ab",
  Julia: "#a270ba",
  C: "#555555",
  "C++": "#f34b7d",
  Java: "#b07219",
  "C#": "#178600"
};
function classifyLayer(language) {
  return LAYER_MAP[language] ?? "Other";
}
function isExcludedRepo(repo, excludeSet) {
  const full = repo.nameWithOwner.toLowerCase();
  const short = repo.name.toLowerCase();
  return excludeSet.has(full) || excludeSet.has(short);
}
function computeLanguageAnalytics(repos, ownedSet, repoCommitCounts, options) {
  const excludeRepos = new Set(options.excludeRepos.map((r) => r.toLowerCase()));
  const excludeLangs = new Set(options.excludeLanguages.map((l) => l.toLowerCase()));
  const bytesPerCommit = options.bytesPerCommitCap ?? BYTES_PER_COMMIT_CAP;
  const weightedAcc = /* @__PURE__ */ new Map();
  const footprintAcc = /* @__PURE__ */ new Map();
  for (const repo of repos) {
    if (repo.isFork || repo.isArchived || isExcludedRepo(repo, excludeRepos)) {
      continue;
    }
    const codeLangs = repo.languages.filter(
      (l) => l.size > 0 && !excludeLangs.has(l.name.toLowerCase())
    );
    if (codeLangs.length === 0) continue;
    const totalCodeBytes = codeLangs.reduce((sum, l) => sum + l.size, 0);
    if (totalCodeBytes <= 0) continue;
    const isOwned = ownedSet.has(repo.owner.toLowerCase());
    if (isOwned) {
      for (const l of codeLangs) {
        let acc = footprintAcc.get(l.name);
        if (!acc) {
          acc = {
            name: l.name,
            color: l.color || DEFAULT_COLORS[l.name] || "#8b949e",
            effectiveBytes: 0,
            rawBytes: 0,
            repos: /* @__PURE__ */ new Set()
          };
          footprintAcc.set(l.name, acc);
        }
        acc.rawBytes += l.size;
        acc.effectiveBytes += l.size;
        acc.repos.add(repo.nameWithOwner);
      }
    }
    const commits = repoCommitCounts[repo.nameWithOwner] ?? 0;
    if (commits <= 0) continue;
    const weightFactor = Math.min(1, commits * bytesPerCommit / totalCodeBytes);
    for (const l of codeLangs) {
      const eff = l.size * weightFactor;
      if (eff <= 0) continue;
      let acc = weightedAcc.get(l.name);
      if (!acc) {
        acc = {
          name: l.name,
          color: l.color || DEFAULT_COLORS[l.name] || "#8b949e",
          effectiveBytes: 0,
          rawBytes: 0,
          repos: /* @__PURE__ */ new Set()
        };
        weightedAcc.set(l.name, acc);
      }
      acc.effectiveBytes += eff;
      acc.rawBytes += l.size;
      acc.repos.add(repo.nameWithOwner);
    }
  }
  const toSortedShares = (map) => {
    const total = Array.from(map.values()).reduce((sum, a) => sum + a.effectiveBytes, 0);
    return Array.from(map.values()).sort((a, b) => b.effectiveBytes - a.effectiveBytes).map((a) => ({
      name: a.name,
      color: a.color,
      effectiveBytes: Math.round(a.effectiveBytes),
      rawBytes: Math.round(a.rawBytes),
      share: total > 0 ? a.effectiveBytes / total : 0,
      layer: classifyLayer(a.name),
      repoCount: a.repos.size
    }));
  };
  const commitWeighted = toSortedShares(weightedAcc);
  const ownedFootprint = toSortedShares(footprintAcc);
  const layerMap = /* @__PURE__ */ new Map();
  for (const lang of commitWeighted) {
    let entry = layerMap.get(lang.layer);
    if (!entry) {
      entry = { bytes: 0, langs: [] };
      layerMap.set(lang.layer, entry);
    }
    entry.bytes += lang.effectiveBytes;
    entry.langs.push({ name: lang.name, bytes: lang.effectiveBytes });
  }
  const totalWeighted = commitWeighted.reduce((sum, l) => sum + l.effectiveBytes, 0);
  const layers = Array.from(layerMap.entries()).sort((a, b) => b[1].bytes - a[1].bytes).map(([layer, info]) => ({
    layer,
    share: totalWeighted > 0 ? info.bytes / totalWeighted : 0,
    effectiveBytes: info.bytes,
    topLanguages: info.langs.sort((a, b) => b.bytes - a.bytes).slice(0, 3).map((l) => l.name)
  }));
  return { commitWeighted, ownedFootprint, layers };
}

// src/analytics/org-significance.ts
function buildDateRange(startDate, endDate) {
  const dates = [];
  const cursor = /* @__PURE__ */ new Date(`${startDate}T00:00:00Z`);
  const end = /* @__PURE__ */ new Date(`${endDate}T00:00:00Z`);
  while (cursor.getTime() <= end.getTime()) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}
function median(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid] ?? 0;
  }
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}
function maxSlidingWindowSum(arr, windowSize) {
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
function computeOrgSignificance(dailyRepoCommits, dates, options = {}) {
  const halfLifeDays = options.halfLifeDays ?? 120;
  const maxVisibleLanes = options.maxVisibleLanes ?? 8;
  const minShare = options.minShare ?? 0.025;
  const dateIndex = /* @__PURE__ */ new Map();
  dates.forEach((d, idx) => dateIndex.set(d, idx));
  const lastIdx = Math.max(0, dates.length - 1);
  const accMap = /* @__PURE__ */ new Map();
  for (const entry of dailyRepoCommits) {
    const idx = dateIndex.get(entry.date);
    if (idx === void 0) continue;
    let acc = accMap.get(entry.owner);
    if (!acc) {
      acc = {
        org: entry.owner,
        dailyCounts: new Array(dates.length).fill(0),
        repoCounts: /* @__PURE__ */ new Map()
      };
      accMap.set(entry.owner, acc);
    }
    acc.dailyCounts[idx] = (acc.dailyCounts[idx] ?? 0) + entry.commitCount;
    acc.repoCounts.set(entry.repo, (acc.repoCounts.get(entry.repo) ?? 0) + entry.commitCount);
  }
  const rawRecords = [];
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
    const topRepos = Array.from(acc.repoCounts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, commits]) => ({ name, commits }));
    rawRecords.push({
      org: acc.org,
      rawCommits,
      decayedAuc,
      activeDays,
      peak30dCommits: maxSlidingWindowSum(acc.dailyCounts, 30),
      daysSinceLastCommit: lastActiveIdx >= 0 ? lastIdx - lastActiveIdx : dates.length,
      topRepos,
      dailyCounts: acc.dailyCounts
    });
  }
  rawRecords.sort((a, b) => b.decayedAuc - a.decayedAuc || b.rawCommits - a.rawCommits);
  const totalAuc = rawRecords.reduce((sum, r) => sum + r.decayedAuc, 0);
  const aucValues = rawRecords.map((r) => r.decayedAuc);
  const medAuc = median(aucValues);
  const meanAuc = aucValues.length > 0 ? totalAuc / aucValues.length : 0;
  const statisticalThreshold = Math.max(medAuc, 0.35 * meanAuc);
  const allOrgs = rawRecords.map((r, idx) => {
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
      dailyCounts: r.dailyCounts
    };
  });
  const kept = [];
  const overflow = [];
  for (const org of allOrgs) {
    if (org.significant && kept.length < maxVisibleLanes) {
      kept.push({ ...org, colorIndex: kept.length });
    } else {
      overflow.push(org);
    }
  }
  if (kept.length === 0 && allOrgs.length > 0) {
    const first = allOrgs[0];
    if (first) {
      kept.push({ ...first, significant: true, colorIndex: 0 });
      overflow.shift();
    }
  }
  const lanes = [...kept];
  if (overflow.length > 0) {
    const otherDaily = new Array(dates.length).fill(0);
    let otherRaw = 0;
    let otherAuc = 0;
    let otherActiveDays = 0;
    let otherLastIdx = -1;
    const repoSums = /* @__PURE__ */ new Map();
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
    const otherTopRepos = Array.from(repoSums.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, commits]) => ({ name, commits }));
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
      dailyCounts: otherDaily
    });
  }
  return { lanes, allOrgs };
}

// src/analytics/pipeline.ts
function computeCadence(dates, dailyTotals, repoCommitCounts, ownedSet) {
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
      break;
    }
  }
  const totalWeeks = Math.max(1, Math.ceil(dates.length / 7));
  const weekHasCommit = [];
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
    ownEcosystemCommitCount: ownCount
  };
}
function buildYearActivity(year, window, halfLifeDays) {
  const dates = buildDateRange(window.startDate, window.endDate);
  const dateIndex = /* @__PURE__ */ new Map();
  dates.forEach((d, idx) => dateIndex.set(d, idx));
  const dailyTotals = new Array(dates.length).fill(0);
  for (const day of window.calendarDays) {
    const idx = dateIndex.get(day.date);
    if (idx !== void 0) {
      dailyTotals[idx] = day.count;
    }
  }
  const { lanes, allOrgs } = computeOrgSignificance(window.dailyRepoCommits, dates, {
    halfLifeDays,
    maxVisibleLanes: 12
  });
  const dailyRepoDetails = {};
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
      topRepos: l.topRepos
    })),
    allOrgs: allOrgs.map((o) => ({
      org: o.org,
      rawCommits: o.rawCommits,
      decayedAuc: o.decayedAuc,
      share: o.share,
      activeDays: o.activeDays,
      peak30dCommits: o.peak30dCommits,
      daysSinceLastCommit: o.daysSinceLastCommit,
      significant: o.significant
    })),
    dailyRepoDetails
  };
}
function analyzeSnapshot(raw, config) {
  const ownedSet = /* @__PURE__ */ new Set([
    raw.user.login.toLowerCase(),
    ...config.orgs.map((o) => o.trim().toLowerCase()).filter(Boolean)
  ]);
  const repoMap = /* @__PURE__ */ new Map();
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
  const dates = buildDateRange(raw.rolling.startDate, raw.rolling.endDate);
  const dateIndex = /* @__PURE__ */ new Map();
  dates.forEach((d, idx) => dateIndex.set(d, idx));
  const dailyTotals = new Array(dates.length).fill(0);
  for (const day of raw.rolling.calendarDays) {
    const idx = dateIndex.get(day.date);
    if (idx !== void 0) {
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
      excludeLanguages: config.excludeLanguages
    }
  );
  const intent = computeIntentBreakdown(raw.commitSamples, raw.prs);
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
      if (repo.releaseCount > 0 || commits >= 10 && (repo.hasDocs || repo.hasWorkflows || repo.hasChangelog)) {
        graduatedRepos += 1;
      }
    }
  }
  const followThrough = {
    totalReleases,
    releasedRepos,
    activeNonForkRepos,
    graduatedRepos,
    docsOrCiCoverage: activeNonForkRepos > 0 ? docsOrCiCount / activeNonForkRepos : 0,
    docsCount,
    ciCount,
    changelogCount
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
    significantOrgs: allOrgs.filter((o) => o.significant)
  });
  const yearExports = [];
  for (const [yearStr, win] of Object.entries(raw.extraYears)) {
    const yearNum = Number(yearStr);
    yearExports.push(buildYearActivity(yearNum, win, config.halfLifeDays));
  }
  yearExports.sort((a, b) => b.year - a.year);
  const snapshot = {
    schemaVersion: 1,
    generatorVersion: VERSION,
    generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    user: {
      login: raw.user.login,
      name: raw.user.name,
      createdAt: raw.user.createdAt,
      availableYears: raw.user.contributionYears
    },
    scope: {
      orgsConfigured: config.orgs,
      orgsActiveInWindow: activeOrgsCount,
      reposAnalyzed: allRepos.length,
      excludedRepos: config.excludeRepos,
      excludedLanguages: config.excludeLanguages,
      halfLifeDays: config.halfLifeDays,
      windowStart: raw.rolling.startDate,
      windowEnd: raw.rolling.endDate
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
      graduatedRepos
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
    yearsExported: yearExports.map((y) => y.year)
  };
  return { snapshot, yearExports };
}

// src/github.ts
var GRAPHQL_ENDPOINT = "https://api.github.com/graphql";
var MAX_RETRY_ATTEMPTS = 4;
var MIN_BISECT_DAYS = 7;
var MAX_REPOS_PER_WINDOW = 100;
function sleep(ms) {
  return new Promise((resolve3) => setTimeout(resolve3, ms));
}
function toIsoDate(d) {
  return d.toISOString().slice(0, 10);
}
function addDaysUtc(d, days) {
  const next = new Date(d.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}
function buildMonthlySlices(start, end) {
  const slices = [];
  let cursor = new Date(start.getTime());
  while (cursor.getTime() < end.getTime()) {
    const next = addDaysUtc(cursor, 30);
    const sliceEnd = next.getTime() < end.getTime() ? next : new Date(end.getTime());
    slices.push({ from: new Date(cursor.getTime()), to: sliceEnd });
    cursor = new Date(sliceEnd.getTime() + 1e3);
  }
  return slices;
}
var GitHubClient = class {
  token;
  fetchImpl;
  constructor(token, fetchImpl = fetch) {
    this.token = token;
    this.fetchImpl = fetchImpl;
  }
  async graphql(query, variables = {}) {
    let lastError = null;
    for (let attempt = 0; attempt < MAX_RETRY_ATTEMPTS; attempt++) {
      try {
        const res = await this.fetchImpl(GRAPHQL_ENDPOINT, {
          method: "POST",
          headers: {
            Authorization: `bearer ${this.token}`,
            "Content-Type": "application/json",
            "User-Agent": "dev-centr-profile-snapshot"
          },
          body: JSON.stringify({ query, variables })
        });
        if (res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504) {
          const retryAfter = Number(res.headers.get("retry-after") ?? "0");
          const waitMs = retryAfter > 0 ? retryAfter * 1e3 : 1200 * 2 ** attempt;
          lastError = new Error(`GitHub GraphQL HTTP ${res.status}`);
          await sleep(waitMs);
          continue;
        }
        if (!res.ok) {
          const text = await res.text();
          throw new Error(`GitHub GraphQL HTTP ${res.status}: ${text.slice(0, 300)}`);
        }
        const payload = await res.json();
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
          await sleep(1e3 * 2 ** attempt);
        }
      }
    }
    throw lastError ?? new Error("GitHub GraphQL request failed");
  }
};
function normalizeRepo(node) {
  const languages = (node.languages?.edges ?? []).map((e) => ({
    name: e.node.name,
    color: e.node.color ?? "#8b949e",
    size: e.size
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
    primaryLanguage: node.primaryLanguage ? { name: node.primaryLanguage.name, color: node.primaryLanguage.color ?? "#8b949e" } : null,
    languages,
    releaseCount: node.releases?.totalCount ?? 0,
    hasDocs: Boolean(node.hasDocs),
    hasChangelog: Boolean(node.hasChangelogMd || node.hasChangelogAdoc),
    hasWorkflows: Boolean(node.hasWorkflows)
  };
}
var REPO_METADATA_FIELDS = `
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
async function fetchWindowCommits(client, login, from, to, dailyMap, repoCounts, repoStubs, onSliceLog) {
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
  const spanDays = (to.getTime() - from.getTime()) / (24 * 60 * 60 * 1e3);
  const data = await client.graphql(query, {
    login,
    from: from.toISOString(),
    to: to.toISOString()
  });
  const repos = data.user.contributionsCollection.commitContributionsByRepository;
  if (repos.length >= MAX_REPOS_PER_WINDOW && spanDays > MIN_BISECT_DAYS) {
    const midMs = Math.floor((from.getTime() + to.getTime()) / 2);
    const midDate = new Date(midMs);
    const nextAfterMid = new Date(midMs + 1e3);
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
        primaryLanguage: r.primaryLanguage ? { name: r.primaryLanguage.name, color: r.primaryLanguage.color ?? "#8b949e" } : null,
        languages: [],
        releaseCount: 0,
        hasDocs: false,
        hasChangelog: false,
        hasWorkflows: false
      });
    }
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
          primaryLanguage: r.primaryLanguage ? { name: r.primaryLanguage.name, color: r.primaryLanguage.color ?? "#8b949e" } : null
        });
      }
    }
    if (item.contributions.nodes.length === 0 && item.contributions.totalCount > 0) {
      repoCounts.set(key, (repoCounts.get(key) ?? 0) + item.contributions.totalCount);
    }
  }
}
async function fetchYearWindow(client, login, label, start, end, onProgress) {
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
  const calRes = await client.graphql(calQuery, {
    login,
    from: start.toISOString(),
    to: end.toISOString()
  });
  const cc = calRes.user.contributionsCollection;
  const calendarDays = [];
  for (const w of cc.contributionCalendar.weeks) {
    for (const d of w.contributionDays) {
      calendarDays.push({ date: d.date, count: d.contributionCount, weekday: d.weekday });
    }
  }
  const dailyMap = /* @__PURE__ */ new Map();
  const fallbackRepoCounts = /* @__PURE__ */ new Map();
  const repoStubs = /* @__PURE__ */ new Map();
  const slices = buildMonthlySlices(start, end);
  for (const slice of slices) {
    await fetchWindowCommits(client, login, slice.from, slice.to, dailyMap, fallbackRepoCounts, repoStubs, onProgress);
  }
  const repoCommitCounts = {};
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
      calendarTotal: cc.contributionCalendar.totalContributions
    },
    calendarDays,
    dailyRepoCommits: Array.from(dailyMap.values()),
    repoCommitCounts,
    repoMetaStubs: Object.fromEntries(repoStubs.entries())
  };
}
async function fetchOwnedRepos(client, login) {
  const results = [];
  let cursor = null;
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
    const data = await client.graphql(query, { login, cursor });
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
async function fetchOrgRepos(client, org, onProgress) {
  const results = [];
  let cursor = null;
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
      const data = await client.graphql(query, { org, cursor });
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
async function fetchAuthoredPRs(client, login) {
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
  const data = await client.graphql(query, { login });
  return data.user.pullRequests.nodes.map((n) => ({
    title: n.title,
    state: n.state,
    merged: n.merged,
    createdAt: n.createdAt,
    repo: n.repository.nameWithOwner,
    owner: n.repository.owner.login,
    labels: n.labels.nodes.map((l) => l.name)
  }));
}
async function fetchCommitSamples(client, userId, topRepos, sinceIso) {
  const samples = [];
  const batchSize = 6;
  const targets = topRepos.slice(0, 18);
  for (let i = 0; i < targets.length; i += batchSize) {
    const batch = targets.slice(i, i + batchSize);
    const aliases = batch.map((fullName, idx) => {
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
    }).filter(Boolean).join("\n");
    if (!aliases) continue;
    const query = `query($authorId: ID!, $since: GitTimestamp!) { ${aliases} }`;
    try {
      const data = await client.graphql(query, { authorId: userId, since: sinceIso });
      for (const value of Object.values(data)) {
        const nodes = value?.defaultBranchRef?.target?.history?.nodes;
        if (!value || !nodes) continue;
        for (const n of nodes) {
          samples.push({
            repo: value.nameWithOwner,
            headline: n.messageHeadline,
            committedDate: n.committedDate
          });
        }
      }
    } catch {
    }
  }
  return samples;
}
async function collectGitHubData(config, onProgress) {
  const client = new GitHubClient(config.token);
  onProgress?.(`Fetching profile header for ${config.username}...`);
  const header = await client.graphql(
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
  const now = config.asOfDate ? new Date(config.asOfDate.getTime()) : /* @__PURE__ */ new Date();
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
  const extraYears = {};
  for (const year of config.years) {
    if (!Number.isFinite(year) || year < 2008 || year > now.getUTCFullYear()) continue;
    const start = new Date(Date.UTC(year, 0, 1, 0, 0, 0));
    const end = year === now.getUTCFullYear() ? rollingEnd : new Date(Date.UTC(year, 11, 31, 23, 59, 59));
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
  const orgRepos = {};
  const uniqueOrgs = Array.from(new Set(config.orgs.map((o) => o.trim()).filter(Boolean)));
  for (const org of uniqueOrgs) {
    onProgress?.(`Fetching repositories for org ${org}...`);
    orgRepos[org] = await fetchOrgRepos(client, org, onProgress);
  }
  onProgress?.(`Fetching authored pull requests...`);
  const prs = await fetchAuthoredPRs(client, header.user.login);
  const excludeSet = new Set(config.excludeRepos.map((r) => r.toLowerCase()));
  const topActiveRepos = Object.entries(rolling.repoCommitCounts).filter(([fullName]) => {
    const lower = fullName.toLowerCase();
    const short = lower.split("/")[1] ?? lower;
    return !excludeSet.has(lower) && !excludeSet.has(short);
  }).sort((a, b) => b[1] - a[1]).slice(0, 18).map(([fullName]) => fullName);
  onProgress?.(`Sampling authored commit headlines across ${topActiveRepos.length} active repos...`);
  const commitSamples = await fetchCommitSamples(client, header.user.id, topActiveRepos, rollingStart.toISOString());
  return {
    user: {
      id: header.user.id,
      login: header.user.login,
      name: header.user.name ?? header.user.login,
      createdAt: header.user.createdAt,
      avatarUrl: header.user.avatarUrl,
      contributionYears: header.user.contributionsCollection.contributionYears
    },
    rolling,
    extraYears,
    ownedRepos,
    orgRepos,
    prs,
    commitSamples
  };
}

// src/render/svg-utils.ts
function escapeXml(str) {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
function truncate(str, maxChars) {
  if (str.length <= maxChars) return str;
  if (maxChars <= 1) return str.slice(0, maxChars);
  return `${str.slice(0, maxChars - 1).trimEnd()}\u2026`;
}
function fmtNum(n) {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e4) return `${(n / 1e3).toFixed(1)}k`;
  return n.toLocaleString("en-US");
}
function fmtPct(share, decimals = 0) {
  return `${(share * 100).toFixed(decimals)}%`;
}
function segClass(role) {
  switch (role) {
    case "accent":
      return "seg-accent";
    case "blue":
      return "seg-blue";
    case "teal":
      return "seg-teal";
    case "amber":
      return "seg-amber";
    case "violet":
      return "seg-violet";
    default:
      return "seg-muted";
  }
}

// src/render/theme.ts
var LIGHT_PALETTE = {
  canvas: "#f6f8fa",
  surface: "#ffffff",
  surfaceAlt: "#f3f6f9",
  border: "#d0d7de",
  borderSubtle: "#e5e9ee",
  text: "#1f2328",
  textMuted: "#59636e",
  textSubtle: "#6e7781",
  accent: "#b4415e",
  accentSoft: "#fbeaf0",
  accentText: "#8e2844",
  blue: "#0969da",
  teal: "#1a7f64",
  amber: "#b56900",
  violet: "#7548c2",
  barTrack: "#eaeef2",
  heatmapEmpty: "#eff2f5",
  sparkFill: "#dbeafe",
  sparkStroke: "#0969da",
  orgColors: [
    "#b4415e",
    "#0969da",
    "#1a7f64",
    "#7548c2",
    "#c2590a",
    "#0e7c86",
    "#5c7a1f",
    "#a23b8f"
  ],
  otherColor: "#6e7781"
};
var DARK_PALETTE = {
  canvas: "#0d1117",
  surface: "#12171f",
  surfaceAlt: "#19202b",
  border: "#2c3543",
  borderSubtle: "#212834",
  text: "#e6edf3",
  textMuted: "#9aa6b2",
  textSubtle: "#7d8896",
  accent: "#e26d8a",
  accentSoft: "#2b1720",
  accentText: "#f6a5b8",
  blue: "#58a6ff",
  teal: "#3fb9a0",
  amber: "#e3b341",
  violet: "#b392f0",
  barTrack: "#212834",
  heatmapEmpty: "#1b222c",
  sparkFill: "#1a2f4d",
  sparkStroke: "#58a6ff",
  orgColors: [
    "#e26d8a",
    "#58a6ff",
    "#3fb9a0",
    "#b392f0",
    "#f0883e",
    "#56d4dd",
    "#a5d65c",
    "#df82d4"
  ],
  otherColor: "#8b949e"
};
function tokenRef(role, fallback) {
  return `var(--themed-svg-snapshot-${role}, ${fallback})`;
}
function buildThemeStyleBlock(mode) {
  const baseFont = `-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif`;
  const monoFont = `ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace`;
  if (mode === "light" || mode === "dark") {
    const p = mode === "dark" ? DARK_PALETTE : LIGHT_PALETTE;
    return `
    .font-sans { font-family: ${baseFont}; }
    .font-mono { font-family: ${monoFont}; }
    .bg-surface { fill: ${p.surface}; }
    .bg-surface-alt { fill: ${p.surfaceAlt}; }
    .bg-accent-soft { fill: ${p.accentSoft}; }
    .stroke-border { stroke: ${p.border}; }
    .stroke-subtle { stroke: ${p.borderSubtle}; }
    .text-main { fill: ${p.text}; }
    .text-muted { fill: ${p.textMuted}; }
    .text-subtle { fill: ${p.textSubtle}; }
    .text-accent { fill: ${p.accentText}; }
    .bar-track { fill: ${p.barTrack}; }
    .seg-accent { fill: ${p.accent}; }
    .seg-blue { fill: ${p.blue}; }
    .seg-teal { fill: ${p.teal}; }
    .seg-amber { fill: ${p.amber}; }
    .seg-violet { fill: ${p.violet}; }
    .seg-muted { fill: ${p.textSubtle}; }
    .hm-empty { fill: ${p.heatmapEmpty}; }
    .spark-fill { fill: ${p.sparkFill}; }
    .spark-stroke { stroke: ${p.sparkStroke}; }
    .kpi-value { font-weight: 700; font-size: 18px; fill: ${p.text}; }
    .kpi-label { font-weight: 500; font-size: 10.5px; fill: ${p.textMuted}; }
    `;
  }
  const l = LIGHT_PALETTE;
  const d = DARK_PALETTE;
  const varsBlock = (p) => `
      --themed-svg-snapshot-surface: ${p.surface};
      --themed-svg-snapshot-surface-alt: ${p.surfaceAlt};
      --themed-svg-snapshot-border: ${p.border};
      --themed-svg-snapshot-border-subtle: ${p.borderSubtle};
      --themed-svg-snapshot-text: ${p.text};
      --themed-svg-snapshot-text-muted: ${p.textMuted};
      --themed-svg-snapshot-text-subtle: ${p.textSubtle};
      --themed-svg-snapshot-accent: ${p.accent};
      --themed-svg-snapshot-accent-soft: ${p.accentSoft};
      --themed-svg-snapshot-accent-text: ${p.accentText};
      --themed-svg-snapshot-blue: ${p.blue};
      --themed-svg-snapshot-teal: ${p.teal};
      --themed-svg-snapshot-amber: ${p.amber};
      --themed-svg-snapshot-violet: ${p.violet};
      --themed-svg-snapshot-bar-track: ${p.barTrack};
      --themed-svg-snapshot-hm-empty: ${p.heatmapEmpty};
      --themed-svg-snapshot-spark-fill: ${p.sparkFill};
      --themed-svg-snapshot-spark-stroke: ${p.sparkStroke};
  `;
  return `
    svg { ${varsBlock(l)} }
    @media (prefers-color-scheme: dark) {
      svg { ${varsBlock(d)} }
    }
    .font-sans { font-family: ${baseFont}; }
    .font-mono { font-family: ${monoFont}; }
    .bg-surface { fill: ${tokenRef("surface", l.surface)}; }
    .bg-surface-alt { fill: ${tokenRef("surface-alt", l.surfaceAlt)}; }
    .bg-accent-soft { fill: ${tokenRef("accent-soft", l.accentSoft)}; }
    .stroke-border { stroke: ${tokenRef("border", l.border)}; }
    .stroke-subtle { stroke: ${tokenRef("border-subtle", l.borderSubtle)}; }
    .text-main { fill: ${tokenRef("text", l.text)}; }
    .text-muted { fill: ${tokenRef("text-muted", l.textMuted)}; }
    .text-subtle { fill: ${tokenRef("text-subtle", l.textSubtle)}; }
    .text-accent { fill: ${tokenRef("accent-text", l.accentText)}; }
    .bar-track { fill: ${tokenRef("bar-track", l.barTrack)}; }
    .seg-accent { fill: ${tokenRef("accent", l.accent)}; }
    .seg-blue { fill: ${tokenRef("blue", l.blue)}; }
    .seg-teal { fill: ${tokenRef("teal", l.teal)}; }
    .seg-amber { fill: ${tokenRef("amber", l.amber)}; }
    .seg-violet { fill: ${tokenRef("violet", l.violet)}; }
    .seg-muted { fill: ${tokenRef("text-subtle", l.textSubtle)}; }
    .hm-empty { fill: ${tokenRef("hm-empty", l.heatmapEmpty)}; }
    .spark-fill { fill: ${tokenRef("spark-fill", l.sparkFill)}; }
    .spark-stroke { stroke: ${tokenRef("spark-stroke", l.sparkStroke)}; }
    .kpi-value { font-weight: 700; font-size: 18px; fill: ${tokenRef("text", l.text)}; }
    .kpi-label { font-weight: 500; font-size: 10.5px; fill: ${tokenRef("text-muted", l.textMuted)}; }
  `;
}
function orgColorForMode(mode, colorIndex, isOther) {
  if (isOther) {
    return mode === "dark" ? DARK_PALETTE.otherColor : LIGHT_PALETTE.otherColor;
  }
  const palette = mode === "dark" ? DARK_PALETTE.orgColors : LIGHT_PALETTE.orgColors;
  return palette[colorIndex % palette.length] ?? "#6e7781";
}
function parseHexRgb(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m || !m[1]) return null;
  const v = m[1];
  return [
    parseInt(v.slice(0, 2), 16),
    parseInt(v.slice(2, 4), 16),
    parseInt(v.slice(4, 6), 16)
  ];
}
function toHexRgb(r, g, b) {
  const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${clamp(r).toString(16).padStart(2, "0")}${clamp(g).toString(16).padStart(2, "0")}${clamp(b).toString(16).padStart(2, "0")}`;
}
function adjustColorForMode(hex, mode) {
  const rgb = parseHexRgb(hex);
  if (!rgb) return hex;
  const [r, g, b] = rgb;
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  if (mode === "dark" && lum < 0.14) {
    const t = 0.52;
    return toHexRgb(r + (138 - r) * t, g + (180 - g) * t, b + (248 - b) * t);
  }
  if (mode === "adaptive" && lum < 0.06) {
    const t = 0.3;
    return toHexRgb(r + (91 - r) * t, g + (143 - g) * t, b + (217 - b) * t);
  }
  return hex;
}

// src/render/svg-heatmap.ts
var CARD_WIDTH = 860;
var PAD_X = 24;
var LABEL_COL_W = 236;
var GRID_X = PAD_X + LABEL_COL_W;
var GRID_W = CARD_WIDTH - PAD_X - GRID_X;
var MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function intensityOpacity(count, p95) {
  if (count <= 0) return 0;
  const ratio = count / Math.max(1, p95);
  if (ratio <= 0.25) return 0.34;
  if (ratio <= 0.55) return 0.6;
  if (ratio <= 0.85) return 0.82;
  return 1;
}
function percentile(values, p) {
  const positives = values.filter((v) => v > 0).sort((a, b) => a - b);
  if (positives.length === 0) return 1;
  const idx = Math.min(positives.length - 1, Math.floor(positives.length * p));
  return positives[idx] ?? 1;
}
function renderHeatmapSvg(data, mode = "adaptive") {
  const lanes = data.orgHeatmapLanes;
  const laneH = 22;
  const laneGap = 5;
  const headerH = 56;
  const sparkH = 44;
  const monthAxisH = 20;
  const lanesStartY = headerH + sparkH + monthAxisH;
  const footerH = 38;
  const totalHeight = lanesStartY + Math.max(1, lanes.length) * (laneH + laneGap) + footerH;
  const numDays = Math.max(1, data.dates.length);
  const colW = GRID_W / numDays;
  const maxDaily = Math.max(1, ...data.dailyTotals);
  const sparkY = headerH;
  const sparkPlotH = sparkH - 12;
  const sparkPoints = data.dailyTotals.map((v, i) => {
    const x = GRID_X + (i + 0.5) * colW;
    const y = sparkY + sparkPlotH - v / maxDaily * (sparkPlotH - 4);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const sparkLinePath = sparkPoints.length > 0 ? `M ${sparkPoints.join(" L ")}` : "";
  const sparkAreaPath = sparkPoints.length > 0 ? `M ${GRID_X.toFixed(1)},${(sparkY + sparkPlotH).toFixed(1)} L ${sparkPoints.join(" L ")} L ${(GRID_X + GRID_W).toFixed(1)},${(sparkY + sparkPlotH).toFixed(1)} Z` : "";
  const monthTicks = [];
  let lastMonth = -1;
  for (let i = 0; i < data.dates.length; i++) {
    const d = data.dates[i] ?? "";
    const monthNum = Number(d.slice(5, 7)) - 1;
    const dayNum = Number(d.slice(8, 10));
    if (monthNum !== lastMonth && dayNum <= 10) {
      monthTicks.push({
        label: MONTH_SHORT[monthNum] ?? "",
        x: GRID_X + i * colW
      });
      lastMonth = monthNum;
    }
  }
  const monthXml = monthTicks.map(
    (t) => `
      <line x1="${t.x.toFixed(1)}" y1="${lanesStartY - 5}" x2="${t.x.toFixed(1)}" y2="${lanesStartY + Math.max(1, lanes.length) * (laneH + laneGap) - laneGap}" class="stroke-subtle" stroke-width="1" stroke-dasharray="2,2" opacity="0.6" />
      <text x="${(t.x + 2).toFixed(1)}" y="${lanesStartY - 9}" class="font-sans text-subtle" font-size="9.5">${escapeXml(t.label)}</text>`
  ).join("");
  const lanesXml = lanes.map((lane, laneIdx) => {
    const y = lanesStartY + laneIdx * (laneH + laneGap);
    const color = orgColorForMode(mode, lane.colorIndex, lane.isOther);
    const p95 = percentile(lane.dailyCounts, 0.92);
    const cells = [];
    const rectW = Math.max(1.2, colW - 0.15);
    for (let i = 0; i < lane.dailyCounts.length; i++) {
      const c = lane.dailyCounts[i] ?? 0;
      if (c <= 0) continue;
      const opacity = intensityOpacity(c, p95);
      const x = GRID_X + i * colW;
      cells.push(
        `<rect x="${x.toFixed(2)}" y="2" width="${rectW.toFixed(2)}" height="${laneH - 4}" rx="0.8" fill="${escapeXml(color)}" fill-opacity="${opacity.toFixed(2)}" />`
      );
    }
    const metaLabel = `${fmtPct(lane.share, 0)} \xB7 ${fmtNum(lane.rawCommits)}`;
    return `
      <g transform="translate(0, ${y})">
        <circle cx="${PAD_X + 5}" cy="${laneH / 2}" r="4.5" fill="${escapeXml(color)}" />
        <text x="${PAD_X + 16}" y="${laneH / 2 + 4}" class="font-sans text-main" font-size="11" font-weight="${lane.isOther ? "500" : "600"}">${escapeXml(truncate(lane.org, 22))}</text>
        <text x="${GRID_X - 12}" y="${laneH / 2 + 3.5}" text-anchor="end" class="font-mono text-subtle" font-size="9.5">${escapeXml(metaLabel)}</text>

        <rect x="${GRID_X}" y="2" width="${GRID_W}" height="${laneH - 4}" rx="3" class="hm-empty" />
        ${cells.join("")}
      </g>`;
  }).join("");
  const titleText = `${data.user.name} (@${data.user.login}) \u2014 Org-Stratified Activity Heatmap`;
  const descText = `365-day daily commit lanes across ${lanes.length} org groups filtered by exponential decay AUC (half-life ${data.scope.halfLifeDays} days).`;
  const legendX = CARD_WIDTH - PAD_X - 134;
  const legendXml = `
    <g transform="translate(${legendX}, 23)">
      <text x="0" y="9" class="font-sans text-subtle" font-size="9.5">Less</text>
      <rect x="28" y="1" width="10" height="10" rx="2" class="hm-empty" />
      <rect x="41" y="1" width="10" height="10" rx="2" fill="${escapeXml(orgColorForMode(mode, 0))}" fill-opacity="0.34" />
      <rect x="54" y="1" width="10" height="10" rx="2" fill="${escapeXml(orgColorForMode(mode, 0))}" fill-opacity="0.60" />
      <rect x="67" y="1" width="10" height="10" rx="2" fill="${escapeXml(orgColorForMode(mode, 0))}" fill-opacity="0.82" />
      <rect x="80" y="1" width="10" height="10" rx="2" fill="${escapeXml(orgColorForMode(mode, 0))}" fill-opacity="1.00" />
      <text x="95" y="9" class="font-sans text-subtle" font-size="9.5">More</text>
    </g>
  `;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_WIDTH}" height="${totalHeight}" viewBox="0 0 ${CARD_WIDTH} ${totalHeight}" preserveAspectRatio="xMidYMid meet" role="img" aria-labelledby="snap-hm-title snap-hm-desc">
  <title id="snap-hm-title">${escapeXml(titleText)}</title>
  <desc id="snap-hm-desc">${escapeXml(descText)}</desc>
  <style>${buildThemeStyleBlock(mode)}</style>

  <rect x="0.5" y="0.5" width="${CARD_WIDTH - 1}" height="${totalHeight - 1}" rx="12" class="bg-surface stroke-border" stroke-width="1" />

  <!-- Header -->
  <text x="${PAD_X}" y="30" class="font-sans text-main" font-size="16" font-weight="700">Org-Stratified Activity Heatmap (365d)</text>
  <text x="${PAD_X}" y="46" class="font-sans text-muted" font-size="10.5">Ranked &amp; culled by decayed activity AUC (half-life H=${data.scope.halfLifeDays}d) \xB7 % share &amp; raw commits</text>
  ${legendXml}

  <!-- Aggregate sparkline -->
  <text x="${PAD_X}" y="${sparkY + 18}" class="font-sans text-main" font-size="11" font-weight="600">All Activity</text>
  <text x="${PAD_X}" y="${sparkY + 32}" class="font-mono text-subtle" font-size="9.5">peak ${fmtNum(maxDaily)}/day</text>
  <path d="${sparkAreaPath}" class="spark-fill" opacity="0.55" />
  <path d="${sparkLinePath}" fill="none" class="spark-stroke" stroke-width="1.4" stroke-linejoin="round" />

  <!-- Month grid lines & labels -->
  ${monthXml}

  <!-- Org Swimlanes -->
  ${lanesXml}

  <!-- Footer -->
  <text x="${PAD_X}" y="${totalHeight - 14}" class="font-sans text-subtle" font-size="9.5">${data.allOrgs.length} total active owners/orgs in window \xB7 intense bursts stay visible until decayed area falls below significance</text>
  <text x="${CARD_WIDTH - PAD_X}" y="${totalHeight - 14}" text-anchor="end" class="font-mono text-subtle" font-size="9.5">${escapeXml(data.scope.windowStart)} \u2192 ${escapeXml(data.scope.windowEnd)}</text>
</svg>
`;
}

// src/render/svg-overview.ts
var CARD_WIDTH2 = 860;
var PAD_X2 = 24;
function renderOverviewSvg(data, mode = "adaptive") {
  const rowHeight = 52;
  const rowsStartY = 198;
  const tableHeaderH = 26;
  const tableBottomY = rowsStartY + tableHeaderH + data.signals.length * rowHeight;
  const langsTopY = tableBottomY + 20;
  const langsHeight = 96;
  const footerH = 34;
  const totalHeight = langsTopY + langsHeight + footerH;
  const titleText = `${data.user.name} (@${data.user.login}) \u2014 Developer Profile Snapshot`;
  const descText = `${data.archetype.title} \xB7 ${data.archetype.subtitle}. ${data.archetype.summary}`;
  const pillText = `${data.archetype.title} \xB7 ${data.archetype.subtitle}`;
  const pillW = Math.min(340, Math.max(170, Math.round(pillText.length * 6.5 + 24)));
  const pillX = CARD_WIDTH2 - PAD_X2 - pillW;
  const kpis = [
    { label: "Contributions (365d)", value: fmtNum(data.kpis.totalContributions) },
    { label: "Releases Shipped", value: fmtNum(data.kpis.totalReleases) },
    { label: "Active Orgs", value: fmtNum(data.kpis.activeOrgs) },
    { label: "Stars (Personal + Orgs)", value: fmtNum(data.kpis.totalStars) },
    { label: "Active Weeks", value: `${data.kpis.activeWeeks}/${data.kpis.totalWeeks}` }
  ];
  const kpiGap = 10;
  const kpiBoxW = (CARD_WIDTH2 - PAD_X2 * 2 - kpiGap * (kpis.length - 1)) / kpis.length;
  const kpiY = 98;
  const kpiH = 58;
  const kpiXml = kpis.map((k, idx) => {
    const x = PAD_X2 + idx * (kpiBoxW + kpiGap);
    return `
      <g transform="translate(${x.toFixed(1)}, ${kpiY})">
        <rect x="0" y="0" width="${kpiBoxW.toFixed(1)}" height="${kpiH}" rx="8" class="bg-surface-alt stroke-subtle" stroke-width="1" />
        <text x="12" y="27" class="font-sans kpi-value">${escapeXml(k.value)}</text>
        <text x="12" y="45" class="font-sans kpi-label">${escapeXml(k.label)}</text>
      </g>`;
  }).join("");
  const col1X = PAD_X2 + 12;
  const col2X = PAD_X2 + 196;
  const col3X = PAD_X2 + 444;
  const barW = 228;
  const tableW = CARD_WIDTH2 - PAD_X2 * 2;
  const signalRowsXml = data.signals.map((row, idx) => {
    const y = rowsStartY + tableHeaderH + idx * rowHeight;
    const divider = idx < data.signals.length - 1 ? `<line x1="${PAD_X2}" y1="${y + rowHeight}" x2="${CARD_WIDTH2 - PAD_X2}" y2="${y + rowHeight}" class="stroke-subtle" stroke-width="1" />` : "";
    let barXml = "";
    if (row.barSegments && row.barSegments.length > 0) {
      const clipId = `sig-bar-clip-${idx}`;
      let cursor = 0;
      const rects = row.barSegments.map((seg) => {
        const w = Math.max(0, seg.share * barW);
        const rx = cursor;
        cursor += w;
        if (w < 0.5) return "";
        return `<rect x="${rx.toFixed(2)}" y="0" width="${w.toFixed(2)}" height="8" class="${segClass(seg.colorRole)}" />`;
      }).join("");
      barXml = `
          <defs><clipPath id="${clipId}"><rect x="0" y="0" width="${barW}" height="8" rx="4" /></clipPath></defs>
          <rect x="0" y="0" width="${barW}" height="8" rx="4" class="bar-track" />
          <g clip-path="url(#${clipId})">${rects}</g>
        `;
    }
    return `
      <g transform="translate(0, ${y})">
        <text x="${col1X}" y="22" class="font-sans text-main" font-size="12" font-weight="600">${escapeXml(row.axis)}</text>
        <text x="${col1X}" y="38" class="font-sans text-subtle" font-size="9.5">${escapeXml(truncate(row.metricLabel, 38))}</text>

        <g transform="translate(${col2X}, 12)">
          ${barXml}
          <text x="0" y="25" class="font-mono text-muted" font-size="10.5">${escapeXml(truncate(row.rawValue, 40))}</text>
        </g>

        <text x="${col3X}" y="22" class="font-sans text-accent" font-size="11.5" font-weight="600">${escapeXml(truncate(row.contributorType, 44))}</text>
        <text x="${col3X}" y="38" class="font-sans text-muted" font-size="9.5">${escapeXml(truncate(row.interpretation, 78))}</text>
        ${divider}
      </g>`;
  }).join("");
  const topLangs = data.languages.commitWeighted.slice(0, 6);
  const langSumShare = topLangs.reduce((s, l) => s + l.share, 0) || 1;
  const langBarW = CARD_WIDTH2 - PAD_X2 * 2 - 24;
  let langCursor = 0;
  const langBarRects = topLangs.map((l) => {
    const w = l.share / langSumShare * langBarW;
    const x = langCursor;
    langCursor += w;
    const fill = adjustColorForMode(l.color, mode);
    return `<rect x="${x.toFixed(2)}" y="0" width="${Math.max(1, w).toFixed(2)}" height="10" fill="${escapeXml(fill)}" />`;
  }).join("");
  const langLegendGap = Math.floor(langBarW / 3);
  const langLegendXml = topLangs.map((l, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const x = col * langLegendGap;
    const y = row * 20;
    const fill = adjustColorForMode(l.color, mode);
    return `
      <g transform="translate(${x}, ${y})">
        <circle cx="5" cy="5" r="4.5" fill="${escapeXml(fill)}" />
        <text x="15" y="9" class="font-sans text-main" font-size="11" font-weight="600">${escapeXml(truncate(l.name, 14))}</text>
        <text x="108" y="9" class="font-mono text-muted" font-size="10.5">${fmtPct(l.share, 1)}</text>
        <text x="154" y="9" class="font-sans text-subtle" font-size="9.5">${escapeXml(l.layer)}</text>
      </g>`;
  }).join("");
  const scopeNote = `Personal + ${data.kpis.activeOrgs} orgs \xB7 ${data.scope.windowStart} to ${data.scope.windowEnd}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_WIDTH2}" height="${totalHeight}" viewBox="0 0 ${CARD_WIDTH2} ${totalHeight}" preserveAspectRatio="xMidYMid meet" role="img" aria-labelledby="snap-ov-title snap-ov-desc">
  <title id="snap-ov-title">${escapeXml(titleText)}</title>
  <desc id="snap-ov-desc">${escapeXml(descText)}</desc>
  <style>${buildThemeStyleBlock(mode)}</style>

  <rect x="0.5" y="0.5" width="${CARD_WIDTH2 - 1}" height="${totalHeight - 1}" rx="12" class="bg-surface stroke-border" stroke-width="1" />

  <!-- Header -->
  <text x="${PAD_X2}" y="36" class="font-sans text-main" font-size="19" font-weight="700">${escapeXml(data.user.name)}</text>
  <text x="${PAD_X2 + data.user.name.length * 10.6 + 8}" y="36" class="font-mono text-muted" font-size="12.5">@${escapeXml(data.user.login)}</text>

  <g transform="translate(${pillX}, 17)">
    <rect x="0" y="0" width="${pillW}" height="26" rx="13" class="bg-accent-soft" />
    <text x="${pillW / 2}" y="17" text-anchor="middle" class="font-sans text-accent" font-size="11" font-weight="700">${escapeXml(truncate(pillText, 44))}</text>
  </g>

  <text x="${PAD_X2}" y="60" class="font-sans text-muted" font-size="12">${escapeXml(truncate(data.archetype.summary, 118))}</text>
  <text x="${PAD_X2}" y="79" class="font-mono text-subtle" font-size="10">${escapeXml(scopeNote)}</text>

  <!-- KPI Strip -->
  ${kpiXml}

  <!-- Effectiveness Signals Table -->
  <text x="${PAD_X2}" y="${rowsStartY - 12}" class="font-sans text-main" font-size="12" font-weight="700">Effectiveness Signals &amp; Interpretation</text>

  <rect x="${PAD_X2}" y="${rowsStartY}" width="${tableW}" height="${tableHeaderH + data.signals.length * rowHeight}" rx="8" class="bg-surface stroke-subtle" stroke-width="1" />
  <rect x="${PAD_X2}" y="${rowsStartY}" width="${tableW}" height="${tableHeaderH}" rx="8" class="bg-surface-alt" />
  <rect x="${PAD_X2}" y="${rowsStartY + 14}" width="${tableW}" height="12" class="bg-surface-alt" />
  <line x1="${PAD_X2}" y1="${rowsStartY + tableHeaderH}" x2="${CARD_WIDTH2 - PAD_X2}" y2="${rowsStartY + tableHeaderH}" class="stroke-subtle" stroke-width="1" />

  <text x="${col1X}" y="${rowsStartY + 17}" class="font-sans text-subtle" font-size="10" font-weight="700">AXIS</text>
  <text x="${col2X}" y="${rowsStartY + 17}" class="font-sans text-subtle" font-size="10" font-weight="700">PROPORTIONS &amp; RECEIPTS</text>
  <text x="${col3X}" y="${rowsStartY + 17}" class="font-sans text-subtle" font-size="10" font-weight="700">INTERPRETED MEANING</text>

  ${signalRowsXml}

  <!-- Commit-Weighted Languages -->
  <g transform="translate(${PAD_X2}, ${langsTopY})">
    <rect x="0" y="0" width="${tableW}" height="${langsHeight}" rx="8" class="bg-surface-alt stroke-subtle" stroke-width="1" />
    <text x="12" y="21" class="font-sans text-main" font-size="11.5" font-weight="700">Commit-Weighted Languages</text>
    <text x="${tableW - 12}" y="21" text-anchor="end" class="font-sans text-subtle" font-size="9.5">Personal + orgs \xB7 commit-capped (25 KB/commit) \xB7 forks &amp; archives excluded</text>

    <defs><clipPath id="lang-bar-clip"><rect x="0" y="0" width="${langBarW}" height="10" rx="5" /></clipPath></defs>
    <g transform="translate(12, 31)">
      <rect x="0" y="0" width="${langBarW}" height="10" rx="5" class="bar-track" />
      <g clip-path="url(#lang-bar-clip)">${langBarRects}</g>
    </g>

    <g transform="translate(12, 52)">
      ${langLegendXml}
    </g>
  </g>

  <!-- Footer -->
  <text x="${PAD_X2}" y="${totalHeight - 13}" class="font-sans text-subtle" font-size="9.5">Deterministic rule-based telemetry \xB7 Receipts: profile/snapshot.json \xB7 No LLM scoring</text>
  <text x="${CARD_WIDTH2 - PAD_X2}" y="${totalHeight - 13}" text-anchor="end" class="font-mono text-subtle" font-size="9.5">profile-snapshot v${escapeXml(data.generatorVersion)}</text>
</svg>
`;
}

// src/web/generate-explorer.ts
function escapeHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function generateExplorerHtml(initialSnapshot) {
  const safeJson = JSON.stringify(initialSnapshot).replace(/</g, "\\u003c");
  const lightOrgs = JSON.stringify(LIGHT_PALETTE.orgColors);
  const darkOrgs = JSON.stringify(DARK_PALETTE.orgColors);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(initialSnapshot.user.name)} (@${escapeHtml(initialSnapshot.user.login)}) \u2014 Profile Snapshot Explorer</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg: #f6f8fa;
      --surface: #ffffff;
      --surface-alt: #f3f6f9;
      --border: #d0d7de;
      --border-subtle: #e5e9ee;
      --text: #1f2328;
      --muted: #59636e;
      --subtle: #6e7781;
      --accent: #b4415e;
      --accent-soft: #fbeaf0;
      --accent-text: #8e2844;
      --blue: #0969da;
      --teal: #1a7f64;
      --amber: #b56900;
      --violet: #7548c2;
      --track: #eaeef2;
      --empty: #eff2f5;
    }
    html[data-theme="dark"] {
      --bg: #0d1117;
      --surface: #12171f;
      --surface-alt: #19202b;
      --border: #2c3543;
      --border-subtle: #212834;
      --text: #e6edf3;
      --muted: #9aa6b2;
      --subtle: #7d8896;
      --accent: #e26d8a;
      --accent-soft: #2b1720;
      --accent-text: #f6a5b8;
      --blue: #58a6ff;
      --teal: #3fb9a0;
      --amber: #e3b341;
      --violet: #b392f0;
      --track: #212834;
      --empty: #1b222c;
    }
    @media (prefers-color-scheme: dark) {
      html:not([data-theme="light"]) {
        --bg: #0d1117;
        --surface: #12171f;
        --surface-alt: #19202b;
        --border: #2c3543;
        --border-subtle: #212834;
        --text: #e6edf3;
        --muted: #9aa6b2;
        --subtle: #7d8896;
        --accent: #e26d8a;
        --accent-soft: #2b1720;
        --accent-text: #f6a5b8;
        --blue: #58a6ff;
        --teal: #3fb9a0;
        --amber: #e3b341;
        --violet: #b392f0;
        --track: #212834;
        --empty: #1b222c;
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px 18px 64px;
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif;
      line-height: 1.45;
    }
    .wrap { max-width: 1080px; margin: 0 auto; display: flex; flex-direction: column; gap: 18px; }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 20px;
    }
    .header-top { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 12px; }
    .title-line { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
    h1 { margin: 0; font-size: 24px; letter-spacing: -0.02em; }
    .handle { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color: var(--muted); font-size: 14px; }
    .pill {
      display: inline-flex; align-items: center; gap: 6px;
      padding: 5px 12px; border-radius: 999px;
      background: var(--accent-soft); color: var(--accent-text);
      font-weight: 700; font-size: 12px;
    }
    .summary { margin: 8px 0 0; color: var(--muted); font-size: 14px; }
    .controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    button {
      font: inherit; font-size: 12px; font-weight: 600;
      color: var(--text); background: var(--surface-alt);
      border: 1px solid var(--border); border-radius: 8px;
      padding: 6px 11px; cursor: pointer;
    }
    button:hover { border-color: var(--blue); }
    button.active { background: var(--accent-soft); color: var(--accent-text); border-color: var(--accent); }
    button:disabled { opacity: 0.45; cursor: default; }
    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-top: 16px; }
    .kpi { background: var(--surface-alt); border: 1px solid var(--border-subtle); border-radius: 8px; padding: 12px; }
    .kpi strong { display: block; font-size: 22px; font-variant-numeric: tabular-nums; }
    .kpi span { font-size: 11px; color: var(--muted); }
    h2 { margin: 0 0 12px; font-size: 15px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; }
    .subnote { font-size: 11.5px; color: var(--subtle); font-weight: 400; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th {
      text-align: left; font-size: 10.5px; letter-spacing: 0.04em; text-transform: uppercase;
      color: var(--subtle); background: var(--surface-alt); padding: 9px 12px; border-bottom: 1px solid var(--border-subtle);
    }
    td { padding: 11px 12px; border-bottom: 1px solid var(--border-subtle); vertical-align: top; }
    tr:last-child td { border-bottom: none; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; font-variant-numeric: tabular-nums; }
    .bar-track { height: 9px; border-radius: 999px; background: var(--track); overflow: hidden; display: flex; margin-bottom: 5px; }
    .seg-accent { background: var(--accent); }
    .seg-blue { background: var(--blue); }
    .seg-teal { background: var(--teal); }
    .seg-amber { background: var(--amber); }
    .seg-violet { background: var(--violet); }
    .seg-muted { background: var(--subtle); }
    .interp-title { color: var(--accent-text); font-weight: 700; display: block; font-size: 12.5px; }
    .interp-note { color: var(--muted); font-size: 11.5px; }
    .lang-bar { height: 12px; border-radius: 999px; background: var(--track); overflow: hidden; display: flex; margin-bottom: 12px; }
    .lang-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 8px 14px; font-size: 12.5px; }
    .lang-item { display: flex; align-items: center; gap: 8px; }
    .dot { width: 10px; height: 10px; border-radius: 999px; flex: 0 0 auto; }
    .hscroll { overflow-x: auto; padding-bottom: 8px; }
    .swimlane-axis-row { display: grid; grid-template-columns: 210px 1fr; align-items: center; gap: 10px; margin-bottom: 4px; min-width: 680px; }
    .month-axis { position: relative; height: 16px; }
    .month-tick { position: absolute; top: 0; font-size: 10px; color: var(--subtle); white-space: nowrap; }
    .swimlane-row { display: grid; grid-template-columns: 210px 1fr; align-items: center; gap: 10px; margin-bottom: 6px; min-width: 680px; }
    .lane-label { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 12px; }
    .lane-label-left { display: flex; align-items: center; gap: 7px; overflow: hidden; }
    .lane-name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 600; }
    .lane-grid { display: grid; grid-template-columns: repeat(var(--days, 365), minmax(1px, 1fr)); gap: 0; height: 18px; background: var(--empty); border-radius: 3px; padding: 1px; }
    .day-cell { height: 100%; border-radius: 0.5px; }
    .cal-wrap { display: grid; grid-template-columns: 28px auto; column-gap: 6px; row-gap: 4px; width: max-content; }
    .cal-months { display: grid; grid-template-columns: repeat(var(--weeks, 53), auto); gap: 3px; height: 14px; font-size: 10px; color: var(--subtle); }
    .cal-month-cell { overflow: visible; white-space: nowrap; }
    .cal-weekdays { display: grid; grid-template-rows: repeat(7, 14px); gap: 3px; font-size: 9.5px; color: var(--subtle); align-items: center; }
    .cal-grid { display: grid; grid-template-columns: repeat(var(--weeks, 53), auto); gap: 3px; width: max-content; }
    .cal-week { display: grid; grid-template-rows: repeat(7, 14px); gap: 3px; }
    .cal-day {
      display: flex; align-items: stretch; gap: 1px; padding: 1px;
      background: var(--empty); border-radius: 2px; height: 14px;
    }
    .cal-col { width: 2px; height: 100%; border-radius: 0.5px; }
    .tooltip {
      position: fixed; z-index: 9999; pointer-events: none; display: none;
      background: var(--surface); color: var(--text); border: 1px solid var(--border);
      border-radius: 8px; padding: 8px 10px; font-size: 11.5px; max-width: 280px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
    }
    .status-line { font-size: 12px; color: var(--muted); }
    @media (max-width: 680px) {
      .table-wrap { overflow-x: auto; }
      td, th { padding: 8px; }
    }
  </style>
</head>
<body>
  <div class="wrap">
    <section class="card">
      <div class="header-top">
        <div>
          <div class="title-line">
            <h1 id="user-name"></h1>
            <span class="handle" id="user-handle"></span>
          </div>
          <p class="summary" id="arch-summary"></p>
        </div>
        <div class="controls">
          <span class="pill" id="arch-pill"></span>
          <button type="button" id="theme-toggle" aria-label="Toggle theme">Theme</button>
        </div>
      </div>
      <div class="kpi-grid" id="kpi-grid"></div>
    </section>

    <section class="card">
      <h2>
        <span>Effectiveness Signals &amp; Interpretation</span>
        <span class="subnote">Rule-based, transparent ratios \xB7 No LLM grading</span>
      </h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th style="width:20%">Axis</th>
              <th style="width:36%">Proportions &amp; Receipts</th>
              <th style="width:44%">Interpreted Meaning</th>
            </tr>
          </thead>
          <tbody id="signals-body"></tbody>
        </table>
      </div>
    </section>

    <section class="card">
      <h2>
        <span>Multi-Year Activity Heatmap</span>
        <span class="controls">
          <button type="button" id="view-swimlanes" class="active">Org Swimlanes</button>
          <button type="button" id="view-calendar">Stratified Day Calendar</button>
          <button type="button" id="prev-year">&larr; Prev Year</button>
          <span id="year-buttons" class="controls"></span>
        </span>
      </h2>
      <div class="status-line" id="heatmap-status"></div>
      <div class="hscroll" id="heatmap-container" style="margin-top:10px"></div>
    </section>

    <section class="card">
      <h2>
        <span>Languages</span>
        <span class="controls">
          <button type="button" id="lang-weighted" class="active">Commit-Weighted (365d)</button>
          <button type="button" id="lang-footprint">Owned Ecosystem Footprint</button>
        </span>
      </h2>
      <div class="lang-bar" id="lang-bar"></div>
      <div class="lang-grid" id="lang-grid"></div>
    </section>

    <section class="card">
      <h2>
        <span>Organization Activity AUC (All Owners)</span>
        <span class="subnote" id="auc-note"></span>
      </h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Owner / Org</th>
              <th>Status</th>
              <th>Raw Commits</th>
              <th>Decayed AUC</th>
              <th>Share</th>
              <th>Peak 30d</th>
              <th>Active Days</th>
              <th>Last Active</th>
            </tr>
          </thead>
          <tbody id="org-table-body"></tbody>
        </table>
      </div>
    </section>
  </div>

  <div class="tooltip" id="tooltip"></div>

  <script id="snapshot-data" type="application/json">${safeJson}</script>
  <script>
  (function () {
    const baseData = JSON.parse(document.getElementById('snapshot-data').textContent);
    const lightColors = ${lightOrgs};
    const darkColors = ${darkOrgs};
    const yearCache = new Map();

    let currentView = 'swimlanes';
    let currentLangMode = 'weighted';
    let currentYearKey = 'rolling'; // 'rolling' or numeric year string
    let activeYearData = {
      label: 'Last 365 days',
      dates: baseData.dates,
      totalContributions: baseData.kpis.totalContributions,
      orgLanes: baseData.orgHeatmapLanes,
      allOrgs: baseData.allOrgs,
      dailyRepoDetails: {}
    };

    const tooltip = document.getElementById('tooltip');

    function isDark() {
      const attr = document.documentElement.getAttribute('data-theme');
      if (attr === 'dark') return true;
      if (attr === 'light') return false;
      return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    }

    function orgColor(idx, isOther) {
      if (isOther) return isDark() ? '#8b949e' : '#6e7781';
      const list = isDark() ? darkColors : lightColors;
      return list[idx % list.length];
    }

    function contrastLangColor(hex) {
      const m = /^#([0-9a-f]{6})$/i.exec((hex || '').trim());
      if (!m || !isDark()) return hex;
      const v = m[1];
      const r = parseInt(v.slice(0, 2), 16);
      const g = parseInt(v.slice(2, 4), 16);
      const b = parseInt(v.slice(4, 6), 16);
      const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      if (lum >= 0.14) return hex;
      const t = 0.52;
      const nr = Math.round(r + (138 - r) * t);
      const ng = Math.round(g + (180 - g) * t);
      const nb = Math.round(b + (248 - b) * t);
      return '#' + nr.toString(16).padStart(2, '0') + ng.toString(16).padStart(2, '0') + nb.toString(16).padStart(2, '0');
    }

    function fmtNum(n) {
      if (n >= 1000000) return (n / 1000000).toFixed(1) + 'M';
      if (n >= 10000) return (n / 1000).toFixed(1) + 'k';
      return Number(n || 0).toLocaleString('en-US');
    }

    function fmtPct(v, d) { return ((v || 0) * 100).toFixed(d || 0) + '%'; }

    function showTip(ev, html) {
      tooltip.innerHTML = html;
      tooltip.style.display = 'block';
      const pad = 12;
      const x = Math.min(window.innerWidth - 290, ev.clientX + pad);
      const y = Math.min(window.innerHeight - 120, ev.clientY + pad);
      tooltip.style.left = Math.max(8, x) + 'px';
      tooltip.style.top = Math.max(8, y) + 'px';
    }
    function hideTip() { tooltip.style.display = 'none'; }

    function renderHeader() {
      document.getElementById('user-name').textContent = baseData.user.name;
      document.getElementById('user-handle').textContent = '@' + baseData.user.login;
      document.getElementById('arch-pill').textContent = baseData.archetype.title + ' \xB7 ' + baseData.archetype.subtitle;
      document.getElementById('arch-summary').textContent = baseData.archetype.summary;

      const kpis = [
        ['Contributions (365d)', fmtNum(baseData.kpis.totalContributions)],
        ['Releases Shipped', fmtNum(baseData.kpis.totalReleases)],
        ['Active Orgs', fmtNum(baseData.kpis.activeOrgs)],
        ['Stars (Personal + Orgs)', fmtNum(baseData.kpis.totalStars)],
        ['Graduated Repos', fmtNum(baseData.kpis.graduatedRepos)],
        ['Active Weeks', baseData.kpis.activeWeeks + '/' + baseData.kpis.totalWeeks]
      ];
      document.getElementById('kpi-grid').innerHTML = kpis
        .map(([label, val]) => '<div class="kpi"><strong>' + val + '</strong><span>' + label + '</span></div>')
        .join('');
    }

    function renderSignals() {
      const tbody = document.getElementById('signals-body');
      tbody.innerHTML = baseData.signals.map(row => {
        const bar = (row.barSegments && row.barSegments.length)
          ? '<div class="bar-track">' + row.barSegments.map(s =>
              '<div class="seg-' + s.colorRole + '" style="width:' + Math.max(0, s.share * 100).toFixed(2) + '%" title="' + s.label + ': ' + fmtNum(s.value) + ' (' + fmtPct(s.share, 1) + ')"></div>'
            ).join('') + '</div>'
          : '';
        return '<tr>' +
          '<td><strong>' + row.axis + '</strong><div class="subnote">' + row.metricLabel + '</div></td>' +
          '<td>' + bar + '<div class="mono">' + row.rawValue + '</div></td>' +
          '<td><span class="interp-title">' + row.contributorType + '</span><span class="interp-note">' + row.interpretation + '</span></td>' +
          '</tr>';
      }).join('');
    }

    function renderLanguages() {
      const list = currentLangMode === 'weighted' ? baseData.languages.commitWeighted : baseData.languages.ownedFootprint;
      const top = list.slice(0, 12);
      const totalShare = top.reduce((s, l) => s + l.share, 0) || 1;
      document.getElementById('lang-bar').innerHTML = top
        .map(l => '<div style="background:' + contrastLangColor(l.color) + ';width:' + ((l.share / totalShare) * 100).toFixed(2) + '%" title="' + l.name + ': ' + fmtPct(l.share, 1) + '"></div>')
        .join('');
      document.getElementById('lang-grid').innerHTML = top
        .map(l => '<div class="lang-item"><span class="dot" style="background:' + contrastLangColor(l.color) + '"></span><strong>' + l.name + '</strong><span class="mono" style="margin-left:auto">' + fmtPct(l.share, 1) + '</span><span class="subnote">' + l.layer + '</span></div>')
        .join('');
    }

    function renderOrgTable() {
      document.getElementById('auc-note').textContent = 'Half-life H=' + baseData.scope.halfLifeDays + 'd \xB7 ' + (activeYearData.allOrgs || []).length + ' owners/orgs';
      document.getElementById('org-table-body').innerHTML = (activeYearData.allOrgs || []).map(o =>
        '<tr>' +
          '<td><strong>' + o.org + '</strong></td>' +
          '<td>' + (o.significant ? '<span class="pill">Shown</span>' : '<span class="subnote">Culled (Other)</span>') + '</td>' +
          '<td class="mono">' + fmtNum(o.rawCommits) + '</td>' +
          '<td class="mono">' + o.decayedAuc.toFixed(1) + '</td>' +
          '<td class="mono">' + fmtPct(o.share, 1) + '</td>' +
          '<td class="mono">' + fmtNum(o.peak30dCommits) + '</td>' +
          '<td class="mono">' + o.activeDays + '</td>' +
          '<td class="mono">' + o.daysSinceLastCommit + 'd ago</td>' +
        '</tr>'
      ).join('');
    }

    function renderYearButtons() {
      const container = document.getElementById('year-buttons');
      const years = baseData.yearsExported || [];
      const btns = ['<button type="button" data-year="rolling" class="' + (currentYearKey === 'rolling' ? 'active' : '') + '">365d</button>'];
      for (const y of years) {
        btns.push('<button type="button" data-year="' + y + '" class="' + (String(currentYearKey) === String(y) ? 'active' : '') + '">' + y + '</button>');
      }
      container.innerHTML = btns.join('');
      container.querySelectorAll('button').forEach(b => {
        b.addEventListener('click', () => loadYear(b.getAttribute('data-year')));
      });

      const prevBtn = document.getElementById('prev-year');
      const curIdx = currentYearKey === 'rolling' ? -1 : years.indexOf(Number(currentYearKey));
      prevBtn.disabled = years.length === 0 || (curIdx >= years.length - 1);
    }

    async function loadYear(key) {
      if (key === 'rolling') {
        currentYearKey = 'rolling';
        activeYearData = {
          label: 'Last 365 days',
          dates: baseData.dates,
          totalContributions: baseData.kpis.totalContributions,
          orgLanes: baseData.orgHeatmapLanes,
          allOrgs: baseData.allOrgs,
          dailyRepoDetails: {}
        };
        renderYearButtons();
        renderHeatmap();
        renderOrgTable();
        return;
      }
      const status = document.getElementById('heatmap-status');
      if (yearCache.has(key)) {
        currentYearKey = key;
        activeYearData = yearCache.get(key);
        renderYearButtons();
        renderHeatmap();
        renderOrgTable();
        return;
      }
      status.textContent = 'Loading ' + key + '...';
      try {
        const res = await fetch('../years/' + key + '.json');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        yearCache.set(key, data);
        currentYearKey = key;
        activeYearData = data;
        renderYearButtons();
        renderHeatmap();
        renderOrgTable();
      } catch (err) {
        status.textContent = 'Could not load ../years/' + key + '.json (open via HTTP server or GitHub Pages).';
      }
    }

    function renderHeatmap() {
      const container = document.getElementById('heatmap-container');
      const status = document.getElementById('heatmap-status');
      const lanes = activeYearData.orgLanes || [];
      const dates = activeYearData.dates || [];
      status.textContent = activeYearData.label + ' \xB7 ' + fmtNum(activeYearData.totalContributions) + ' total contributions \xB7 ' + lanes.length + ' org lanes';

      const MONTH_NAMES = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      if (currentView === 'swimlanes') {
        const ticks = [];
        let lastM = -1;
        for (let i = 0; i < dates.length; i++) {
          const d = dates[i] || '';
          const m = Number(d.slice(5, 7)) - 1;
          const day = Number(d.slice(8, 10));
          if (m !== lastM && day <= 10 && dates.length > 0) {
            ticks.push('<span class="month-tick" style="left:' + ((i / dates.length) * 100).toFixed(2) + '%">' + MONTH_NAMES[m] + '</span>');
            lastM = m;
          }
        }
        const axisRow = '<div class="swimlane-axis-row"><div></div><div class="month-axis">' + ticks.join('') + '</div></div>';
        container.innerHTML = axisRow + lanes.map((lane, lIdx) => {
          const color = orgColor(lane.colorIndex, lane.isOther);
          const positives = lane.dailyCounts.filter(v => v > 0).sort((a, b) => a - b);
          const p95 = positives.length ? positives[Math.min(positives.length - 1, Math.floor(positives.length * 0.92))] : 1;
          const cells = lane.dailyCounts.map((c, dIdx) => {
            if (c <= 0) return '<div class="day-cell"></div>';
            const r = c / Math.max(1, p95);
            const op = r <= 0.25 ? 0.35 : r <= 0.55 ? 0.62 : r <= 0.85 ? 0.84 : 1;
            return '<div class="day-cell" data-lane="' + lIdx + '" data-day="' + dIdx + '" style="background:' + color + ';opacity:' + op + '"></div>';
          }).join('');
          return '<div class="swimlane-row">' +
            '<div class="lane-label"><div class="lane-label-left"><span class="dot" style="background:' + color + '"></span><span class="lane-name" title="' + lane.org + '">' + lane.org + '</span></div><span class="mono subnote">' + fmtPct(lane.share, 0) + '</span></div>' +
            '<div class="lane-grid" style="--days:' + Math.max(1, dates.length) + '">' + cells + '</div>' +
            '</div>';
        }).join('');
      } else {
        // Stratified Day Calendar: each day holds 2px vertical colored columns for each org
        const orgCount = Math.max(1, lanes.length);
        const dayWidth = orgCount * 3 + 2;
        const weeks = [];
        const monthCells = [];
        let lastCalMonth = -1;
        for (let i = 0; i < dates.length; i += 7) {
          let weekMonthLabel = '';
          const days = [];
          for (let j = i; j < Math.min(dates.length, i + 7); j++) {
            const dStr = dates[j] || '';
            const m = Number(dStr.slice(5, 7)) - 1;
            const dom = Number(dStr.slice(8, 10));
            if (m !== lastCalMonth && dom <= 7 && !weekMonthLabel) {
              weekMonthLabel = MONTH_NAMES[m] || '';
              lastCalMonth = m;
            }
            const cols = lanes.map((lane, lIdx) => {
              const c = lane.dailyCounts[j] || 0;
              if (c <= 0) return '<div class="cal-col" style="opacity:0.08;background:var(--subtle)"></div>';
              const color = orgColor(lane.colorIndex, lane.isOther);
              const op = Math.min(1, 0.35 + Math.log2(c + 1) * 0.2);
              return '<div class="cal-col" data-lane="' + lIdx + '" data-day="' + j + '" style="background:' + color + ';opacity:' + op.toFixed(2) + '"></div>';
            }).join('');
            days.push('<div class="cal-day" style="width:' + dayWidth + 'px">' + cols + '</div>');
          }
          monthCells.push('<div class="cal-month-cell" style="width:' + dayWidth + 'px">' + weekMonthLabel + '</div>');
          weeks.push('<div class="cal-week">' + days.join('') + '</div>');
        }
        const weekdayLabels = ['','Mon','','Wed','','Fri',''].map(l => '<span>' + l + '</span>').join('');
        container.innerHTML =
          '<div class="cal-wrap">' +
            '<div></div>' +
            '<div class="cal-months" style="--weeks:' + weeks.length + '">' + monthCells.join('') + '</div>' +
            '<div class="cal-weekdays">' + weekdayLabels + '</div>' +
            '<div class="cal-grid" style="--weeks:' + weeks.length + '">' + weeks.join('') + '</div>' +
          '</div>';
      }

      container.querySelectorAll('[data-lane]').forEach(el => {
        el.addEventListener('mousemove', ev => {
          const lIdx = Number(el.getAttribute('data-lane'));
          const dIdx = Number(el.getAttribute('data-day'));
          const lane = lanes[lIdx];
          const date = dates[dIdx] || '';
          const count = lane ? (lane.dailyCounts[dIdx] || 0) : 0;
          const details = (activeYearData.dailyRepoDetails && activeYearData.dailyRepoDetails[date]) || [];
          const matched = details.filter(d => d.org === lane.org).slice(0, 4);
          const repoHtml = matched.length
            ? '<div style="margin-top:4px;color:var(--muted)">' + matched.map(m => m.repo.split('/')[1] + ': ' + m.count).join('<br/>') + '</div>'
            : '';
          showTip(ev, '<strong>' + date + '</strong><br/>' + lane.org + ': ' + count + ' commits' + repoHtml);
        });
        el.addEventListener('mouseleave', hideTip);
      });
    }

    document.getElementById('theme-toggle').addEventListener('click', () => {
      document.documentElement.setAttribute('data-theme', isDark() ? 'light' : 'dark');
      renderHeatmap();
      renderLanguages();
    });
    document.getElementById('view-swimlanes').addEventListener('click', () => {
      currentView = 'swimlanes';
      document.getElementById('view-swimlanes').classList.add('active');
      document.getElementById('view-calendar').classList.remove('active');
      renderHeatmap();
    });
    document.getElementById('view-calendar').addEventListener('click', () => {
      currentView = 'calendar';
      document.getElementById('view-calendar').classList.add('active');
      document.getElementById('view-swimlanes').classList.remove('active');
      renderHeatmap();
    });
    document.getElementById('prev-year').addEventListener('click', () => {
      const years = baseData.yearsExported || [];
      if (!years.length) return;
      if (currentYearKey === 'rolling') {
        loadYear(String(years[0]));
      } else {
        const idx = years.indexOf(Number(currentYearKey));
        if (idx >= 0 && idx < years.length - 1) loadYear(String(years[idx + 1]));
      }
    });
    document.getElementById('lang-weighted').addEventListener('click', () => {
      currentLangMode = 'weighted';
      document.getElementById('lang-weighted').classList.add('active');
      document.getElementById('lang-footprint').classList.remove('active');
      renderLanguages();
    });
    document.getElementById('lang-footprint').addEventListener('click', () => {
      currentLangMode = 'footprint';
      document.getElementById('lang-footprint').classList.add('active');
      document.getElementById('lang-weighted').classList.remove('active');
      renderLanguages();
    });

    renderHeader();
    renderSignals();
    renderYearButtons();
    renderHeatmap();
    renderLanguages();
    renderOrgTable();
  })();
  </script>
</body>
</html>
`;
}

// src/run.ts
async function runSnapshot(config, onProgress) {
  const outDir = resolve(config.outDir);
  await mkdir(outDir, { recursive: true });
  const raw = await collectGitHubData(config, onProgress);
  const { snapshot, yearExports } = analyzeSnapshot(raw, config);
  const snapshotJsonPath = join(outDir, "snapshot.json");
  const overviewSvgPath = join(outDir, "snapshot-overview.svg");
  const overviewLightPath = join(outDir, "snapshot-overview.light.svg");
  const overviewDarkPath = join(outDir, "snapshot-overview.dark.svg");
  const heatmapSvgPath = join(outDir, "snapshot-heatmap.svg");
  const heatmapLightPath = join(outDir, "snapshot-heatmap.light.svg");
  const heatmapDarkPath = join(outDir, "snapshot-heatmap.dark.svg");
  await Promise.all([
    writeFile(snapshotJsonPath, `${JSON.stringify(snapshot, null, 2)}
`, "utf8"),
    writeFile(overviewSvgPath, renderOverviewSvg(snapshot, "adaptive"), "utf8"),
    writeFile(overviewLightPath, renderOverviewSvg(snapshot, "light"), "utf8"),
    writeFile(overviewDarkPath, renderOverviewSvg(snapshot, "dark"), "utf8"),
    writeFile(heatmapSvgPath, renderHeatmapSvg(snapshot, "adaptive"), "utf8"),
    writeFile(heatmapLightPath, renderHeatmapSvg(snapshot, "light"), "utf8"),
    writeFile(heatmapDarkPath, renderHeatmapSvg(snapshot, "dark"), "utf8")
  ]);
  const yearFiles = [];
  if (yearExports.length > 0) {
    const yearsDir = join(outDir, "years");
    await mkdir(yearsDir, { recursive: true });
    for (const y of yearExports) {
      const p = join(yearsDir, `${y.year}.json`);
      await writeFile(p, `${JSON.stringify(y, null, 2)}
`, "utf8");
      yearFiles.push(p);
    }
  }
  let explorerHtml;
  if (config.generateWeb) {
    const explorerDir = join(outDir, "explorer");
    await mkdir(explorerDir, { recursive: true });
    explorerHtml = join(explorerDir, "index.html");
    await writeFile(explorerHtml, generateExplorerHtml(snapshot), "utf8");
  }
  onProgress?.(`Wrote snapshot assets to ${outDir}`);
  return {
    snapshot,
    files: {
      snapshotJson: snapshotJsonPath,
      overviewSvg: overviewSvgPath,
      overviewLightSvg: overviewLightPath,
      overviewDarkSvg: overviewDarkPath,
      heatmapSvg: heatmapSvgPath,
      heatmapLightSvg: heatmapLightPath,
      heatmapDarkSvg: heatmapDarkPath,
      yearFiles,
      explorerHtml
    }
  };
}

// src/cli.ts
var DEFAULT_EXCLUDE_LANGUAGES = ["HTML", "Markdown", "TeX", "Rich Text Format"];
function resolveHelpFile() {
  const candidates = [
    resolve2(import.meta.dirname, "..", "help.kdl"),
    resolve2(process.cwd(), "help.kdl")
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return candidates[0] ?? "help.kdl";
}
function showHelp(topicArgs) {
  const helpFile = resolveHelpFile();
  if (!existsSync(helpFile)) {
    process.stderr.write(`profile-snapshot: help.kdl not found at ${helpFile}
`);
    return 1;
  }
  const normalizedArgs = topicArgs.length === 0 || topicArgs.length === 1 && topicArgs[0] === "?" ? ["--help"] : topicArgs;
  const proc = spawnSync("prohelp", [helpFile, ...normalizedArgs], {
    stdio: "inherit",
    windowsHide: true
  });
  if (proc.error || proc.status === null) {
    process.stdout.write(readFileSync(helpFile, "utf8"));
    return 0;
  }
  return proc.status ?? 0;
}
function splitList(raw) {
  if (!raw) return [];
  return raw.split(",").map((s) => s.trim()).filter(Boolean);
}
function parseYears(raw) {
  return splitList(raw).map((s) => Number(s)).filter((n) => Number.isInteger(n) && n >= 2008 && n <= 2100);
}
async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    process.exitCode = showHelp(["?"]);
    return;
  }
  const first = args[0];
  if (first === "?" || first === "help" || first === "-h" || first === "--help") {
    process.exitCode = showHelp(args.slice(1).length > 0 ? args.slice(1) : ["?"]);
    return;
  }
  if (first === "--version" || first === "-V" || first === "version") {
    process.stdout.write(`${VERSION}
`);
    return;
  }
  let username = "";
  let orgs = [];
  let excludeRepos = [];
  let excludeLanguages = [...DEFAULT_EXCLUDE_LANGUAGES];
  let outDir = "profile";
  let years = [];
  let halfLifeDays = 120;
  let generateWeb = true;
  let tokenEnv = "GITHUB_TOKEN";
  let jsonOut = false;
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    const next = args[i + 1];
    switch (flag) {
      case "--user":
      case "--username":
        username = next ?? "";
        i += 1;
        break;
      case "--orgs":
        orgs = splitList(next);
        i += 1;
        break;
      case "--exclude-repos":
        excludeRepos = splitList(next);
        i += 1;
        break;
      case "--exclude-languages":
        excludeLanguages = splitList(next);
        i += 1;
        break;
      case "--out":
      case "--out-dir":
        outDir = next ?? outDir;
        i += 1;
        break;
      case "--years":
        years = parseYears(next);
        i += 1;
        break;
      case "--half-life":
      case "--half-life-days":
        halfLifeDays = Number(next ?? "120");
        i += 1;
        break;
      case "--web":
        generateWeb = true;
        break;
      case "--no-web":
        generateWeb = false;
        break;
      case "--token-env":
        tokenEnv = next ?? tokenEnv;
        i += 1;
        break;
      case "--json":
        jsonOut = true;
        break;
      default:
        process.stderr.write(`Unknown argument: ${flag}
`);
        process.exitCode = 2;
        return;
    }
  }
  if (!username) {
    process.stderr.write("Missing required flag: --user LOGIN\n");
    process.exitCode = 2;
    return;
  }
  if (!Number.isFinite(halfLifeDays) || halfLifeDays <= 0) {
    process.stderr.write("--half-life must be a positive number\n");
    process.exitCode = 2;
    return;
  }
  const token = process.env[tokenEnv] || process.env["GH_TOKEN"] || "";
  if (!token) {
    process.stderr.write(`Missing GitHub token in env var ${tokenEnv} (or GH_TOKEN).
`);
    process.exitCode = 2;
    return;
  }
  const config = {
    username,
    orgs,
    excludeRepos,
    excludeLanguages,
    outDir,
    years,
    halfLifeDays,
    generateWeb,
    token
  };
  const result = await runSnapshot(config, (msg) => {
    if (!jsonOut) {
      process.stderr.write(`${msg}
`);
    }
  });
  if (jsonOut) {
    process.stdout.write(
      `${JSON.stringify(
        {
          version: VERSION,
          user: result.snapshot.user.login,
          archetype: result.snapshot.archetype,
          topLanguages: result.snapshot.languages.commitWeighted.slice(0, 5).map((l) => ({
            name: l.name,
            share: Number((l.share * 100).toFixed(2))
          })),
          kpis: result.snapshot.kpis,
          files: result.files
        },
        null,
        2
      )}
`
    );
  } else {
    process.stdout.write(
      `Generated snapshot for @${result.snapshot.user.login} (${result.snapshot.archetype.title} \xB7 ${result.snapshot.archetype.subtitle})
Top languages: ${result.snapshot.languages.commitWeighted.slice(0, 4).map((l) => `${l.name} ${(l.share * 100).toFixed(1)}%`).join(", ")}
Overview: ${result.files.overviewSvg}
Heatmap:  ${result.files.heatmapSvg}
`
    );
  }
}
main().catch((err) => {
  process.stderr.write(`profile-snapshot failed: ${err instanceof Error ? err.message : String(err)}
`);
  process.exitCode = 1;
});
