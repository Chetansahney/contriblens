// Content script: shows the ContribLens panel on GitHub repository pages.
import { fmtHours } from './core/analyze';
import type { PolicyQuote, Report } from './core/types';
import type { AnalyzeResponse, Request } from './messages';
import { PANEL_CSS } from './panel-css';

// First path segments that are GitHub pages, not users/orgs.
const RESERVED = new Set(
  'settings orgs organizations marketplace explore topics notifications login logout signup join new sponsors features enterprise enterprises pricing about search apps collections trending codespaces pulls issues dashboard account site security customer-stories readme team events stars watching discussions copilot github-copilot resources solutions contact models sessions users mobile partners premium-support codespaces-ai'.split(
    ' ',
  ),
);

export function repoFromPath(pathname: string): { owner: string; name: string } | null {
  const parts = pathname.split('/').filter(Boolean);
  if (parts.length < 2) return null;
  const [owner, rawName] = parts;
  if (RESERVED.has(owner.toLowerCase())) return null;
  if (!/^[A-Za-z0-9-]+$/.test(owner) || !/^[A-Za-z0-9._-]+$/.test(rawName)) return null;
  return { owner, name: rawName.replace(/\.git$/, '') };
}

// ---------------------------------------------------------------------------
// Font: load the bundled Inter as binary data. A FontFace built from an
// ArrayBuffer is not a network load, so GitHub's font-src CSP can't block it.
// ---------------------------------------------------------------------------
let fontRequested = false;
function loadFont() {
  if (fontRequested) return;
  fontRequested = true;
  fetch(chrome.runtime.getURL('fonts/inter.woff2'))
    .then((r) => r.arrayBuffer())
    .then((buf) => new FontFace('CL Inter', buf, { weight: '100 900' }).load())
    .then((face) => document.fonts.add(face))
    .catch(() => {
      /* fall back to the system font stack */
    });
}

// ---------------------------------------------------------------------------
// Tiny DOM helper. Every piece of text from GitHub goes through textContent.
// ---------------------------------------------------------------------------
type Child = Node | string | null | undefined | false;
function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | ((e: Event) => void) | undefined> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null) continue;
    if (typeof v === 'function') el.addEventListener(k.replace(/^on/, ''), v);
    else el.setAttribute(k, v);
  }
  for (const c of children) if (c != null && c !== false) el.append(typeof c === 'string' ? document.createTextNode(c) : c);
  return el;
}
const ext = (href: string, attrs: Record<string, string> = {}, ...children: Child[]) =>
  h('a', { href, target: '_blank', rel: 'noopener noreferrer', ...attrs }, ...children);

/** Static, trusted SVG markup only — never repo data. */
function svg(markup: string, cls = 'mark') {
  const s = h('span', { class: cls, 'aria-hidden': 'true' });
  s.innerHTML = markup;
  return s;
}
const ICONS = {
  logo: `<svg width="22" height="22" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#2563eb"/><circle cx="14" cy="14" r="6.5" fill="none" stroke="#fff" stroke-width="2.6"/><path d="M19 19l5 5" stroke="#fff" stroke-width="2.8" stroke-linecap="round"/></svg>`,
  refresh: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>`,
  settings: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/></svg>`,
  minimise: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 12h14"/></svg>`,
};

const pct = (x: number | null) => (x == null ? '—' : `${Math.round(x * 100)}%`);
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
function ago(ms: number) {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  return `${Math.round(m / 60)}h ago`;
}

// ---------------------------------------------------------------------------
// Panel
// ---------------------------------------------------------------------------
class Panel {
  host: HTMLElement;
  root: ShadowRoot;
  body!: HTMLElement;
  card!: HTMLElement;
  pill!: HTMLButtonElement;
  repoLabel!: HTMLElement;
  repo: { owner: string; name: string } | null = null;
  open = false;
  loadedFor: string | null = null;
  seq = 0;

  constructor() {
    this.host = document.createElement('contriblens-root');
    this.host.style.all = 'initial';
    this.root = this.host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = PANEL_CSS;
    this.root.append(style);
    this.build();
  }

  mount() {
    loadFont();
    if (!this.host.isConnected) document.documentElement.append(this.host);
  }
  unmount() {
    this.host.remove();
  }

  build() {
    this.pill = h('button', { class: 'pill', title: 'Open ContribLens', onclick: () => this.setOpen(true, true) }, svg(ICONS.logo), 'ContribLens') as HTMLButtonElement;
    this.body = h('div', { class: 'body' });
    this.repoLabel = h('span', { class: 'repo' });
    const iconBtn = (title: string, icon: string, onclick: () => void) => h('button', { class: 'icon', title, 'aria-label': title, onclick }, svg(icon));
    this.card = h(
      'section',
      { class: 'card', role: 'complementary', 'aria-label': 'ContribLens' },
      h(
        'header',
        {},
        h('div', { class: 'title' }, svg(ICONS.logo), h('div', { class: 'title-text' }, h('strong', {}, 'ContribLens'), this.repoLabel)),
        h(
          'div',
          { class: 'actions' },
          iconBtn('Re-analyse (skip cache)', ICONS.refresh, () => this.load(true)),
          iconBtn('Settings', ICONS.settings, () => send({ type: 'openOptions' })),
          iconBtn('Minimise', ICONS.minimise, () => this.setOpen(false, true)),
        ),
      ),
      this.body,
    );
    this.root.append(this.pill, this.card);
  }

  applyTheme() {
    const bg = getComputedStyle(document.body).backgroundColor;
    const m = bg.match(/\d+(\.\d+)?/g);
    const dark = m ? (0.299 * +m[0] + 0.587 * +m[1] + 0.114 * +m[2]) / 255 < 0.5 : matchMedia('(prefers-color-scheme: dark)').matches;
    this.host.setAttribute('data-theme', dark ? 'dark' : 'light');
  }

  setOpen(open: boolean, userAction = false) {
    this.open = open;
    this.card.classList.toggle('hidden', !open);
    this.pill.classList.toggle('hidden', open);
    if (userAction) chrome.storage.local.set({ panelMinimised: !open });
    if (open) this.load(false);
  }

  async show(repo: { owner: string; name: string }, autoOpen: boolean) {
    const id = `${repo.owner}/${repo.name}`.toLowerCase();
    const changed = this.loadedFor !== id;
    this.repo = repo;
    this.repoLabel.textContent = `${repo.owner}/${repo.name}`;
    if (changed) this.loadedFor = null;
    this.mount();
    this.applyTheme();
    if (this.open) {
      // Already open: keep it open and follow the user to the new repo.
      if (changed) this.load(false);
      return;
    }
    const { panelMinimised } = await chrome.storage.local.get('panelMinimised');
    this.setOpen(autoOpen && !panelMinimised);
  }

  async load(force: boolean) {
    if (!this.repo || !this.open) return;
    const id = `${this.repo.owner}/${this.repo.name}`.toLowerCase();
    if (!force && this.loadedFor === id) return;
    this.loadedFor = id;
    const mySeq = ++this.seq;
    this.renderLoading();
    let res: AnalyzeResponse | undefined;
    try {
      res = await send<AnalyzeResponse>({ type: 'analyze', owner: this.repo.owner, name: this.repo.name, force });
    } catch {
      res = { ok: false, hasToken: false, error: { kind: 'other', message: 'The extension was updated. Reload this page.' } };
    }
    if (mySeq !== this.seq) return; // a newer request superseded this one
    if (!res) return;
    if (res.ok) this.renderReport(res.report, res.cachedAt, res.fromCache);
    else {
      this.loadedFor = null;
      this.renderError(res.error, res.hasToken);
    }
  }

  renderLoading() {
    this.body.replaceChildren(
      h('div', { class: 'loading' }, h('div', { class: 'spinner' }), h('strong', {}, 'Analysing repository'), h('div', { class: 'small' }, 'Reading recent pull requests, guidelines and issues.')),
    );
  }

  renderError(err: { kind: string; message: string; resetAt?: string }, hasToken: boolean) {
    const msgs: Record<string, string> = {
      notfound: hasToken ? "Can't read this repository. If it's private, your token needs access to it." : "Can't read this repository. Private repositories need a token with access.",
      rate: `GitHub's rate limit was reached${err.resetAt ? `; it resets at ${new Date(err.resetAt).toLocaleTimeString()}` : ''}.${hasToken ? '' : ' A token raises the limit from 60 to 5,000 requests an hour.'}`,
      auth: 'GitHub rejected your token. Update or remove it in the settings.',
      network: "Couldn't reach GitHub. Check your connection and try again.",
    };
    this.body.replaceChildren(
      h(
        'div',
        { class: 'error' },
        h('strong', {}, 'Analysis failed'),
        h('p', {}, msgs[err.kind] ?? err.message),
        h(
          'div',
          { class: 'row' },
          h('button', { class: 'btn primary', onclick: () => this.load(true) }, 'Try again'),
          (!hasToken || err.kind === 'auth') && h('button', { class: 'btn', onclick: () => send({ type: 'openOptions' }) }, hasToken ? 'Open settings' : 'Add a token'),
        ),
      ),
    );
  }

  renderReport(r: Report, cachedAt: number, fromCache: boolean) {
    const full = r.mode === 'full';
    const metric = (label: string, value: string, sub?: string | null, tip?: string) =>
      h('div', { class: 'metric', title: tip }, h('div', { class: 'label' }, label), h('div', { class: 'value' }, value), sub ? h('div', { class: 'sub' }, sub) : null);
    const locked = (label: string) =>
      h(
        'div',
        { class: 'metric locked', title: 'Needs a GitHub token' },
        h('div', { class: 'label' }, label),
        h('div', { class: 'value' }, '—'),
        h('button', { class: 'link', onclick: () => send({ type: 'openOptions' }) }, 'Add token to unlock'),
      );

    const a = r.acceptance;
    const ttm = r.timeToMerge.medianDays;
    const metrics = h(
      'div',
      { class: 'metrics' },
      metric(
        'Outside PRs accepted',
        pct(a.rate),
        a.decided ? `${a.accepted} of ${a.decided}${a.low != null ? ` · likely ${pct(a.low)}–${pct(a.high)}` : ''}` : 'No outside PRs in sample',
        'Share of recently closed PRs from non-members that were merged or landed. The range is a 95% confidence interval.',
      ),
      full && r.firstResponse
        ? metric(
            'First human reply',
            r.firstResponse.medianHours != null ? fmtHours(r.firstResponse.medianHours) : '—',
            r.firstResponse.within7d != null && r.firstResponse.eligible >= 3 ? `${pct(r.firstResponse.within7d)} within a week` : 'Median',
            'Median time from opening an outside PR to the first comment or review by a person other than the author (bots excluded).',
          )
        : locked('First human reply'),
      metric(
        'Time to merge',
        ttm == null ? '—' : ttm < 1 ? fmtHours(ttm * 24) : `${ttm.toFixed(1)} days`,
        r.timeToMerge.n ? `Median of ${r.timeToMerge.n} accepted` : null,
        'Median time from opening to landing, for accepted outside PRs.',
      ),
      full && r.maintainers
        ? metric('Active maintainers', String(r.maintainers.count), 'Active in last 90 days', r.maintainers.logins.length ? r.maintainers.logins.join(', ') : undefined)
        : locked('Active maintainers'),
    );

    const verdict = h(
      'div',
      { class: `verdict ${r.verdict.tone}` },
      h('div', { class: 'vlabel' }, h('span', { class: 'dot' }), r.verdict.label),
      h('ul', {}, ...r.verdict.reasons.map((x) => h('li', {}, x))),
    );

    const sections: Child[] = [verdict, metrics];

    if (r.waiting && r.waiting.eligible >= 3) {
      sections.push(
        h(
          'div',
          { class: 'note' },
          h('div', {}, `${r.waiting.count} of ${r.waiting.eligible} open outside PRs older than a week have no human reply yet.`),
          ...r.waiting.examples
            .slice(0, 2)
            .map((e) => h('div', { class: 'row-item' }, ext(e.url, { class: 'num' }, `#${e.number}`), h('span', {}, `${e.title} · ${e.ageDays}d`))),
        ),
      );
    }

    sections.push(this.policySection(r), this.issuesSection(r));

    sections.push(
      h(
        'footer',
        {},
        h('div', {}, `Based on ${r.sample.decided} recently closed and ${r.sample.open} open PRs${r.sample.from ? `, opened ${fmtDate(r.sample.from)} – ${fmtDate(r.sample.to!)}` : ''}.`),
        h('div', {}, `${fromCache ? 'Cached' : 'Updated'} ${ago(cachedAt)}${r.rateLimit ? ` · ${r.rateLimit.remaining.toLocaleString()} API calls left this hour` : ''}`),
        ...r.warnings.map((w) => h('div', { class: 'warn' }, w)),
      ),
    );
    this.body.replaceChildren(...(sections.filter(Boolean) as Node[]));
  }

  policySection(r: Report): HTMLElement {
    const p = r.policies;
    const chip: Record<string, [string, string]> = {
      prohibited: ['AI contributions not accepted', 'bad'],
      disclosure: ['AI disclosure required', 'mixed'],
      restricted: ['AI use allowed, with limits', 'mixed'],
      welcome: ['AI-assisted work welcome', 'good'],
      mentioned: ['AI mentioned, no clear rule', 'neutral'],
      none: ['No AI policy found', 'neutral'],
    };
    const [chipText, chipTone] = chip[p.ai.stance];
    const quote = (q: PolicyQuote) => h('div', { class: 'quote' }, h('p', {}, `“${q.text}”`), ext(q.url, { class: 'src' }, `${q.file}:${q.line} ↗`));
    return h(
      'div',
      { class: 'section' },
      h('h3', {}, 'Contribution rules'),
      h(
        'div',
        { class: 'chips' },
        h('span', { class: `chip ${chipTone}` }, chipText),
        p.ai.stance === 'prohibited' && p.ai.disclosure ? h('span', { class: 'chip mixed' }, 'AI disclosure required') : null,
        p.cla.length ? h('span', { class: 'chip' }, 'CLA / sign-off') : null,
        p.issueFirst.length ? h('span', { class: 'chip' }, 'Discuss first') : null,
      ),
      ...p.ai.quotes.map(quote),
      ...p.cla.map(quote),
      ...p.issueFirst.map(quote),
      p.agentFiles.length ? h('div', { class: 'small' }, 'Instructions for AI agents: ', ...p.agentFiles.flatMap((f, i) => [i ? ', ' : '', ext(f.url, {}, f.path)])) : null,
      h('div', { class: 'small' }, p.sources.length ? 'Sources: ' : 'No CONTRIBUTING file or PR template found.', ...p.sources.flatMap((s, i) => [i ? ', ' : '', ext(s.url, {}, s.path)])),
    );
  }

  issuesSection(r: Report): HTMLElement {
    const i = r.issues;
    const head = h('h3', {}, 'Newcomer issues');
    if (!i.labels.length) return h('div', { class: 'section' }, head, h('div', { class: 'small' }, 'This repo has no “good first issue”-style label.'));
    if (!i.total) return h('div', { class: 'section' }, head, h('div', { class: 'small' }, `No open, unassigned issues labelled ${i.labels.map((l) => `“${l}”`).join(', ')}.`));
    const summary = i.verified
      ? `${i.total} open and unassigned. Of the ${i.checked} most recently active, ${i.withOpenPr} already have an open PR and ${i.claimed} were claimed in a comment.`
      : `${i.total} open and unassigned. Add a token to check which already have a PR or a claim.`;
    return h(
      'div',
      { class: 'section' },
      head,
      h('div', { class: 'small' }, summary),
      i.available.length
        ? h(
            'ol',
            { class: 'issues' },
            ...i.available.map((x) =>
              h(
                'li',
                {},
                ext(x.url, { class: 'num' }, `#${x.number}`),
                h('div', {}, ext(x.url, { class: 'issue-title' }, x.title), h('span', { class: 'issue-meta' }, `${x.comments} comment${x.comments === 1 ? '' : 's'}`)),
              ),
            ),
          )
        : h('div', { class: 'small' }, 'Every checked issue is already taken.'),
    );
  }
}

function send<T = unknown>(msg: Request): Promise<T> {
  return chrome.runtime.sendMessage(msg) as Promise<T>;
}

// ---------------------------------------------------------------------------
// GitHub is a single-page app, so watch the URL instead of relying on page loads.
// ---------------------------------------------------------------------------
const panel = new Panel();
let lastPath = '';

function route() {
  const key = location.pathname + '|' + document.title;
  if (key === lastPath) return;
  lastPath = key;
  const repo = repoFromPath(location.pathname);
  // GitHub's 404 page lives at any URL; there is no repo behind it.
  const notFound = /^Page not found/i.test(document.title) || !!document.querySelector('meta[name="octolytics-dimension-request_status"][content="404"]');
  if (!repo || notFound) {
    panel.unmount();
    return;
  }
  // Open automatically on a repo's home page; elsewhere just show the button.
  const isHome = location.pathname.split('/').filter(Boolean).length === 2;
  panel.show(repo, isHome);
}

route();
setInterval(route, 700);
document.addEventListener('turbo:load', route);
window.addEventListener('popstate', route);
