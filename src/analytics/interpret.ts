import type {
  CadenceMetrics,
  ContributionTotals,
  FollowThroughMetrics,
  IntentBreakdown,
  LanguageShare,
  LayerShare,
  OrgSignificance,
  SignalRow,
} from "../types.js";

function pct(share: number): string {
  return `${Math.round(share * 100)}%`;
}

function fmtCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}k`;
  if (n >= 1_000) return n.toLocaleString("en-US");
  return String(n);
}

export interface InterpretInput {
  totals: ContributionTotals;
  intent: IntentBreakdown;
  followThrough: FollowThroughMetrics;
  cadence: CadenceMetrics;
  languages: LanguageShare[];
  layers: LayerShare[];
  activeOrgsCount: number;
  totalStars: number;
  significantOrgs: OrgSignificance[];
}

export interface InterpretResult {
  signals: SignalRow[];
  archetype: {
    title: string;
    subtitle: string;
    summary: string;
  };
}

export function interpretEffectiveness(input: InterpretInput): InterpretResult {
  const { totals, intent, followThrough, cadence, languages, layers, activeOrgsCount, totalStars } = input;

  // 1. Work Shape (Commits / PRs / Reviews / Issues)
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
    workNote = `Reviews make up ${pct(reviewShare)} of activity — mentors and unblocks teammates.`;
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

  // 2. Change Intent (Capabilities / Craft & Docs / Fixes)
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
    intentNote = `${pct(intent.fixes.share)} fixes/maintenance — stabilizes and hardens existing systems.`;
  } else if (intent.capabilities.share + intent.craft.share >= 0.68) {
    intentType = "Builder & Systems Thinker";
    intentNote = `${pct(intent.capabilities.share)} new work + ${pct(intent.craft.share)} craft/docs (n=${intent.sampleSize}).`;
  } else {
    intentNote = `${pct(intent.capabilities.share)} new · ${pct(intent.craft.share)} craft · ${pct(intent.fixes.share)} fixes (n=${intent.sampleSize}).`;
  }

  // 3. Follow-Through (Releases, Graduated Repos, Docs/CI Coverage)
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

  // 4. Stack & Leverage (Layers + Active Orgs + Stars)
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
  const layerSummary = layers
    .slice(0, 3)
    .map((l) => `${l.layer} ${pct(l.share)}`)
    .join(" · ");
  const stackNote = layerSummary
    ? `${layerSummary} across ${activeOrgsCount} orgs (${fmtCompact(totalStars)}★).`
    : `Primary stack: ${topLangName} across ${activeOrgsCount} orgs.`;

  // 5. Cadence & Reach (Active weeks + external vs own ecosystem)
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
  const cadenceNote =
    cadence.externalCommitCount > 0
      ? `${cadence.longestActiveWeekStreak}w peak streak · ${extPct} external upstream commits.`
      : `${cadence.longestActiveWeekStreak}w peak week streak · ${cadence.activeDays} active days.`;

  const signals: SignalRow[] = [
    {
      axis: "Work Shape",
      metricLabel: "Commits · PRs · Reviews · Issues",
      rawValue: `${fmtCompact(totals.totalCommits)} · ${fmtCompact(totals.totalPRs)} · ${fmtCompact(totals.totalReviews)} · ${fmtCompact(totals.totalIssues)}`,
      barSegments: [
        { label: "Commits", value: totals.totalCommits, share: commitShare, colorRole: "accent" },
        { label: "PRs", value: totals.totalPRs, share: prShare, colorRole: "blue" },
        { label: "Reviews", value: totals.totalReviews, share: reviewShare, colorRole: "teal" },
        { label: "Issues", value: totals.totalIssues, share: issueShare, colorRole: "amber" },
      ],
      contributorType: workType,
      interpretation: workNote,
    },
    {
      axis: "Change Intent",
      metricLabel: `Capabilities · Craft · Fixes (n=${intent.sampleSize})`,
      rawValue: `${pct(intent.capabilities.share)} · ${pct(intent.craft.share)} · ${pct(intent.fixes.share)}`,
      barSegments: [
        { label: "New Capabilities", value: intent.capabilities.count, share: intent.capabilities.share, colorRole: "teal" },
        { label: "Craft & Docs", value: intent.craft.count, share: intent.craft.share, colorRole: "violet" },
        { label: "Fixes & Maint.", value: intent.fixes.count, share: intent.fixes.share, colorRole: "amber" },
      ],
      contributorType: intentType,
      interpretation: intentNote,
    },
    {
      axis: "Follow-Through",
      metricLabel: "Releases · Graduated Repos · Docs/CI",
      rawValue: `${fmtCompact(followThrough.totalReleases)} · ${followThrough.graduatedRepos} · ${pct(followThrough.docsOrCiCoverage)}`,
      barSegments: [
        { label: "Graduated", value: followThrough.graduatedRepos, share: followThrough.activeNonForkRepos > 0 ? followThrough.graduatedRepos / followThrough.activeNonForkRepos : 0, colorRole: "teal" },
        { label: "Early/Other", value: Math.max(0, followThrough.activeNonForkRepos - followThrough.graduatedRepos), share: followThrough.activeNonForkRepos > 0 ? Math.max(0, followThrough.activeNonForkRepos - followThrough.graduatedRepos) / followThrough.activeNonForkRepos : 0, colorRole: "muted" },
      ],
      contributorType: followType,
      interpretation: followNote,
    },
    {
      axis: "Stack & Leverage",
      metricLabel: "Layers · Orgs · Stars (Personal+Orgs)",
      rawValue: `${topLangName} · ${activeOrgsCount} orgs · ${fmtCompact(totalStars)}★`,
      barSegments: layers.slice(0, 4).map((l, idx) => ({
        label: l.layer,
        value: l.effectiveBytes,
        share: l.share,
        colorRole: (["accent", "blue", "violet", "teal"] as const)[idx] ?? "muted",
      })),
      contributorType: stackType,
      interpretation: stackNote,
    },
    {
      axis: "Cadence & Reach",
      metricLabel: "Active Weeks · Peak Streak · Upstream",
      rawValue: `${cadence.activeWeeks}/${cadence.totalWeeks}w · ${cadence.longestActiveWeekStreak}w · ${extPct}`,
      barSegments: [
        { label: "Active weeks", value: cadence.activeWeeks, share: weekRatio, colorRole: "blue" },
        { label: "Quiet weeks", value: Math.max(0, cadence.totalWeeks - cadence.activeWeeks), share: Math.max(0, 1 - weekRatio), colorRole: "muted" },
      ],
      contributorType: cadenceType,
      interpretation: cadenceNote,
    },
  ];

  // Synthesize deterministic 2-part Archetype Headline
  const primaryTitle =
    activeOrgsCount >= 5 && (topLayer?.layer === "Systems" || secondLayer?.layer === "Systems")
      ? "Ecosystem Architect"
      : stackType;
  const secondaryTitle =
    intent.capabilities.share >= 0.45
      ? "Greenfield Builder"
      : intent.craft.share >= 0.4
        ? "Systems Refiner"
        : followThrough.totalReleases >= 10
          ? "Production Shipper"
          : workType;

  const topTwoLangs = languages
    .slice(0, 2)
    .map((l) => l.name)
    .join(" and ");
  const summaryParts: string[] = [];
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

  const summary = summaryParts.join(", ").replace(/, (\d+\/\d+ active weeks\.)$/, " · $1");

  return {
    signals,
    archetype: {
      title: primaryTitle,
      subtitle: secondaryTitle,
      summary,
    },
  };
}
