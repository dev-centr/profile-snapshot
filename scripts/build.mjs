import { build } from "esbuild";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const outDir = resolve(root, "dist");

await mkdir(outDir, { recursive: true });

const shared = {
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  sourcemap: false,
  legalComments: "none",
  logLevel: "info",
};

await Promise.all([
  build({
    ...shared,
    entryPoints: [resolve(root, "src/cli.ts")],
    outfile: resolve(outDir, "cli.mjs"),
    banner: {
      js: "#!/usr/bin/env node",
    },
  }),
  build({
    ...shared,
    entryPoints: [resolve(root, "src/action.ts")],
    outfile: resolve(outDir, "action.mjs"),
  }),
]);
