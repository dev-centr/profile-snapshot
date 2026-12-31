import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { analyzeSnapshot } from "./analytics/pipeline.js";
import { collectGitHubData } from "./github.js";
import { renderHeatmapSvg } from "./render/svg-heatmap.js";
import { renderOverviewSvg } from "./render/svg-overview.js";
import type { SnapshotConfig, SnapshotData } from "./types.js";
import { generateExplorerHtml } from "./web/generate-explorer.js";

export interface RunResult {
  snapshot: SnapshotData;
  files: {
    snapshotJson: string;
    overviewSvg: string;
    overviewLightSvg: string;
    overviewDarkSvg: string;
    heatmapSvg: string;
    heatmapLightSvg: string;
    heatmapDarkSvg: string;
    yearFiles: string[];
    explorerHtml?: string;
  };
}

export async function runSnapshot(
  config: SnapshotConfig,
  onProgress?: (msg: string) => void
): Promise<RunResult> {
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
    writeFile(snapshotJsonPath, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8"),
    writeFile(overviewSvgPath, renderOverviewSvg(snapshot, "adaptive"), "utf8"),
    writeFile(overviewLightPath, renderOverviewSvg(snapshot, "light"), "utf8"),
    writeFile(overviewDarkPath, renderOverviewSvg(snapshot, "dark"), "utf8"),
    writeFile(heatmapSvgPath, renderHeatmapSvg(snapshot, "adaptive"), "utf8"),
    writeFile(heatmapLightPath, renderHeatmapSvg(snapshot, "light"), "utf8"),
    writeFile(heatmapDarkPath, renderHeatmapSvg(snapshot, "dark"), "utf8"),
  ]);

  const yearFiles: string[] = [];
  if (yearExports.length > 0) {
    const yearsDir = join(outDir, "years");
    await mkdir(yearsDir, { recursive: true });
    for (const y of yearExports) {
      const p = join(yearsDir, `${y.year}.json`);
      await writeFile(p, `${JSON.stringify(y, null, 2)}\n`, "utf8");
      yearFiles.push(p);
    }
  }

  let explorerHtml: string | undefined;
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
      explorerHtml,
    },
  };
}
