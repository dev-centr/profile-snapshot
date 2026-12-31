# profile-snapshot

Org-inclusive GitHub developer profile analytics, interpreted effectiveness SVG cards, JSON receipts, and a static multi-year explorer. Zero hosting required — runs inside GitHub Actions or as a local CLI and commits static assets directly into your profile repo.

## Features

- **Personal + Organization Attribution:** Uses adaptive monthly GraphQL windows (with automatic 100-repo bisection and retry/backoff on transient 502s) to capture daily commits across personal repositories and **all** organizations you contribute to.
- **Exponentially-Decayed AUC Org Culling:** Ranks and filters heatmap lanes by decayed activity area-under-curve ($H = 120$ days default) so a serious month-long push 4–5 months ago stays visible until its statistical significance wears off.
- **Commit-Capped Language Attribution:** Weights each active repo's language bytes by `min(1, (commits * 25 KB) / totalCodeBytes)`, preventing dormant vendored dumps or 1-commit drive-by PRs from dominating your language breakdown.
- **Interpreted Effectiveness Table:** Reports 5 orthogonal axes (**Work Shape**, **Change Intent**, **Follow-Through**, **Stack & Leverage**, **Cadence & Reach**) with **explicit interpreted meaning** (type of contributor) right beside the raw proportions and receipts — no vanity letter grades.
- **Theme-Safe SVGs:** Emits `standalone-adaptive` (`*.svg` with CSS custom properties + `@media (prefers-color-scheme: dark)`) and `paired-fixed` (`*.light.svg` / `*.dark.svg` with zero CSS variables or media queries).
- **Static Multi-Year Explorer:** Generates a self-contained `explorer/index.html` (zero external CDNs) with clickable year switching (`years/YYYY.json`), **Org Swimlanes**, and a horizontal-scroll **Stratified Day Calendar** (`2px` colored org columns per day).

## GitHub Action Usage

```yaml
name: Update profile stats

on:
  schedule:
    - cron: "17 8 * * *"
  workflow_dispatch:

permissions:
  contents: write

jobs:
  generate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7

      - uses: dev-centr/profile-snapshot@v1
        with:
          username: ${{ github.repository_owner }}
          orgs: dev-centr,dlang-supplemental,FreeCLI
          exclude-repos: gso-site
          years: "2026,2025"
          generate-web: "true"
          out-dir: profile

      - name: Commit snapshot
        run: |
          git config user.name "github-actions[bot]"
          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
          git add profile/
          git diff --cached --quiet && exit 0
          git commit -m "chore: refresh profile snapshot"
          git push
```

## CLI Usage

```sh
profile-snapshot --user AMDphreak \
  --orgs dev-centr,dlang-supplemental,FreeCLI \
  --exclude-repos gso-site \
  --years 2026,2025 \
  --web \
  --out profile
```

Help is rendered from `help.kdl` via FreeCLI [`prohelp`](https://github.com/FreeCLI/prohelp). See [`docs/methodology.md`](docs/methodology.md) for exact formulas and decision rules.

## License

MIT
