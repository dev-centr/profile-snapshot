import type { SnapshotData } from "../types.js";
import { DARK_PALETTE, LIGHT_PALETTE } from "../render/theme.js";

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function generateExplorerHtml(initialSnapshot: SnapshotData): string {
  const safeJson = JSON.stringify(initialSnapshot).replace(/</g, "\\u003c");
  const lightOrgs = JSON.stringify(LIGHT_PALETTE.orgColors);
  const darkOrgs = JSON.stringify(DARK_PALETTE.orgColors);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(initialSnapshot.user.name)} (@${escapeHtml(initialSnapshot.user.login)}) — Profile Snapshot Explorer</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg: #f6f8fa;
      --surface: #ffffff;
      --surface-alt: #f3f6f9;
      --border: #d0d7de;
      --border-subtle: #e5e9ee;
      --text: #1f2328;
      --muted: #59636e;
      --subtle: #6e7781;
      --accent: #b4415e;
      --accent-soft: #fbeaf0;
      --accent-text: #8e2844;
      --blue: #0969da;
      --teal: #1a7f64;
      --amber: #b56900;
      --violet: #7548c2;
      --track: #eaeef2;
      --empty: #eff2f5;
    }
    html[data-theme="dark"] {
      --bg: #0d1117;
      --surface: #12171f;
      --surface-alt: #19202b;
      --border: #2c3543;
      --border-subtle: #212834;
      --text: #e6edf3;
      --muted: #9aa6b2;
      --subtle: #7d8896;
      --accent: #e26d8a;
      --accent-soft: #2b1720;
      --accent-text: #f6a5b8;
      --blue: #58a6ff;
      --teal: #3fb9a0;
      --amber: #e3b341;
      --violet: #b392f0;
      --track: #212834;
      --empty: #1b222c;
    }
    @media (prefers-color-scheme: dark) {
      html:not([data-theme="light"]) {
        --bg: #0d1117;
        --surface: #12171f;
        --surface-alt: #19202b;
        --border: #2c3543;
        --border-subtle: #212834;
        --text: #e6edf3;
        --muted: #9aa6b2;
        --subtle: #7d8896;
        --accent: #e26d8a;
        --accent-soft: #2b1720;
        --accent-text: #f6a5b8;
        --blue: #58a6ff;
        --teal: #3fb9a0;
        --amber: #e3b341;
        --violet: #b392f0;
        --track: #212834;
        --empty: #1b222c;
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px 18px 64px;
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif;
      line-height: 1.45;
    }
    .wrap { max-width: 1080px; margin: 0 auto; display: flex; flex-direction: column; gap: 18px; }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 20px;
    }
    .header-top { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 12px; }
    .title-line { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
    h1 { margin: 0; font-size: 24px; letter-spacing: -0.02em; }
    .handle { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color: var(--muted); font-size: 14px; }
    .pill {
      display: inline-flex; align-items: center; gap: 6px;
      padding: 5px 12px; border-radius: 999px;
      background: var(--accent-soft); color: var(--accent-text);
      font-weight: 700; font-size: 12px;
    }
    .summary { margin: 8px 0 0; color: var(--muted); font-size: 14px; }
    .controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    button {
      font: inherit; font-size: 12px; font-weight: 600;
      color: var(--text); background: var(--surface-alt);
      border: 1px solid var(--border); border-radius: 8px;
      padding: 6px 11px; cursor: pointer;
    }
    button:hover { border-color: var(--blue); }
    button.active { background: var(--accent-soft); color: var(--accent-text); border-color: var(--accent); }
    button:disabled { opacity: 0.45; cursor: default; }
    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-top: 16px; }
    .kpi { background: var(--surface-alt); border: 1px solid var(--border-subtle); border-radius: 8px; padding: 12px; }
    .kpi strong { display: block; font-size: 22px; font-variant-numeric: tabular-nums; }
    .kpi span { font-size: 11px; color: var(--muted); }
    h2 { margin: 0 0 12px; font-size: 15px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; }
    .subnote { font-size: 11.5px; color: var(--subtle); font-weight: 400; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th {
      text-align: left; font-size: 10.5px; letter-spacing: 0.04em; text-transform: uppercase;
      color: var(--subtle); background: var(--surface-alt); padding: 9px 12px; border-bottom: 1px solid var(--border-subtle);
    }
    td { padding: 11px 12px; border-bottom: 1px solid var(--border-subtle); vertical-align: top; }
    tr:last-child td { border-bottom: none; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; font-variant-numeric: tabular-nums; }
    .bar-track { height: 9px; border-radius: 999px; background: var(--track); overflow: hidden; display: flex; margin-bottom: 5px; }
    .seg-accent { background: var(--accent); }
    .seg-blue { background: var(--blue); }
    .seg-teal { background: var(--teal); }
    .seg-amber { background: var(--amber); }
    .seg-violet { background: var(--violet); }
    .seg-muted { background: var(--subtle); }
    .interp-title { color: var(--accent-text); font-weight: 700; display: block; font-size: 12.5px; }
    .interp-note { color: var(--muted); font-size: 11.5px; }
    .lang-bar { height: 12px; border-radius: 999px; background: var(--track); overflow: hidden; display: flex; margin-bottom: 12px; }
    .lang-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 8px 14px; font-size: 12.5px; }
    .lang-item { display: flex; align-items: center; gap: 8px; }
    .dot { width: 10px; height: 10px; border-radius: 999px; flex: 0 0 auto; }
    .hscroll { overflow-x: auto; padding-bottom: 8px; }
    .swimlane-axis-row { display: grid; grid-template-columns: 210px 1fr; align-items: center; gap: 10px; margin-bottom: 4px; min-width: 680px; }
    .month-axis { position: relative; height: 16px; }
    .month-tick { position: absolute; top: 0; font-size: 10px; color: var(--subtle); white-space: nowrap; }
    .swimlane-row { display: grid; grid-template-columns: 210px 1fr; align-items: center; gap: 10px; margin-bottom: 6px; min-width: 680px; }
    .lane-label { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 12px; }
    .lane-label-left { display: flex; align-items: center; gap: 7px; overflow: hidden; }
    .lane-name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 600; }
    .lane-grid { display: grid; grid-template-columns: repeat(var(--days, 365), minmax(1px, 1fr)); gap: 0; height: 18px; background: var(--empty); border-radius: 3px; padding: 1px; }
    .day-cell { height: 100%; border-radius: 0.5px; }
    .cal-wrap { display: grid; grid-template-columns: 28px auto; column-gap: 6px; row-gap: 4px; width: max-content; }
    .cal-months { display: grid; grid-template-columns: repeat(var(--weeks, 53), auto); gap: 3px; height: 14px; font-size: 10px; color: var(--subtle); }
    .cal-month-cell { overflow: visible; white-space: nowrap; }
    .cal-weekdays { display: grid; grid-template-rows: repeat(7, 14px); gap: 3px; font-size: 9.5px; color: var(--subtle); align-items: center; }
    .cal-grid { display: grid; grid-template-columns: repeat(var(--weeks, 53), auto); gap: 3px; width: max-content; }
    .cal-week { display: grid; grid-template-rows: repeat(7, 14px); gap: 3px; }
    .cal-day {
      display: flex; align-items: stretch; gap: 1px; padding: 1px;
      background: var(--empty); border-radius: 2px; height: 14px;
    }
    .cal-col { width: 2px; height: 100%; border-radius: 0.5px; }
    .tooltip {
      position: fixed; z-index: 9999; pointer-events: none; display: none;
      background: var(--surface); color: var(--text); border: 1px solid var(--border);
      border-radius: 8px; padding: 8px 10px; font-size: 11.5px; max-width: 280px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
    }
    .status-line { font-size: 12px; color: var(--muted); }
    @media (max-width: 680px) {
      .table-wrap { overflow-x: auto; }
      td, th { padding: 8px; }
    }
  </style>
</head>
<body>
  <div class="wrap">
    <section class="card">
      <div class="header-top">
        <div>
          <div class="title-line">
            <h1 id="user-name"></h1>
            <span class="handle" id="user-handle"></span>
          </div>
          <p class="summary" id="arch-summary"></p>
        </div>
        <div class="controls">
          <span class="pill" id="arch-pill"></span>
          <button type="button" id="theme-toggle" aria-label="Toggle theme">Theme</button>
        </div>
      </div>
      <div class="kpi-grid" id="kpi-grid"></div>
    </section>

    <section class="card">
      <h2>
        <span>Effectiveness Signals &amp; Interpretation</span>
        <span class="subnote">Rule-based, transparent ratios · No LLM grading</span>
      </h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th style="width:20%">Axis</th>
              <th style="width:36%">Proportions &amp; Receipts</th>
              <th style="width:44%">Interpreted Meaning</th>
            </tr>
          </thead>
          <tbody id="signals-body"></tbody>
        </table>
      </div>
    </section>

    <section class="card">
      <h2>
        <span>Multi-Year Activity Heatmap</span>
        <span class="controls">
          <button type="button" id="view-swimlanes" class="active">Org Swimlanes</button>
          <button type="button" id="view-calendar">Stratified Day Calendar</button>
          <button type="button" id="prev-year">&larr; Prev Year</button>
          <span id="year-buttons" class="controls"></span>
        </span>
      </h2>
      <div class="status-line" id="heatmap-status"></div>
      <div class="hscroll" id="heatmap-container" style="margin-top:10px"></div>
    </section>

    <section class="card">
      <h2>
        <span>Languages</span>
        <span class="controls">
          <button type="button" id="lang-weighted" class="active">Commit-Weighted (365d)</button>
          <button type="button" id="lang-footprint">Owned Ecosystem Footprint</button>
        </span>
      </h2>
      <div class="lang-bar" id="lang-bar"></div>
      <div class="lang-grid" id="lang-grid"></div>
    </section>

    <section class="card">
      <h2>
        <span>Organization Activity AUC (All Owners)</span>
        <span class="subnote" id="auc-note"></span>
      </h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Owner / Org</th>
              <th>Status</th>
              <th>Raw Commits</th>
              <th>Decayed AUC</th>
              <th>Share</th>
              <th>Peak 30d</th>
              <th>Active Days</th>
              <th>Last Active</th>
            </tr>
          </thead>
          <tbody id="org-table-body"></tbody>
        </table>
      </div>
    </section>
  </div>

  <div class="tooltip" id="tooltip"></div>

  <script id="snapshot-data" type="application/json">${safeJson}</script>
  <script>
  (function () {
    const baseData = JSON.parse(document.getElementById('snapshot-data').textContent);
    const lightColors = ${lightOrgs};
    const darkColors = ${darkOrgs};
    const yearCache = new Map();

    let currentView = 'swimlanes';
    let currentLangMode = 'weighted';
    let currentYearKey = 'rolling'; // 'rolling' or numeric year string
    let activeYearData = {
      label: 'Last 365 days',
      dates: baseData.dates,
      totalContributions: baseData.kpis.totalContributions,
      orgLanes: baseData.orgHeatmapLanes,
      allOrgs: baseData.allOrgs,
      dailyRepoDetails: {}
    };

    const tooltip = document.getElementById('tooltip');

    function isDark() {
      const attr = document.documentElement.getAttribute('data-theme');
      if (attr === 'dark') return true;
      if (attr === 'light') return false;
      return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    }

    function orgColor(idx, isOther) {
      if (isOther) return isDark() ? '#8b949e' : '#6e7781';
      const list = isDark() ? darkColors : lightColors;
      return list[idx % list.length];
    }

    function contrastLangColor(hex) {
      const m = /^#([0-9a-f]{6})$/i.exec((hex || '').trim());
      if (!m || !isDark()) return hex;
      const v = m[1];
      const r = parseInt(v.slice(0, 2), 16);
      const g = parseInt(v.slice(2, 4), 16);
      const b = parseInt(v.slice(4, 6), 16);
      const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      if (lum >= 0.14) return hex;
      const t = 0.52;
      const nr = Math.round(r + (138 - r) * t);
      const ng = Math.round(g + (180 - g) * t);
      const nb = Math.round(b + (248 - b) * t);
      return '#' + nr.toString(16).padStart(2, '0') + ng.toString(16).padStart(2, '0') + nb.toString(16).padStart(2, '0');
    }

    function fmtNum(n) {
      if (n >= 1000000) return (n / 1000000).toFixed(1) + 'M';
      if (n >= 10000) return (n / 1000).toFixed(1) + 'k';
      return Number(n || 0).toLocaleString('en-US');
    }

    function fmtPct(v, d) { return ((v || 0) * 100).toFixed(d || 0) + '%'; }

    function showTip(ev, html) {
      tooltip.innerHTML = html;
      tooltip.style.display = 'block';
      const pad = 12;
      const x = Math.min(window.innerWidth - 290, ev.clientX + pad);
      const y = Math.min(window.innerHeight - 120, ev.clientY + pad);
      tooltip.style.left = Math.max(8, x) + 'px';
      tooltip.style.top = Math.max(8, y) + 'px';
    }
    function hideTip() { tooltip.style.display = 'none'; }

    function renderHeader() {
      document.getElementById('user-name').textContent = baseData.user.name;
      document.getElementById('user-handle').textContent = '@' + baseData.user.login;
      document.getElementById('arch-pill').textContent = baseData.archetype.title + ' · ' + baseData.archetype.subtitle;
      document.getElementById('arch-summary').textContent = baseData.archetype.summary;

      const kpis = [
        ['Contributions (365d)', fmtNum(baseData.kpis.totalContributions)],
        ['Releases Shipped', fmtNum(baseData.kpis.totalReleases)],
        ['Active Orgs', fmtNum(baseData.kpis.activeOrgs)],
        ['Stars (Personal + Orgs)', fmtNum(baseData.kpis.totalStars)],
        ['Graduated Repos', fmtNum(baseData.kpis.graduatedRepos)],
        ['Active Weeks', baseData.kpis.activeWeeks + '/' + baseData.kpis.totalWeeks]
      ];
      document.getElementById('kpi-grid').innerHTML = kpis
        .map(([label, val]) => '<div class="kpi"><strong>' + val + '</strong><span>' + label + '</span></div>')
        .join('');
    }

    function renderSignals() {
      const tbody = document.getElementById('signals-body');
      tbody.innerHTML = baseData.signals.map(row => {
        const bar = (row.barSegments && row.barSegments.length)
          ? '<div class="bar-track">' + row.barSegments.map(s =>
              '<div class="seg-' + s.colorRole + '" style="width:' + Math.max(0, s.share * 100).toFixed(2) + '%" title="' + s.label + ': ' + fmtNum(s.value) + ' (' + fmtPct(s.share, 1) + ')"></div>'
            ).join('') + '</div>'
          : '';
        return '<tr>' +
          '<td><strong>' + row.axis + '</strong><div class="subnote">' + row.metricLabel + '</div></td>' +
          '<td>' + bar + '<div class="mono">' + row.rawValue + '</div></td>' +
          '<td><span class="interp-title">' + row.contributorType + '</span><span class="interp-note">' + row.interpretation + '</span></td>' +
          '</tr>';
      }).join('');
    }

    function renderLanguages() {
      const list = currentLangMode === 'weighted' ? baseData.languages.commitWeighted : baseData.languages.ownedFootprint;
      const top = list.slice(0, 12);
      const totalShare = top.reduce((s, l) => s + l.share, 0) || 1;
      document.getElementById('lang-bar').innerHTML = top
        .map(l => '<div style="background:' + contrastLangColor(l.color) + ';width:' + ((l.share / totalShare) * 100).toFixed(2) + '%" title="' + l.name + ': ' + fmtPct(l.share, 1) + '"></div>')
        .join('');
      document.getElementById('lang-grid').innerHTML = top
        .map(l => '<div class="lang-item"><span class="dot" style="background:' + contrastLangColor(l.color) + '"></span><strong>' + l.name + '</strong><span class="mono" style="margin-left:auto">' + fmtPct(l.share, 1) + '</span><span class="subnote">' + l.layer + '</span></div>')
        .join('');
    }

    function renderOrgTable() {
      document.getElementById('auc-note').textContent = 'Half-life H=' + baseData.scope.halfLifeDays + 'd · ' + (activeYearData.allOrgs || []).length + ' owners/orgs';
      document.getElementById('org-table-body').innerHTML = (activeYearData.allOrgs || []).map(o =>
        '<tr>' +
          '<td><strong>' + o.org + '</strong></td>' +
          '<td>' + (o.significant ? '<span class="pill">Shown</span>' : '<span class="subnote">Culled (Other)</span>') + '</td>' +
          '<td class="mono">' + fmtNum(o.rawCommits) + '</td>' +
          '<td class="mono">' + o.decayedAuc.toFixed(1) + '</td>' +
          '<td class="mono">' + fmtPct(o.share, 1) + '</td>' +
          '<td class="mono">' + fmtNum(o.peak30dCommits) + '</td>' +
          '<td class="mono">' + o.activeDays + '</td>' +
          '<td class="mono">' + o.daysSinceLastCommit + 'd ago</td>' +
        '</tr>'
      ).join('');
    }

    function renderYearButtons() {
      const container = document.getElementById('year-buttons');
      const years = baseData.yearsExported || [];
      const btns = ['<button type="button" data-year="rolling" class="' + (currentYearKey === 'rolling' ? 'active' : '') + '">365d</button>'];
      for (const y of years) {
        btns.push('<button type="button" data-year="' + y + '" class="' + (String(currentYearKey) === String(y) ? 'active' : '') + '">' + y + '</button>');
      }
      container.innerHTML = btns.join('');
      container.querySelectorAll('button').forEach(b => {
        b.addEventListener('click', () => loadYear(b.getAttribute('data-year')));
      });

      const prevBtn = document.getElementById('prev-year');
      const curIdx = currentYearKey === 'rolling' ? -1 : years.indexOf(Number(currentYearKey));
      prevBtn.disabled = years.length === 0 || (curIdx >= years.length - 1);
    }

    async function loadYear(key) {
      if (key === 'rolling') {
        currentYearKey = 'rolling';
        activeYearData = {
          label: 'Last 365 days',
          dates: baseData.dates,
          totalContributions: baseData.kpis.totalContributions,
          orgLanes: baseData.orgHeatmapLanes,
          allOrgs: baseData.allOrgs,
          dailyRepoDetails: {}
        };
        renderYearButtons();
        renderHeatmap();
        renderOrgTable();
        return;
      }
      const status = document.getElementById('heatmap-status');
      if (yearCache.has(key)) {
        currentYearKey = key;
        activeYearData = yearCache.get(key);
        renderYearButtons();
        renderHeatmap();
        renderOrgTable();
        return;
      }
      status.textContent = 'Loading ' + key + '...';
      try {
        const res = await fetch('../years/' + key + '.json');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        yearCache.set(key, data);
        currentYearKey = key;
        activeYearData = data;
        renderYearButtons();
        renderHeatmap();
        renderOrgTable();
      } catch (err) {
        status.textContent = 'Could not load ../years/' + key + '.json (open via HTTP server or GitHub Pages).';
      }
    }

    function renderHeatmap() {
      const container = document.getElementById('heatmap-container');
      const status = document.getElementById('heatmap-status');
      const lanes = activeYearData.orgLanes || [];
      const dates = activeYearData.dates || [];
      status.textContent = activeYearData.label + ' · ' + fmtNum(activeYearData.totalContributions) + ' total contributions · ' + lanes.length + ' org lanes';

      const MONTH_NAMES = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      if (currentView === 'swimlanes') {
        const ticks = [];
        let lastM = -1;
        for (let i = 0; i < dates.length; i++) {
          const d = dates[i] || '';
          const m = Number(d.slice(5, 7)) - 1;
          const day = Number(d.slice(8, 10));
          if (m !== lastM && day <= 10 && dates.length > 0) {
            ticks.push('<span class="month-tick" style="left:' + ((i / dates.length) * 100).toFixed(2) + '%">' + MONTH_NAMES[m] + '</span>');
            lastM = m;
          }
        }
        const axisRow = '<div class="swimlane-axis-row"><div></div><div class="month-axis">' + ticks.join('') + '</div></div>';
        container.innerHTML = axisRow + lanes.map((lane, lIdx) => {
          const color = orgColor(lane.colorIndex, lane.isOther);
          const positives = lane.dailyCounts.filter(v => v > 0).sort((a, b) => a - b);
          const p95 = positives.length ? positives[Math.min(positives.length - 1, Math.floor(positives.length * 0.92))] : 1;
          const cells = lane.dailyCounts.map((c, dIdx) => {
            if (c <= 0) return '<div class="day-cell"></div>';
            const r = c / Math.max(1, p95);
            const op = r <= 0.25 ? 0.35 : r <= 0.55 ? 0.62 : r <= 0.85 ? 0.84 : 1;
            return '<div class="day-cell" data-lane="' + lIdx + '" data-day="' + dIdx + '" style="background:' + color + ';opacity:' + op + '"></div>';
          }).join('');
          return '<div class="swimlane-row">' +
            '<div class="lane-label"><div class="lane-label-left"><span class="dot" style="background:' + color + '"></span><span class="lane-name" title="' + lane.org + '">' + lane.org + '</span></div><span class="mono subnote">' + fmtPct(lane.share, 0) + '</span></div>' +
            '<div class="lane-grid" style="--days:' + Math.max(1, dates.length) + '">' + cells + '</div>' +
            '</div>';
        }).join('');
      } else {
        // Stratified Day Calendar: each day holds 2px vertical colored columns for each org
        const orgCount = Math.max(1, lanes.length);
        const dayWidth = orgCount * 3 + 2;
        const weeks = [];
        const monthCells = [];
        let lastCalMonth = -1;
        for (let i = 0; i < dates.length; i += 7) {
          let weekMonthLabel = '';
          const days = [];
          for (let j = i; j < Math.min(dates.length, i + 7); j++) {
            const dStr = dates[j] || '';
            const m = Number(dStr.slice(5, 7)) - 1;
            const dom = Number(dStr.slice(8, 10));
            if (m !== lastCalMonth && dom <= 7 && !weekMonthLabel) {
              weekMonthLabel = MONTH_NAMES[m] || '';
              lastCalMonth = m;
            }
            const cols = lanes.map((lane, lIdx) => {
              const c = lane.dailyCounts[j] || 0;
              if (c <= 0) return '<div class="cal-col" style="opacity:0.08;background:var(--subtle)"></div>';
              const color = orgColor(lane.colorIndex, lane.isOther);
              const op = Math.min(1, 0.35 + Math.log2(c + 1) * 0.2);
              return '<div class="cal-col" data-lane="' + lIdx + '" data-day="' + j + '" style="background:' + color + ';opacity:' + op.toFixed(2) + '"></div>';
            }).join('');
            days.push('<div class="cal-day" style="width:' + dayWidth + 'px">' + cols + '</div>');
          }
          monthCells.push('<div class="cal-month-cell" style="width:' + dayWidth + 'px">' + weekMonthLabel + '</div>');
          weeks.push('<div class="cal-week">' + days.join('') + '</div>');
        }
        const weekdayLabels = ['','Mon','','Wed','','Fri',''].map(l => '<span>' + l + '</span>').join('');
        container.innerHTML =
          '<div class="cal-wrap">' +
            '<div></div>' +
            '<div class="cal-months" style="--weeks:' + weeks.length + '">' + monthCells.join('') + '</div>' +
            '<div class="cal-weekdays">' + weekdayLabels + '</div>' +
            '<div class="cal-grid" style="--weeks:' + weeks.length + '">' + weeks.join('') + '</div>' +
          '</div>';
      }

      container.querySelectorAll('[data-lane]').forEach(el => {
        el.addEventListener('mousemove', ev => {
          const lIdx = Number(el.getAttribute('data-lane'));
          const dIdx = Number(el.getAttribute('data-day'));
          const lane = lanes[lIdx];
          const date = dates[dIdx] || '';
          const count = lane ? (lane.dailyCounts[dIdx] || 0) : 0;
          const details = (activeYearData.dailyRepoDetails && activeYearData.dailyRepoDetails[date]) || [];
          const matched = details.filter(d => d.org === lane.org).slice(0, 4);
          const repoHtml = matched.length
            ? '<div style="margin-top:4px;color:var(--muted)">' + matched.map(m => m.repo.split('/')[1] + ': ' + m.count).join('<br/>') + '</div>'
            : '';
          showTip(ev, '<strong>' + date + '</strong><br/>' + lane.org + ': ' + count + ' commits' + repoHtml);
        });
        el.addEventListener('mouseleave', hideTip);
      });
    }

    document.getElementById('theme-toggle').addEventListener('click', () => {
      document.documentElement.setAttribute('data-theme', isDark() ? 'light' : 'dark');
      renderHeatmap();
      renderLanguages();
    });
    document.getElementById('view-swimlanes').addEventListener('click', () => {
      currentView = 'swimlanes';
      document.getElementById('view-swimlanes').classList.add('active');
      document.getElementById('view-calendar').classList.remove('active');
      renderHeatmap();
    });
    document.getElementById('view-calendar').addEventListener('click', () => {
      currentView = 'calendar';
      document.getElementById('view-calendar').classList.add('active');
      document.getElementById('view-swimlanes').classList.remove('active');
      renderHeatmap();
    });
    document.getElementById('prev-year').addEventListener('click', () => {
      const years = baseData.yearsExported || [];
      if (!years.length) return;
      if (currentYearKey === 'rolling') {
        loadYear(String(years[0]));
      } else {
        const idx = years.indexOf(Number(currentYearKey));
        if (idx >= 0 && idx < years.length - 1) loadYear(String(years[idx + 1]));
      }
    });
    document.getElementById('lang-weighted').addEventListener('click', () => {
      currentLangMode = 'weighted';
      document.getElementById('lang-weighted').classList.add('active');
      document.getElementById('lang-footprint').classList.remove('active');
      renderLanguages();
    });
    document.getElementById('lang-footprint').addEventListener('click', () => {
      currentLangMode = 'footprint';
      document.getElementById('lang-footprint').classList.add('active');
      document.getElementById('lang-weighted').classList.remove('active');
      renderLanguages();
    });

    renderHeader();
    renderSignals();
    renderYearButtons();
    renderHeatmap();
    renderLanguages();
    renderOrgTable();
  })();
  </script>
</body>
</html>
`;
}
