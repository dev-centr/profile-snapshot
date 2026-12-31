import type { SnapshotData } from "../types.js";
import { escapeXml, fmtNum, fmtPct, truncate } from "./svg-utils.js";
import { buildThemeStyleBlock, orgColorForMode, type RenderMode } from "./theme.js";

const CARD_WIDTH = 860;
const PAD_X = 24;
const LABEL_COL_W = 236;
const GRID_X = PAD_X + LABEL_COL_W; // 260px
const GRID_W = CARD_WIDTH - PAD_X - GRID_X; // 576px

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function intensityOpacity(count: number, p95: number): number {
  if (count <= 0) return 0;
  const ratio = count / Math.max(1, p95);
  if (ratio <= 0.25) return 0.34;
  if (ratio <= 0.55) return 0.6;
  if (ratio <= 0.85) return 0.82;
  return 1.0;
}

function percentile(values: number[], p: number): number {
  const positives = values.filter((v) => v > 0).sort((a, b) => a - b);
  if (positives.length === 0) return 1;
  const idx = Math.min(positives.length - 1, Math.floor(positives.length * p));
  return positives[idx] ?? 1;
}

export function renderHeatmapSvg(data: SnapshotData, mode: RenderMode = "adaptive"): string {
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

  // Build aggregate daily sparkline path
  const maxDaily = Math.max(1, ...data.dailyTotals);
  const sparkY = headerH;
  const sparkPlotH = sparkH - 12;
  const sparkPoints = data.dailyTotals.map((v, i) => {
    const x = GRID_X + (i + 0.5) * colW;
    const y = sparkY + sparkPlotH - (v / maxDaily) * (sparkPlotH - 4);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const sparkLinePath = sparkPoints.length > 0 ? `M ${sparkPoints.join(" L ")}` : "";
  const sparkAreaPath =
    sparkPoints.length > 0
      ? `M ${GRID_X.toFixed(1)},${(sparkY + sparkPlotH).toFixed(1)} L ${sparkPoints.join(" L ")} L ${(GRID_X + GRID_W).toFixed(1)},${(sparkY + sparkPlotH).toFixed(1)} Z`
      : "";

  // Month tick marks
  const monthTicks: Array<{ label: string; x: number }> = [];
  let lastMonth = -1;
  for (let i = 0; i < data.dates.length; i++) {
    const d = data.dates[i] ?? "";
    const monthNum = Number(d.slice(5, 7)) - 1;
    const dayNum = Number(d.slice(8, 10));
    if (monthNum !== lastMonth && dayNum <= 10) {
      monthTicks.push({
        label: MONTH_SHORT[monthNum] ?? "",
        x: GRID_X + i * colW,
      });
      lastMonth = monthNum;
    }
  }

  const monthXml = monthTicks
    .map(
      (t) => `
      <line x1="${t.x.toFixed(1)}" y1="${lanesStartY - 5}" x2="${t.x.toFixed(1)}" y2="${lanesStartY + Math.max(1, lanes.length) * (laneH + laneGap) - laneGap}" class="stroke-subtle" stroke-width="1" stroke-dasharray="2,2" opacity="0.6" />
      <text x="${(t.x + 2).toFixed(1)}" y="${lanesStartY - 9}" class="font-sans text-subtle" font-size="9.5">${escapeXml(t.label)}</text>`
    )
    .join("");

  // Org lanes
  const lanesXml = lanes
    .map((lane, laneIdx) => {
      const y = lanesStartY + laneIdx * (laneH + laneGap);
      const color = orgColorForMode(mode, lane.colorIndex, lane.isOther);
      const p95 = percentile(lane.dailyCounts, 0.92);

      // Draw active cells as compact rects; keep background track single rect per lane for tiny SVG size
      const cells: string[] = [];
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

      const metaLabel = `${fmtPct(lane.share, 0)} · ${fmtNum(lane.rawCommits)}`;

      return `
      <g transform="translate(0, ${y})">
        <circle cx="${PAD_X + 5}" cy="${laneH / 2}" r="4.5" fill="${escapeXml(color)}" />
        <text x="${PAD_X + 16}" y="${laneH / 2 + 4}" class="font-sans text-main" font-size="11" font-weight="${lane.isOther ? "500" : "600"}">${escapeXml(truncate(lane.org, 22))}</text>
        <text x="${GRID_X - 12}" y="${laneH / 2 + 3.5}" text-anchor="end" class="font-mono text-subtle" font-size="9.5">${escapeXml(metaLabel)}</text>

        <rect x="${GRID_X}" y="2" width="${GRID_W}" height="${laneH - 4}" rx="3" class="hm-empty" />
        ${cells.join("")}
      </g>`;
    })
    .join("");

  const titleText = `${data.user.name} (@${data.user.login}) — Org-Stratified Activity Heatmap`;
  const descText = `365-day daily commit lanes across ${lanes.length} org groups filtered by exponential decay AUC (half-life ${data.scope.halfLifeDays} days).`;

  // Legend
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
  <text x="${PAD_X}" y="46" class="font-sans text-muted" font-size="10.5">Ranked &amp; culled by decayed activity AUC (half-life H=${data.scope.halfLifeDays}d) · % share &amp; raw commits</text>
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
  <text x="${PAD_X}" y="${totalHeight - 14}" class="font-sans text-subtle" font-size="9.5">${data.allOrgs.length} total active owners/orgs in window · intense bursts stay visible until decayed area falls below significance</text>
  <text x="${CARD_WIDTH - PAD_X}" y="${totalHeight - 14}" text-anchor="end" class="font-mono text-subtle" font-size="9.5">${escapeXml(data.scope.windowStart)} → ${escapeXml(data.scope.windowEnd)}</text>
</svg>
`;
}
