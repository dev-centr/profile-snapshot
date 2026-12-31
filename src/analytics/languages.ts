import type { LanguageLayer, LanguageShare, LayerShare, RepoMetadata } from "../types.js";

const BYTES_PER_COMMIT_CAP = 25_000;

const LAYER_MAP: Record<string, LanguageLayer> = {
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
  Clojure: "JVM / Managed",
};

const DEFAULT_COLORS: Record<string, string> = {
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
  "C#": "#178600",
};

export function classifyLayer(language: string): LanguageLayer {
  return LAYER_MAP[language] ?? "Other";
}

function isExcludedRepo(repo: RepoMetadata, excludeSet: Set<string>): boolean {
  const full = repo.nameWithOwner.toLowerCase();
  const short = repo.name.toLowerCase();
  return excludeSet.has(full) || excludeSet.has(short);
}

export interface LanguageAnalysisOptions {
  excludeRepos: string[];
  excludeLanguages: string[];
  bytesPerCommitCap?: number;
}

export function computeLanguageAnalytics(
  repos: RepoMetadata[],
  ownedSet: Set<string>,
  repoCommitCounts: Record<string, number>,
  options: LanguageAnalysisOptions
): {
  commitWeighted: LanguageShare[];
  ownedFootprint: LanguageShare[];
  layers: LayerShare[];
} {
  const excludeRepos = new Set(options.excludeRepos.map((r) => r.toLowerCase()));
  const excludeLangs = new Set(options.excludeLanguages.map((l) => l.toLowerCase()));
  const bytesPerCommit = options.bytesPerCommitCap ?? BYTES_PER_COMMIT_CAP;

  interface LangAcc {
    name: string;
    color: string;
    effectiveBytes: number;
    rawBytes: number;
    repos: Set<string>;
  }

  const weightedAcc = new Map<string, LangAcc>();
  const footprintAcc = new Map<string, LangAcc>();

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
            repos: new Set(),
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

    const weightFactor = Math.min(1, (commits * bytesPerCommit) / totalCodeBytes);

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
          repos: new Set(),
        };
        weightedAcc.set(l.name, acc);
      }
      acc.effectiveBytes += eff;
      acc.rawBytes += l.size;
      acc.repos.add(repo.nameWithOwner);
    }
  }

  const toSortedShares = (map: Map<string, LangAcc>): LanguageShare[] => {
    const total = Array.from(map.values()).reduce((sum, a) => sum + a.effectiveBytes, 0);
    return Array.from(map.values())
      .sort((a, b) => b.effectiveBytes - a.effectiveBytes)
      .map((a) => ({
        name: a.name,
        color: a.color,
        effectiveBytes: Math.round(a.effectiveBytes),
        rawBytes: Math.round(a.rawBytes),
        share: total > 0 ? a.effectiveBytes / total : 0,
        layer: classifyLayer(a.name),
        repoCount: a.repos.size,
      }));
  };

  const commitWeighted = toSortedShares(weightedAcc);
  const ownedFootprint = toSortedShares(footprintAcc);

  // Build layer breakdown from commitWeighted
  const layerMap = new Map<LanguageLayer, { bytes: number; langs: Array<{ name: string; bytes: number }> }>();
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
  const layers: LayerShare[] = Array.from(layerMap.entries())
    .sort((a, b) => b[1].bytes - a[1].bytes)
    .map(([layer, info]) => ({
      layer,
      share: totalWeighted > 0 ? info.bytes / totalWeighted : 0,
      effectiveBytes: info.bytes,
      topLanguages: info.langs
        .sort((a, b) => b.bytes - a.bytes)
        .slice(0, 3)
        .map((l) => l.name),
    }));

  return { commitWeighted, ownedFootprint, layers };
}
