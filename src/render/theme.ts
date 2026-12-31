export type RenderMode = "light" | "dark" | "adaptive";

export interface Palette {
  canvas: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  borderSubtle: string;
  text: string;
  textMuted: string;
  textSubtle: string;
  accent: string;
  accentSoft: string;
  accentText: string;
  blue: string;
  teal: string;
  amber: string;
  violet: string;
  barTrack: string;
  heatmapEmpty: string;
  sparkFill: string;
  sparkStroke: string;
  orgColors: string[];
  otherColor: string;
}

export const LIGHT_PALETTE: Palette = {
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
    "#a23b8f",
  ],
  otherColor: "#6e7781",
};

export const DARK_PALETTE: Palette = {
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
    "#df82d4",
  ],
  otherColor: "#8b949e",
};

export function tokenRef(role: string, fallback: string): string {
  return `var(--themed-svg-snapshot-${role}, ${fallback})`;
}

export function buildThemeStyleBlock(mode: RenderMode): string {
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

  // standalone-adaptive mode: concrete light defaults + CSS custom property hooks + prefers-color-scheme dark override
  const l = LIGHT_PALETTE;
  const d = DARK_PALETTE;
  const varsBlock = (p: Palette) => `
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

export function orgColorForMode(mode: RenderMode, colorIndex: number, isOther?: boolean): string {
  if (isOther) {
    return mode === "dark" ? DARK_PALETTE.otherColor : LIGHT_PALETTE.otherColor;
  }
  const palette = mode === "dark" ? DARK_PALETTE.orgColors : LIGHT_PALETTE.orgColors;
  return palette[colorIndex % palette.length] ?? "#6e7781";
}

function parseHexRgb(hex: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m || !m[1]) return null;
  const v = m[1];
  return [
    parseInt(v.slice(0, 2), 16),
    parseInt(v.slice(2, 4), 16),
    parseInt(v.slice(4, 6), 16),
  ];
}

function toHexRgb(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${clamp(r).toString(16).padStart(2, "0")}${clamp(g).toString(16).padStart(2, "0")}${clamp(b).toString(16).padStart(2, "0")}`;
}

export function adjustColorForMode(hex: string, mode: RenderMode): string {
  const rgb = parseHexRgb(hex);
  if (!rgb) return hex;
  const [r, g, b] = rgb;
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

  if (mode === "dark" && lum < 0.14) {
    // Blend 52% toward #8ab4f8 (138, 180, 248) so very dark colors like PowerShell #012456 pop cleanly on dark surfaces
    const t = 0.52;
    return toHexRgb(r + (138 - r) * t, g + (180 - g) * t, b + (248 - b) * t);
  }
  if (mode === "adaptive" && lum < 0.06) {
    // Mild lift for ultra-dark swatches so they remain legible in both light and dark modes
    const t = 0.3;
    return toHexRgb(r + (91 - r) * t, g + (143 - g) * t, b + (217 - b) * t);
  }
  return hex;
}
