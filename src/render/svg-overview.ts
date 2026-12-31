import type { SnapshotData } from "../types.js";
import { escapeXml, fmtNum, fmtPct, segClass, truncate } from "./svg-utils.js";
import { adjustColorForMode, buildThemeStyleBlock, type RenderMode } from "./theme.js";

const CARD_WIDTH = 860;
const PAD_X = 24;

export function renderOverviewSvg(data: SnapshotData, mode: RenderMode = "adaptive"): string {
  const rowHeight = 52;
  const rowsStartY = 198;
  const tableHeaderH = 26;
  const tableBottomY = rowsStartY + tableHeaderH + data.signals.length * rowHeight;
  const langsTopY = tableBottomY + 20;
  const langsHeight = 96;
  const footerH = 34;
  const totalHeight = langsTopY + langsHeight + footerH;

  const titleText = `${data.user.name} (@${data.user.login}) — Developer Profile Snapshot`;
  const descText = `${data.archetype.title} · ${data.archetype.subtitle}. ${data.archetype.summary}`;

  // Archetype pill width estimate
  const pillText = `${data.archetype.title} · ${data.archetype.subtitle}`;
  const pillW = Math.min(340, Math.max(170, Math.round(pillText.length * 6.5 + 24)));
  const pillX = CARD_WIDTH - PAD_X - pillW;

  // KPI strip
  const kpis = [
    { label: "Contributions (365d)", value: fmtNum(data.kpis.totalContributions) },
    { label: "Releases Shipped", value: fmtNum(data.kpis.totalReleases) },
    { label: "Active Orgs", value: fmtNum(data.kpis.activeOrgs) },
    { label: "Stars (Personal + Orgs)", value: fmtNum(data.kpis.totalStars) },
    { label: "Active Weeks", value: `${data.kpis.activeWeeks}/${data.kpis.totalWeeks}` },
  ];
  const kpiGap = 10;
  const kpiBoxW = (CARD_WIDTH - PAD_X * 2 - kpiGap * (kpis.length - 1)) / kpis.length;
  const kpiY = 98;
  const kpiH = 58;

  const kpiXml = kpis
    .map((k, idx) => {
      const x = PAD_X + idx * (kpiBoxW + kpiGap);
      return `
      <g transform="translate(${x.toFixed(1)}, ${kpiY})">
        <rect x="0" y="0" width="${kpiBoxW.toFixed(1)}" height="${kpiH}" rx="8" class="bg-surface-alt stroke-subtle" stroke-width="1" />
        <text x="12" y="27" class="font-sans kpi-value">${escapeXml(k.value)}</text>
        <text x="12" y="45" class="font-sans kpi-label">${escapeXml(k.label)}</text>
      </g>`;
    })
    .join("");

  // Table columns:
  // Col 1: Signal Axis (x=PAD_X+12=36, w=184)
  // Col 2: Distribution & Receipts (x=PAD_X+196=220, w=228)
  // Col 3: Interpreted Meaning (x=PAD_X+444=468, w=368)
  const col1X = PAD_X + 12;
  const col2X = PAD_X + 196;
  const col3X = PAD_X + 444;
  const barW = 228;
  const tableW = CARD_WIDTH - PAD_X * 2;

  const signalRowsXml = data.signals
    .map((row, idx) => {
      const y = rowsStartY + tableHeaderH + idx * rowHeight;
      const divider =
        idx < data.signals.length - 1
          ? `<line x1="${PAD_X}" y1="${y + rowHeight}" x2="${CARD_WIDTH - PAD_X}" y2="${y + rowHeight}" class="stroke-subtle" stroke-width="1" />`
          : "";

      // Stacked proportional bar
      let barXml = "";
      if (row.barSegments && row.barSegments.length > 0) {
        const clipId = `sig-bar-clip-${idx}`;
        let cursor = 0;
        const rects = row.barSegments
          .map((seg) => {
            const w = Math.max(0, seg.share * barW);
            const rx = cursor;
            cursor += w;
            if (w < 0.5) return "";
            return `<rect x="${rx.toFixed(2)}" y="0" width="${w.toFixed(2)}" height="8" class="${segClass(seg.colorRole)}" />`;
          })
          .join("");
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
    })
    .join("");

  // Commit-weighted language bar
  const topLangs = data.languages.commitWeighted.slice(0, 6);
  const langSumShare = topLangs.reduce((s, l) => s + l.share, 0) || 1;
  const langBarW = CARD_WIDTH - PAD_X * 2 - 24;
  let langCursor = 0;
  const langBarRects = topLangs
    .map((l) => {
      const w = (l.share / langSumShare) * langBarW;
      const x = langCursor;
      langCursor += w;
      const fill = adjustColorForMode(l.color, mode);
      return `<rect x="${x.toFixed(2)}" y="0" width="${Math.max(1, w).toFixed(2)}" height="10" fill="${escapeXml(fill)}" />`;
    })
    .join("");

  const langLegendGap = Math.floor(langBarW / 3);
  const langLegendXml = topLangs
    .map((l, idx) => {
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
    })
    .join("");

  const scopeNote = `Personal + ${data.kpis.activeOrgs} orgs · ${data.scope.windowStart} to ${data.scope.windowEnd}`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_WIDTH}" height="${totalHeight}" viewBox="0 0 ${CARD_WIDTH} ${totalHeight}" preserveAspectRatio="xMidYMid meet" role="img" aria-labelledby="snap-ov-title snap-ov-desc">
  <title id="snap-ov-title">${escapeXml(titleText)}</title>
  <desc id="snap-ov-desc">${escapeXml(descText)}</desc>
  <style>${buildThemeStyleBlock(mode)}</style>

  <rect x="0.5" y="0.5" width="${CARD_WIDTH - 1}" height="${totalHeight - 1}" rx="12" class="bg-surface stroke-border" stroke-width="1" />

  <!-- Header -->
  <text x="${PAD_X}" y="36" class="font-sans text-main" font-size="19" font-weight="700">${escapeXml(data.user.name)}</text>
  <text x="${PAD_X + data.user.name.length * 10.6 + 8}" y="36" class="font-mono text-muted" font-size="12.5">@${escapeXml(data.user.login)}</text>

  <g transform="translate(${pillX}, 17)">
    <rect x="0" y="0" width="${pillW}" height="26" rx="13" class="bg-accent-soft" />
    <text x="${pillW / 2}" y="17" text-anchor="middle" class="font-sans text-accent" font-size="11" font-weight="700">${escapeXml(truncate(pillText, 44))}</text>
  </g>

  <text x="${PAD_X}" y="60" class="font-sans text-muted" font-size="12">${escapeXml(truncate(data.archetype.summary, 118))}</text>
  <text x="${PAD_X}" y="79" class="font-mono text-subtle" font-size="10">${escapeXml(scopeNote)}</text>

  <!-- KPI Strip -->
  ${kpiXml}

  <!-- Effectiveness Signals Table -->
  <text x="${PAD_X}" y="${rowsStartY - 12}" class="font-sans text-main" font-size="12" font-weight="700">Effectiveness Signals &amp; Interpretation</text>

  <rect x="${PAD_X}" y="${rowsStartY}" width="${tableW}" height="${tableHeaderH + data.signals.length * rowHeight}" rx="8" class="bg-surface stroke-subtle" stroke-width="1" />
  <rect x="${PAD_X}" y="${rowsStartY}" width="${tableW}" height="${tableHeaderH}" rx="8" class="bg-surface-alt" />
  <rect x="${PAD_X}" y="${rowsStartY + 14}" width="${tableW}" height="12" class="bg-surface-alt" />
  <line x1="${PAD_X}" y1="${rowsStartY + tableHeaderH}" x2="${CARD_WIDTH - PAD_X}" y2="${rowsStartY + tableHeaderH}" class="stroke-subtle" stroke-width="1" />

  <text x="${col1X}" y="${rowsStartY + 17}" class="font-sans text-subtle" font-size="10" font-weight="700">AXIS</text>
  <text x="${col2X}" y="${rowsStartY + 17}" class="font-sans text-subtle" font-size="10" font-weight="700">PROPORTIONS &amp; RECEIPTS</text>
  <text x="${col3X}" y="${rowsStartY + 17}" class="font-sans text-subtle" font-size="10" font-weight="700">INTERPRETED MEANING</text>

  ${signalRowsXml}

  <!-- Commit-Weighted Languages -->
  <g transform="translate(${PAD_X}, ${langsTopY})">
    <rect x="0" y="0" width="${tableW}" height="${langsHeight}" rx="8" class="bg-surface-alt stroke-subtle" stroke-width="1" />
    <text x="12" y="21" class="font-sans text-main" font-size="11.5" font-weight="700">Commit-Weighted Languages</text>
    <text x="${tableW - 12}" y="21" text-anchor="end" class="font-sans text-subtle" font-size="9.5">Personal + orgs · commit-capped (25 KB/commit) · forks &amp; archives excluded</text>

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
  <text x="${PAD_X}" y="${totalHeight - 13}" class="font-sans text-subtle" font-size="9.5">Deterministic rule-based telemetry · Receipts: profile/snapshot.json · No LLM scoring</text>
  <text x="${CARD_WIDTH - PAD_X}" y="${totalHeight - 13}" text-anchor="end" class="font-mono text-subtle" font-size="9.5">profile-snapshot v${escapeXml(data.generatorVersion)}</text>
</svg>
`;
}
