export function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function truncate(str: string, maxChars: number): string {
  if (str.length <= maxChars) return str;
  if (maxChars <= 1) return str.slice(0, maxChars);
  return `${str.slice(0, maxChars - 1).trimEnd()}…`;
}

export function fmtNum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}k`;
  return n.toLocaleString("en-US");
}

export function fmtPct(share: number, decimals = 0): string {
  return `${(share * 100).toFixed(decimals)}%`;
}

export function segClass(role: "accent" | "blue" | "teal" | "amber" | "violet" | "muted"): string {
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
