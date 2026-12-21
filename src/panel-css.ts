// Styles live inside the panel's shadow root, so GitHub's CSS can't leak in or out.
export const PANEL_CSS = `
:host {
  --surface: #ffffff; --fg: #09090b; --fg-2: #3f3f46; --muted: #71717a; --faint: #a1a1aa;
  --border: #e4e4e7; --hair: #f4f4f5; --hover: #f4f4f5; --accent: #2563eb;
  --good: #16a34a; --mixed: #ca8a04; --bad: #dc2626; --neutral: #a1a1aa;
  --shadow: 0 1px 2px rgba(0,0,0,.04), 0 12px 32px -8px rgba(0,0,0,.14);
  all: initial;
}
:host([data-theme="dark"]) {
  --surface: #111113; --fg: #fafafa; --fg-2: #d4d4d8; --muted: #a1a1aa; --faint: #71717a;
  --border: #27272a; --hair: #1c1c1f; --hover: #1f1f23; --accent: #60a5fa;
  --good: #4ade80; --mixed: #facc15; --bad: #f87171; --neutral: #71717a;
  --shadow: 0 1px 2px rgba(0,0,0,.4), 0 16px 40px -8px rgba(0,0,0,.7);
}
* { box-sizing: border-box; }
.hidden { display: none !important; }
.pill, .card {
  position: fixed; right: 20px; bottom: 20px; z-index: 2147483000;
  font: 13px/1.5 "CL Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  font-feature-settings: "cv11", "ss01"; -webkit-font-smoothing: antialiased;
  color: var(--fg);
}
.mark { display: inline-flex; flex: none; }

/* Collapsed button */
.pill {
  display: inline-flex; align-items: center; gap: 8px; height: 34px; padding: 0 14px 0 8px; border-radius: 999px;
  background: var(--surface); border: 1px solid var(--border); box-shadow: var(--shadow);
  cursor: pointer; font-weight: 500; font-size: 13px; transition: border-color .15s, transform .15s;
}
.pill:hover { border-color: var(--faint); transform: translateY(-1px); }

/* Panel */
.card {
  width: min(384px, calc(100vw - 40px)); max-height: calc(100vh - 100px); display: flex; flex-direction: column;
  background: var(--surface); border: 1px solid var(--border); border-radius: 14px; box-shadow: var(--shadow); overflow: hidden;
}
header { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 12px 10px 12px 16px; border-bottom: 1px solid var(--border); }
.title { display: flex; align-items: center; gap: 10px; min-width: 0; }
.title-text { display: flex; flex-direction: column; min-width: 0; line-height: 1.25; }
.title-text strong { font-weight: 600; font-size: 13px; letter-spacing: -0.01em; }
.repo { color: var(--muted); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.actions { display: flex; gap: 2px; flex: none; }
button { font: inherit; color: inherit; }
.icon {
  width: 30px; height: 30px; display: grid; place-items: center; border-radius: 8px; border: 0;
  background: transparent; cursor: pointer; color: var(--muted); transition: background .15s, color .15s;
}
.icon:hover { background: var(--hover); color: var(--fg); }
.icon:focus-visible, .pill:focus-visible, .btn:focus-visible, .link:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

.body { overflow-y: auto; padding: 16px; display: flex; flex-direction: column; gap: 20px; scrollbar-width: thin; }
/* Children with overflow:hidden would otherwise shrink to nothing in the scrolling column. */
.body > *, .section > * { flex-shrink: 0; }
a { color: var(--fg); text-decoration: none; }
a:hover { color: var(--accent); }
.muted { color: var(--muted); }
.small { font-size: 12px; color: var(--muted); }
.small a { color: var(--fg-2); text-decoration: underline; text-decoration-color: var(--border); text-underline-offset: 2px; }

/* Verdict */
.verdict { display: flex; flex-direction: column; gap: 6px; }
.vlabel { display: flex; align-items: center; gap: 8px; font-size: 15px; font-weight: 600; letter-spacing: -0.015em; }
.dot { width: 8px; height: 8px; border-radius: 50%; background: var(--neutral); flex: none; }
.good .dot { background: var(--good); box-shadow: 0 0 0 3px color-mix(in srgb, var(--good) 20%, transparent); }
.mixed .dot { background: var(--mixed); box-shadow: 0 0 0 3px color-mix(in srgb, var(--mixed) 20%, transparent); }
.bad .dot { background: var(--bad); box-shadow: 0 0 0 3px color-mix(in srgb, var(--bad) 20%, transparent); }
.verdict ul { margin: 0; padding: 0 0 0 16px; list-style: none; color: var(--fg-2); font-size: 12.5px; display: grid; gap: 3px; }
.verdict li { position: relative; }
.verdict li::before { content: ""; position: absolute; left: -12px; top: .7em; width: 4px; height: 1px; background: var(--faint); }

/* Metrics: one box, hairline dividers */
.metrics { display: grid; grid-template-columns: 1fr 1fr; border: 1px solid var(--border); border-radius: 10px; overflow: hidden; }
.metric { padding: 12px 14px; min-width: 0; }
.metric:nth-child(odd) { border-right: 1px solid var(--border); }
.metric:nth-child(n+3) { border-top: 1px solid var(--border); }
.metric .label { font-size: 12px; color: var(--muted); }
.metric .value { font-size: 22px; font-weight: 600; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; margin-top: 2px; line-height: 1.2; }
.metric .sub { font-size: 11.5px; color: var(--muted); margin-top: 2px; }
.metric.locked .value { color: var(--faint); }
.link { border: 0; background: none; padding: 0; color: var(--accent); cursor: pointer; font-size: 11.5px; font-weight: 500; margin-top: 2px; }
.link:hover { text-decoration: underline; }

.note { font-size: 12.5px; color: var(--fg-2); display: flex; flex-direction: column; gap: 6px; }
.note .row-item { display: flex; gap: 8px; font-size: 12px; color: var(--muted); min-width: 0; }
.note .row-item span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* Sections */
.section { display: flex; flex-direction: column; gap: 10px; }
.section h3 { margin: 0; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .07em; color: var(--muted); }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip {
  display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 500; height: 24px; padding: 0 10px;
  border-radius: 999px; border: 1px solid var(--border); color: var(--fg-2);
}
.chip::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: var(--neutral); }
.chip.bad::before { background: var(--bad); }
.chip.mixed::before { background: var(--mixed); }
.chip.good::before { background: var(--good); }
.quote { display: flex; flex-direction: column; gap: 4px; padding-left: 12px; border-left: 2px solid var(--border); }
.quote p { margin: 0; font-size: 12.5px; color: var(--fg-2); line-height: 1.55; }
.src { font: 11px ui-monospace, "SF Mono", "Cascadia Mono", Consolas, monospace; color: var(--muted) !important; }
.src:hover { color: var(--accent) !important; }

.issues { margin: 0; padding: 0; list-style: none; border: 1px solid var(--border); border-radius: 10px; overflow: hidden; }
.issues li { display: grid; grid-template-columns: auto 1fr; gap: 10px; padding: 9px 12px; font-size: 12.5px; }
.issues li + li { border-top: 1px solid var(--border); }
.issues li:hover { background: var(--hover); }
.num { font: 11.5px ui-monospace, "SF Mono", "Cascadia Mono", Consolas, monospace; color: var(--muted) !important; padding-top: 1px; }
.issue-title { min-width: 0; color: var(--fg); }
.issue-title:hover { color: var(--accent); }
.issue-meta { display: block; font-size: 11.5px; color: var(--muted); }

footer { font-size: 11.5px; color: var(--muted); border-top: 1px solid var(--border); padding-top: 12px; display: flex; flex-direction: column; gap: 3px; }
.warn { color: var(--fg-2); display: flex; gap: 6px; }
.warn::before { content: "!"; flex: none; width: 14px; height: 14px; border-radius: 50%; border: 1px solid var(--border); font-size: 9px; font-weight: 700; display: grid; place-items: center; margin-top: 1px; color: var(--muted); }

/* States */
.loading { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 40px 8px; text-align: center; }
.loading strong { font-weight: 500; }
.spinner { width: 18px; height: 18px; border: 2px solid var(--border); border-top-color: var(--fg); border-radius: 50%; animation: spin .7s linear infinite; margin-bottom: 4px; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spinner { animation-duration: 3s; } .pill:hover { transform: none; } }
.error { display: flex; flex-direction: column; gap: 6px; padding: 8px 0; }
.error strong { font-weight: 600; font-size: 14px; }
.error p { margin: 0 0 8px; color: var(--fg-2); }
.row { display: flex; gap: 8px; }
.btn { height: 32px; padding: 0 14px; border-radius: 8px; border: 1px solid var(--border); background: transparent; cursor: pointer; font-weight: 500; font-size: 12.5px; }
.btn:hover { background: var(--hover); }
.btn.primary { background: var(--fg); color: var(--surface); border-color: var(--fg); }
.btn.primary:hover { opacity: .88; }
`;
