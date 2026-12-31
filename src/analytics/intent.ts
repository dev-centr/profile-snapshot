import type { AuthoredCommitSample, AuthoredPrSample, IntentBreakdown, IntentBucket } from "../types.js";

const BOT_PATTERNS: RegExp[] = [
  /^chore:\s*refresh profile stats cards/i,
  /^chore\(deps\)/i,
  /^build\(deps\)/i,
  /^bump\s+\S+\s+from\s+/i,
  /^dependabot/i,
  /^merge (branch|pull request|remote-tracking branch)\b/i,
  /^auto-?update\b/i,
  /\[bot\]/i,
  /^ci:\s*update snapshots?/i,
];

const CAPABILITY_PREFIX = /^(feat|feature|add|implement|create|introduce|design|rfc|spec|initial|scaffold|launch|support|enable|new|init|ship|wire|build)\b(\([^)]*\))?!?\s*[:\-–]/i;
const CAPABILITY_VERB = /\b(add|adds|added|adding|implement|implements|implemented|create|creates|created|introduce|introduces|design|rfc|spec|scaffold|launch|support|enable|new\s+feature|initial\s+commit)\b/i;

const CRAFT_PREFIX = /^(refactor|arch|perf|optimize|docs|doc|test|tests|style|ui|ux|clean|cleanup|simplify|extract|migrate|build|ci|release|chore\(release\)|format|polish|reorganize|rename|move|split)\b(\([^)]*\))?!?\s*[:\-–]/i;
const CRAFT_VERB = /\b(refactor|refactors|architecture|perf|performance|optimiz|docs|documentation|readme|changelog|test|tests|testing|benchmark|cleanup|simplify|migrate|migration|ci\b|workflow|release\s+v?\d|polish|ux\b|ui\b|a11y|accessibility)\b/i;

const FIX_PREFIX = /^(fix|bug|bugfix|hotfix|patch|revert|chore|deps|dep|bump|lint|typo|workaround|repair|resolve|sec|security)\b(\([^)]*\))?!?\s*[:\-–]/i;
const FIX_VERB = /\b(fix|fixes|fixed|fixing|bug|hotfix|patch|revert|regression|crash|error|broken|typo|lint|workaround|repair|resolve|fallback|guard)\b/i;

export function classifyIntent(title: string, labels: string[] = []): IntentBucket {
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

  // Conventional commit / explicit prefixes take priority over body keywords
  if (FIX_PREFIX.test(trimmed)) {
    // Release bumps belong to craft/delivery rather than bug fixes
    if (/^chore\(\s*release\s*\)/i.test(trimmed)) return "craft";
    return "fixes";
  }
  if (CAPABILITY_PREFIX.test(trimmed)) return "capabilities";
  if (CRAFT_PREFIX.test(trimmed)) return "craft";

  // Verb heuristics fallback
  if (CAPABILITY_VERB.test(trimmed)) return "capabilities";
  if (FIX_VERB.test(trimmed)) return "fixes";
  if (CRAFT_VERB.test(trimmed)) return "craft";

  return "unclassified";
}

export function computeIntentBreakdown(
  commits: AuthoredCommitSample[],
  prs: AuthoredPrSample[]
): IntentBreakdown {
  let botFiltered = 0;
  let unclassified = 0;
  let cap = 0;
  let craft = 0;
  let fixes = 0;

  const examples = {
    capabilities: [] as string[],
    craft: [] as string[],
    fixes: [] as string[],
  };

  const seen = new Set<string>();
  const ingest = (text: string, labels: string[] = []) => {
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

  // Prefer authored PR titles first (usually higher-signal summaries), then commit headlines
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
    examples,
  };
}
