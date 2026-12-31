import { appendFile } from "node:fs/promises";
import { runSnapshot } from "./run.js";
import type { SnapshotConfig } from "./types.js";

function input(name: string, fallback = ""): string {
  const key = `INPUT_${name.toUpperCase().replace(/[^A-Z0-9_]/g, "_")}`;
  const dashed = `INPUT_${name.toUpperCase().replace(/ /g, "_")}`;
  return (process.env[dashed] ?? process.env[key] ?? fallback).trim();
}

function splitList(raw: string): string[] {
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

async function setOutput(name: string, value: string): Promise<void> {
  const outputPath = process.env["GITHUB_OUTPUT"];
  if (!outputPath) return;
  await appendFile(outputPath, `${name}=${value}\n`, "utf8");
}

async function main(): Promise<void> {
  const repoOwner = (process.env["GITHUB_REPOSITORY_OWNER"] ?? "").trim();
  const username = input("username", repoOwner);
  if (!username) {
    throw new Error("Could not determine target username (set input 'username').");
  }

  const token = input("token") || process.env["GITHUB_TOKEN"] || "";
  if (!token) {
    throw new Error("Missing GitHub token (set input 'token' or GITHUB_TOKEN).");
  }

  const excludeLanguagesRaw = input("exclude-languages", "HTML,Markdown,TeX,Rich Text Format");
  const yearsRaw = input("years");
  const halfLifeRaw = input("half-life-days", "120");
  const generateWebRaw = input("generate-web", "true").toLowerCase();

  const config: SnapshotConfig = {
    username,
    orgs: splitList(input("orgs")),
    excludeRepos: splitList(input("exclude-repos")),
    excludeLanguages: splitList(excludeLanguagesRaw),
    outDir: input("out-dir", "profile"),
    years: splitList(yearsRaw)
      .map((s) => Number(s))
      .filter((n) => Number.isInteger(n) && n >= 2008 && n <= 2100),
    halfLifeDays: Number(halfLifeRaw) || 120,
    generateWeb: generateWebRaw !== "false" && generateWebRaw !== "0",
    token,
  };

  const result = await runSnapshot(config, (msg) => {
    process.stdout.write(`${msg}\n`);
  });

  await setOutput("snapshot-json", result.files.snapshotJson);
  await setOutput("overview-svg", result.files.overviewSvg);
  await setOutput("heatmap-svg", result.files.heatmapSvg);
  if (result.files.explorerHtml) {
    await setOutput("explorer-html", result.files.explorerHtml);
  }
}

main().catch((err) => {
  process.stderr.write(`::error::${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
