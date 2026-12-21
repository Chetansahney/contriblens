// Renders the survey charts as PNGs for the write-up.
//   node scripts/survey-charts.mjs <outDir>
// Reads <outDir>/data.json and <outDir>/summary.json, writes <outDir>/charts/*.png.
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const outDir = process.argv[2];
const data = JSON.parse(readFileSync(join(outDir, 'data.json'), 'utf8'));
const summary = JSON.parse(readFileSync(join(outDir, 'summary.json'), 'utf8'));
const chartDir = join(outDir, 'charts');
mkdirSync(chartDir, { recursive: true });

const C = {
  surface: '#ffffff',
  text: '#191919',
  muted: '#666666',
  grid: '#e6e6e6',
  axis: '#bdbdbd',
  s1: '#257de0', // blue
  s2: '#f47230', // orange
  s3: '#00b894', // aqua
};
const fontUrl = pathToFileURL(resolve('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2')).href;
const pct = (x) => `${Math.round(x * 100)}%`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const SOURCE = `Source: ContribLens survey of the ${summary.n} most-starred software repositories on GitHub, December 2026.`;

const page = (title, subtitle, svg, note = '') => `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: Inter; src: url("${fontUrl}") format("woff2"); font-weight: 100 900; }
* { box-sizing: border-box; margin: 0; }
body { background: ${C.surface}; font-family: Inter, sans-serif; color: ${C.text}; }
.card { width: 1200px; padding: 44px 52px 36px; }
h1 { font-size: 30px; font-weight: 650; letter-spacing: -0.02em; line-height: 1.2; }
.sub { margin-top: 8px; font-size: 18px; color: ${C.muted}; line-height: 1.45; }
svg { display: block; margin-top: 26px; font-family: Inter, sans-serif; }
.foot { margin-top: 18px; font-size: 13px; color: ${C.muted}; line-height: 1.5; }
</style></head><body><div class="card"><h1>${esc(title)}</h1><div class="sub">${esc(subtitle)}</div>${svg}<div class="foot">${note ? esc(note) + '<br>' : ''}${esc(SOURCE)}</div></div></body></html>`;

// A bar with 4px rounded ends away from the baseline.
const vbar = (x, y, w, h, fill) => {
  if (h <= 0) return '';
  const r = Math.min(4, h, w / 2);
  return `<path d="M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z" fill="${fill}"/>`;
};
const hbar = (x, y, w, h, fill) => {
  if (w <= 0) return '';
  const r = Math.min(4, w, h / 2);
  return `<path d="M${x},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h - r} Q${x + w},${y + h} ${x + w - r},${y + h} H${x} Z" fill="${fill}"/>`;
};

// 1. Histogram of outside acceptance rates.
function histogram() {
  const bins = Array.from({ length: 10 }, () => 0);
  for (const r of data) bins[Math.min(9, Math.floor(r.outsideRate * 10))]++;
  const W = 1096, H = 420, L = 48, B = 52, T = 34;
  const max = Math.max(...bins);
  const yMax = Math.ceil(max / 5) * 5;
  const pw = W - L, ph = H - B - T;
  const bw = pw / 10;
  let s = '';
  for (let v = 0; v <= yMax; v += 5) {
    const y = T + ph - (v / yMax) * ph;
    s += `<line x1="${L}" x2="${W}" y1="${y}" y2="${y}" stroke="${v ? C.grid : C.axis}"/>`;
    s += `<text x="${L - 12}" y="${y + 5}" text-anchor="end" font-size="14" fill="${C.muted}">${v}</text>`;
  }
  bins.forEach((n, i) => {
    const h = (n / yMax) * ph;
    const x = L + i * bw + 2;
    s += vbar(x + 6, T + ph - h, bw - 16, h, C.s1);
    if (n) s += `<text x="${x + bw / 2 - 2}" y="${T + ph - h - 9}" text-anchor="middle" font-size="15" font-weight="600" fill="${C.text}">${n}</text>`;
    s += `<text x="${L + i * bw + bw / 2}" y="${T + ph + 24}" text-anchor="middle" font-size="14" fill="${C.muted}">${i * 10}–${i * 10 + 10}%</text>`;
  });
  const mx = L + summary.acceptance.median * pw;
  s += `<line x1="${mx}" x2="${mx}" y1="${T - 18}" y2="${T + ph}" stroke="${C.text}" stroke-width="1.5" stroke-dasharray="4 4"/>`;
  s += `<text x="${mx + 8}" y="${T - 6}" font-size="15" font-weight="600" fill="${C.text}">Median repo: ${pct(summary.acceptance.median)} accepted</text>`;
  s += `<text x="${L + pw / 2}" y="${H - 4}" text-anchor="middle" font-size="14" fill="${C.muted}">Share of outside contributors' pull requests that were accepted</text>`;
  s += `<text transform="translate(12 ${T + ph / 2}) rotate(-90)" text-anchor="middle" font-size="14" fill="${C.muted}">Repositories</text>`;
  return page(
    `Most popular projects accept fewer than half of outside pull requests`,
    `${summary.acceptance.under50} of ${summary.n} repositories accepted under 50% of their recent outside PRs; ${summary.acceptance.under25} accepted under 25%.`,
    `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${s}</svg>`,
    `Accepted = merged, or landed by a commit or merge bot. Last ~40–50 decided outside PRs per repo; bots excluded.`,
  );
}

// 2. Insiders vs outsiders, biggest gaps.
function dumbbell() {
  const rows = data
    .filter((r) => r.gap != null)
    .sort((a, b) => b.gap - a.gap)
    .slice(0, 15);
  const rowH = 34, T = 40, L = 290, R = 60, W = 1096;
  const H = T + rows.length * rowH + 40;
  const pw = W - L - R;
  const x = (v) => L + v * pw;
  let s = '';
  for (let v = 0; v <= 1.0001; v += 0.25) {
    s += `<line x1="${x(v)}" x2="${x(v)}" y1="${T - 8}" y2="${H - 34}" stroke="${v ? C.grid : C.axis}"/>`;
    s += `<text x="${x(v)}" y="${H - 12}" text-anchor="middle" font-size="14" fill="${C.muted}">${pct(v)}</text>`;
  }
  // Legend, top-left of the plot.
  s += `<circle cx="${L + 6}" cy="10" r="7" fill="${C.s1}" stroke="${C.surface}" stroke-width="2"/><text x="${L + 20}" y="15" font-size="15" fill="${C.text}">Insiders (owners, members, collaborators)</text>`;
  s += `<circle cx="${L + 366}" cy="10" r="7" fill="${C.s2}" stroke="${C.surface}" stroke-width="2"/><text x="${L + 380}" y="15" font-size="15" fill="${C.text}">Outside contributors</text>`;
  rows.forEach((r, i) => {
    const cy = T + i * rowH + rowH / 2;
    s += `<text x="${L - 18}" y="${cy + 5}" text-anchor="end" font-size="15" fill="${C.text}">${esc(r.repo)}</text>`;
    s += `<line x1="${x(r.outsideRate)}" x2="${x(r.insiderRate)}" y1="${cy}" y2="${cy}" stroke="${C.axis}" stroke-width="2"/>`;
    s += `<circle cx="${x(r.outsideRate)}" cy="${cy}" r="7" fill="${C.s2}" stroke="${C.surface}" stroke-width="2"/>`;
    s += `<circle cx="${x(r.insiderRate)}" cy="${cy}" r="7" fill="${C.s1}" stroke="${C.surface}" stroke-width="2"/>`;
    const lx = x(r.outsideRate) - 14;
    if (lx > L + 30) s += `<text x="${lx}" y="${cy + 5}" text-anchor="end" font-size="13" fill="${C.muted}">${pct(r.outsideRate)}</text>`;
    else s += `<text x="${x(r.outsideRate) + 14}" y="${cy - 9}" font-size="13" fill="${C.muted}">${pct(r.outsideRate)}</text>`;
    s += `<text x="${x(r.insiderRate) + 14}" y="${cy + 5}" font-size="13" fill="${C.muted}">${pct(r.insiderRate)}</text>`;
  });
  return page(
    `Insiders get their pull requests in. Outsiders often don't.`,
    `Across ${summary.insiderGap.n} repos with enough PRs from both groups, the median repo accepted ${pct(summary.insiderGap.medianInsiderRate)} of insiders' PRs and ${pct(summary.insiderGap.medianOutsideRate)} of outsiders'. The 15 largest gaps:`,
    `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${s}</svg>`,
    `Share of decided PRs accepted. Repos need at least 8 decided PRs from insiders to appear.`,
  );
}

// 3. AI rules vs AI agent files. Rule counts come from the hand-checked ai-rules.csv.
function aiChart() {
  const a = summary.ai;
  const cats = readFileSync(join(outDir, 'ai-rules.csv'), 'utf8')
    .trim()
    .split('\n')
    .slice(1)
    .map((line) => line.split(',')[1]);
  const n = (c) => cats.filter((x) => x === c).length;
  const rows = [
    ['Ship instruction files for AI coding agents', 'AGENTS.md, CLAUDE.md or copilot-instructions.md', a.agentFiles],
    ['Have written rules for AI-assisted contributions', 'in CONTRIBUTING files, PR templates or an AI policy', cats.length],
    ['Require contributors to disclose AI use', 'a PR checkbox, label, trailer or written note', n('disclosure')],
    ['Ban AI-written contributions', 'outright, or except in narrow cases', n('ban')],
  ];
  const rowH = 74, T = 6, L = 450, W = 1096;
  const H = T + rows.length * rowH;
  const pw = W - L - 70;
  let s = '';
  rows.forEach(([label, hint, v], i) => {
    const y = T + i * rowH;
    s += `<text x="0" y="${y + 24}" font-size="17" font-weight="550" fill="${C.text}">${esc(label)}</text>`;
    s += `<text x="0" y="${y + 47}" font-size="14" fill="${C.muted}">${esc(hint)}</text>`;
    s += `<rect x="${L}" y="${y + 12}" width="${pw}" height="30" rx="4" fill="${C.grid}" opacity="0.6"/>`;
    s += hbar(L, y + 12, (v / summary.n) * pw, 30, C.s1);
    s += `<text x="${L + pw + 14}" y="${y + 33}" font-size="17" font-weight="650" fill="${C.text}">${v}</text>`;
  });
  return page(
    `Projects write instructions for AI agents faster than rules for AI-written PRs`,
    `${a.agentFiles} of ${summary.n} repositories ship files telling AI coding agents how to work on the code. ${cats.length} have written rules for contributors using AI, and ${n('disclosure')} require them to disclose it.`,
    `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${s}</svg>`,
    `Counts out of ${summary.n}. AI rules were read and categorised by hand from CONTRIBUTING files, PR templates and AI policy files on the default branch.`,
  );
}

// 4. What happened to "good first issues".
function issuesChart() {
  const f = summary.friendly;
  const parts = [
    ['Still available', f.available, C.s1],
    ['Already has an open PR', f.withPr, C.s2],
    ['Claimed in the comments', f.claimed, C.s3],
  ];
  const total = parts.reduce((t, p) => t + p[1], 0);
  const W = 1096, H = 150, barY = 46, barH = 48;
  let s = '';
  let lx = 0;
  parts.forEach(([label, v, color], i) => {
    s += `<rect x="${lx}" y="6" width="14" height="14" rx="3" fill="${color}"/><text x="${lx + 22}" y="18" font-size="15" fill="${C.text}">${esc(label)} · ${v}</text>`;
    lx += [220, 290, 280][i];
  });
  let x = 0;
  parts.forEach(([, v, color], i) => {
    const w = (v / total) * W;
    const gap = i < parts.length - 1 ? 2 : 0;
    const r = 4;
    const left = i === 0, right = i === parts.length - 1;
    const x2 = x + w - gap;
    s += `<path d="M${x + (left ? r : 0)},${barY} H${x2 - (right ? r : 0)} ${right ? `Q${x2},${barY} ${x2},${barY + r} V${barY + barH - r} Q${x2},${barY + barH} ${x2 - r},${barY + barH}` : `V${barY + barH}`} H${x + (left ? r : 0)} ${left ? `Q${x},${barY + barH} ${x},${barY + barH - r} V${barY + r} Q${x},${barY} ${x + r},${barY}` : `V${barY}`} Z" fill="${color}"/>`;
    if (w > 70) s += `<text x="${x + w / 2}" y="${barY + barH + 26}" text-anchor="middle" font-size="15" font-weight="600" fill="${C.text}">${v} (${pct(v / total)})</text>`;
    x += w;
  });
  return page(
    `About half of "good first issues" are already taken`,
    `Of ${total} open, unassigned issues labelled for newcomers that we checked, ${f.withPr + f.claimed} already had a pull request or someone saying they're on it.`,
    `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${s}</svg>`,
    `${f.reposWithLabel} of ${summary.n} repos use a newcomer label (good first issue, help wanted, etc.); ${f.reposWithOpen} had open ones. Up to 25 per repo checked for linked PRs and claim comments.`,
  );
}

const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find(existsSync);
const browser = await chromium.launch({ executablePath: exe, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 2 });
const p = await ctx.newPage();
for (const [name, html] of [
  ['1-acceptance', histogram()],
  ['2-insiders-vs-outsiders', dumbbell()],
  ['3-ai-rules', aiChart()],
  ['4-good-first-issues', issuesChart()],
]) {
  await p.setContent(html, { waitUntil: 'load' });
  await p.evaluate(() => document.fonts.ready);
  await p.locator('.card').screenshot({ path: join(chartDir, `${name}.png`) });
  console.log('wrote', join(chartDir, `${name}.png`));
}
await browser.close();
