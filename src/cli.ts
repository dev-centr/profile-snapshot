import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runSnapshot } from "./run.js";
import type { SnapshotConfig } from "./types.js";
import { VERSION } from "./version.js";

const DEFAULT_EXCLUDE_LANGUAGES = ["HTML", "Markdown", "TeX", "Rich Text Format"];

function resolveHelpFile(): string {
  const candidates = [
    resolve(import.meta.dirname, "..", "help.kdl"),
    resolve(process.cwd(), "help.kdl"),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return candidates[0] ?? "help.kdl";
}

function showHelp(topicArgs: string[]): number {
  const helpFile = resolveHelpFile();
  if (!existsSync(helpFile)) {
    process.stderr.write(`profile-snapshot: help.kdl not found at ${helpFile}\n`);
    return 1;
  }
  const normalizedArgs = topicArgs.length === 0 || (topicArgs.length === 1 && topicArgs[0] === "?")
    ? ["--help"]
    : topicArgs;
  const proc = spawnSync("prohelp", [helpFile, ...normalizedArgs], {
    stdio: "inherit",
    windowsHide: true,
  });
  if (proc.error || proc.status === null) {
    // Fallback when prohelp binary is not installed on PATH: emit canonical help.kdl
    process.stdout.write(readFileSync(helpFile, "utf8"));
    return 0;
  }
  return proc.status ?? 0;
}

function splitList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseYears(raw: string | undefined): number[] {
  return splitList(raw)
    .map((s) => Number(s))
    .filter((n) => Number.isInteger(n) && n >= 2008 && n <= 2100);
}

async function main(): Promise<void> {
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
    process.stdout.write(`${VERSION}\n`);
    return;
  }

  let username = "";
  let orgs: string[] = [];
  let excludeRepos: string[] = [];
  let excludeLanguages = [...DEFAULT_EXCLUDE_LANGUAGES];
  let outDir = "profile";
  let years: number[] = [];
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
        process.stderr.write(`Unknown argument: ${flag}\n`);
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
    process.stderr.write(`Missing GitHub token in env var ${tokenEnv} (or GH_TOKEN).\n`);
    process.exitCode = 2;
    return;
  }

  const config: SnapshotConfig = {
    username,
    orgs,
    excludeRepos,
    excludeLanguages,
    outDir,
    years,
    halfLifeDays,
    generateWeb,
    token,
  };

  const result = await runSnapshot(config, (msg) => {
    if (!jsonOut) {
      process.stderr.write(`${msg}\n`);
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
            share: Number((l.share * 100).toFixed(2)),
          })),
          kpis: result.snapshot.kpis,
          files: result.files,
        },
        null,
        2
      )}\n`
    );
  } else {
    process.stdout.write(
      `Generated snapshot for @${result.snapshot.user.login} (${result.snapshot.archetype.title} · ${result.snapshot.archetype.subtitle})\n` +
        `Top languages: ${result.snapshot.languages.commitWeighted
          .slice(0, 4)
          .map((l) => `${l.name} ${(l.share * 100).toFixed(1)}%`)
          .join(", ")}\n` +
        `Overview: ${result.files.overviewSvg}\n` +
        `Heatmap:  ${result.files.heatmapSvg}\n`
    );
  }
}

main().catch((err) => {
  process.stderr.write(`profile-snapshot failed: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
