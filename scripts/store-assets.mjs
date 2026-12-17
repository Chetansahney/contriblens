// Renders Chrome Web Store assets into store/:
//   screenshot-1..3.png (1280x800) and promo-small.png (440x280).
// Needs a built dist/ and .tmp/full-report.json from
//   npm run live -- --json numpy/numpy > .tmp/full-report.json
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const chrome = process.argv[2] ?? ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find((p) => existsSync(p));
const report = JSON.parse(readFileSync('.tmp/full-report.json', 'utf8'));
mkdirSync('store', { recursive: true });

const profile = mkdtempSync(join(tmpdir(), 'cl-store-'));
const ctx = await chromium.launchPersistentContext(profile, {
  executablePath: chrome,
  headless: true,
  ignoreDefaultArgs: ['--disable-extensions'],
  args: ['--enable-unsafe-extension-debugging'],
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 1,
});
try {
  const cdp = await ctx.browser().newBrowserCDPSession();
  const { id } = await cdp.send('Extensions.loadUnpacked', { path: resolve('dist') });
  const opts = await ctx.newPage();
  await opts.goto(`chrome-extension://${id}/options.html`);
  await opts.waitForSelector('#status:not(:empty)');
  await opts.evaluate(() => document.fonts.ready);

  // 3: settings page
  await opts.screenshot({ path: 'store/screenshot-3.png' });

  // Seed a real report (fetched earlier) so the panel renders in token mode without a token.
  const key = `report:${report.repo}`.toLowerCase();
  await opts.evaluate(
    async ({ key, report }) => chrome.storage.local.set({ token: 'store-asset-placeholder', panelMinimised: false, [key]: { at: Date.now(), report } }),
    { key, report },
  );

  const page = await ctx.newPage();
  for (const [scheme, file] of [
    ['light', 'store/screenshot-1.png'],
    ['dark', 'store/screenshot-2.png'],
  ]) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(`https://github.com/${report.repo}`, { waitUntil: 'domcontentloaded' });
    await page.locator('contriblens-root .verdict').waitFor({ timeout: 20000 });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: file });
  }
  await opts.evaluate(() => chrome.storage.local.remove('token'));

  // Small promo tile (required by the store).
  const tile = await ctx.newPage();
  await tile.setViewportSize({ width: 440, height: 280 });
  const font = readFileSync('dist/fonts/inter.woff2').toString('base64');
  await tile.setContent(`<!doctype html><html><head><style>
    @font-face { font-family: Inter; src: url(data:font/woff2;base64,${font}) format('woff2'); font-weight: 100 900; }
    * { box-sizing: border-box; margin: 0; }
    body { width: 440px; height: 280px; background: #09090b; color: #fafafa; font-family: Inter, sans-serif;
      display: flex; flex-direction: column; justify-content: center; padding: 0 36px; gap: 14px;
      background-image: radial-gradient(circle at 85% 20%, rgba(37,99,235,.35), transparent 55%); }
    .brand { display: flex; align-items: center; gap: 12px; }
    h1 { font-size: 30px; font-weight: 650; letter-spacing: -0.02em; }
    p { color: #a1a1aa; font-size: 15px; line-height: 1.5; max-width: 320px; }
    .stats { display: flex; gap: 8px; margin-top: 4px; }
    .stats span { font-size: 12px; border: 1px solid #27272a; border-radius: 999px; padding: 3px 10px; color: #d4d4d8; }
  </style></head><body>
    <div class="brand"><svg width="40" height="40" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#2563eb"/><circle cx="14" cy="14" r="6.5" fill="none" stroke="#fff" stroke-width="2.4"/><path d="M19 19l5 5" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/></svg><h1>ContribLens</h1></div>
    <p>Know if a GitHub repo is worth contributing to — before you open a PR.</p>
    <div class="stats"><span>Acceptance rate</span><span>Reply time</span><span>AI rules</span></div>
  </body></html>`);
  await tile.evaluate(() => document.fonts.ready);
  await tile.screenshot({ path: 'store/promo-small.png' });
  console.log('Wrote store/screenshot-1..3.png and store/promo-small.png');
} finally {
  await ctx.close();
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {}
}
