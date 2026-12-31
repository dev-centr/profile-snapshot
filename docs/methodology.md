# Methodology

`profile-snapshot` computes deterministic, transparent developer signals directly from GitHub's GraphQL API without LLM scoring or opaque letter grades. Every SVG links conceptually to the companion `snapshot.json` receipt file so readers can inspect the exact inputs behind every interpretation.

## 1. Adaptive Windowed Collection

High-activity accounts hit two GitHub GraphQL limits when querying a full 365-day `commitContributionsByRepository`:
1. GitHub caps `commitContributionsByRepository` at **100 repositories** per query window.
2. Large full-year queries frequently return HTTP **502 Bad Gateway**.

`profile-snapshot` splits every window into ~30-day slices. If any slice returns 100 repositories and spans more than 7 days, it recursively bisects the slice in half. Transient HTTP `429`/`502`/`503`/`504` responses retry with exponential backoff.

## 2. Exponentially-Decayed Activity AUC (Org Culling)

For each owner/org $o$ with daily commits $c_o(t)$ where $t = 0$ is the most recent day in the window:

$$A_o = \sum_{t=0}^{N-1} c_o(t) \cdot 2^{-t / H}$$

Default half-life $H = 120$ days (`--half-life`). An org is retained as its own heatmap lane when:
- Its decayed share $s_o = A_o / \sum_j A_j \ge 0.025$ (2.5%), **OR**
- $A_o \ge \max(\operatorname{median}(A), 0.35 \cdot \bar{A})$.

Up to 8 lanes appear on the static SVG card (12 in the interactive explorer); remaining owners are rolled into an `Other (k)` lane while every owner stays recorded in `snapshot.json`.

## 3. Commit-Capped Language Attribution

To prevent dormant vendored site dumps (e.g., archived CDN bundles) or 1-commit drive-by PRs on huge external repositories from dominating language shares:

$$\text{effectiveBytes}(r, L) = \text{bytes}(r, L) \cdot \min\!\left(1,\; \frac{\text{commits}_r \cdot 25{,}000}{\text{totalCodeBytes}_r}\right)$$

Forks, archived repos, `--exclude-repos`, and non-code languages (`HTML`, `Markdown`, `TeX`, `Rich Text Format` by default) are excluded. A separate raw **Owned Ecosystem Footprint** across personal + configured org repos is also emitted in `snapshot.json`.

## 4. Change-Intent Taxonomy

Authored non-bot PR titles (with labels) and recent commit headlines across the top 18 active repos are deduplicated, filtered against automated patterns (`dependabot`, `Merge branch`, `refresh profile stats cards`, `[bot]`), and classified into three Mockus & Votta buckets:

- **New Capabilities (`capabilities`):** `feat`, `add`, `implement`, `create`, `introduce`, `design`, `rfc`, `spec`, `initial`, `scaffold`, `launch`, `support`, `enable`, PR labels `enhancement`/`feature`.
- **Craft & Docs (`craft`):** `refactor`, `arch`, `perf`, `optimize`, `docs`, `test`, `style`, `ui`, `ux`, `cleanup`, `simplify`, `extract`, `migrate`, `build`, `ci`, `chore(release)`.
- **Fixes & Maintenance (`fixes`):** `fix`, `bug`, `hotfix`, `patch`, `revert`, `chore`, `deps`, `bump`, `lint`, `typo`, `workaround`, PR label `bug`.

## 5. Effectiveness Signals & Archetype Rules

Each row of the 5-row Effectiveness Signals table pairs concrete proportions with an interpreted contributor type:

1. **Work Shape:** Commits / PRs / Reviews / Issues balance (distinguishes *High-Output Solo Architect*, *Collaborative Reviewer*, *Maintainer & Integrator*, *Spec & Issue Driver*, *Direct Builder*).
2. **Change Intent:** Capabilities vs. Craft & Docs vs. Fixes (`n` = classified non-bot sample).
3. **Follow-Through:** Tagged releases shipped, graduated repos (released OR ≥10 commits with docs/CI/changelog), and docs/CI coverage ratio.
4. **Stack & Leverage:** Commit-weighted architectural layers (`Systems`, `Web / UI`, `Tooling`, `Data / Science`, `JVM / Managed`), active org count, and combined personal + org stars.
5. **Cadence & Reach:** Active weeks out of 52, longest active-week streak, and external upstream commit share.
