// End-to-end check: loads dist/ into Chromium and opens real GitHub pages.
//   node scripts/e2e.mjs [path-to-chromium]   (defaults to Playwright's Chromium, or $CHROMIUM)
// Optional: .tmp/full-report.json (from `npm run live -- --json numpy/numpy`) to
// also check how a token-mode report renders.
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

function findChromium() {
  if (process.argv[2]) return process.argv[2];
  if (process.env.CHROMIUM) return process.env.CHROMIUM;
  const installed = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
  ].find((p) => existsSync(p));
  if (installed) return installed;
  const base = process.platform === 'win32' ? join(homedir(), 'AppData/Local/ms-playwright') : process.platform === 'darwin' ? join(homedir(), 'Library/Caches/ms-playwright') : join(homedir(), '.cache/ms-playwright');
  const dir = readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort().pop();
  if (!dir) throw new Error('No Playwright Chromium found; pass a path to a Chromium build.');
  const sub = readdirSync(join(base, dir)).find((d) => d.startsWith('chrome-'));
  const exe = process.platform === 'win32' ? 'chrome.exe' : process.platform === 'darwin' ? 'Chromium.app/Contents/MacOS/Chromium' : 'chrome';
  return join(base, dir, sub, exe);
}

const out = '.tmp/e2e';
mkdirSync(out, { recursive: true });
const ext = resolve('dist');
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

// Keep the profile path short: Chrome's LevelDB storage breaks past Windows' 260-char path limit.
const profile = mkdtempSync(join(tmpdir(), 'cl-e2e-'));
const ctx = await chromium.launchPersistentContext(profile, {
  executablePath: findChromium(),
  headless: true,
  ignoreDefaultArgs: ['--disable-extensions'],
  // Branded Chrome ignores --load-extension since v137, so load it over the
  // DevTools protocol instead (works for Chromium too).
  args: ['--enable-unsafe-extension-debugging'],
  viewport: { width: 1360, height: 900 },
});

try {
  const cdp = await ctx.browser().newBrowserCDPSession();
  const { id: extId } = await cdp.send('Extensions.loadUnpacked', { path: ext });
  check('extension loads', !!extId, extId);

  // Extension pages can use chrome.storage directly; use the options page as our handle.
  const optionsPage = await ctx.newPage();
  await optionsPage.goto(`chrome-extension://${extId}/options.html`);
  await optionsPage.waitForSelector('#status:not(:empty)');
  check('options page works', /basic mode/i.test(await optionsPage.locator('#status').innerText()));
  await optionsPage.evaluate(() => document.fonts.ready);
  check('options page uses Inter', await optionsPage.evaluate(() => document.fonts.check('14px "Inter"')));
  check('options page links to store reviews', /chromewebstore\.google\.com\/detail\/contriblens\/[a-p]{32}\/reviews$/.test(await optionsPage.locator('#rate').getAttribute('href')) && (await optionsPage.locator('#rate').isVisible()));
  check('feedback link includes the version', /issues\/new\?.*ContribLens\+v\d/.test(await optionsPage.locator('#feedback').getAttribute('href')));
  const inputBox = await optionsPage.locator('#token').boundingBox();
  const cardBox = await optionsPage.locator('.card').first().boundingBox();
  check('token input stays inside its card', inputBox.x + inputBox.width <= cardBox.x + cardBox.width);
  await optionsPage.screenshot({ path: `${out}/options.png`, fullPage: true });
  await optionsPage.emulateMedia({ colorScheme: 'dark' });
  await optionsPage.screenshot({ path: `${out}/options-dark.png`, fullPage: true });
  await optionsPage.emulateMedia({ colorScheme: 'light' });
  const storage = (fn, arg) => optionsPage.evaluate(fn, arg);

  const page = await ctx.newPage();
  const panelText = () => page.locator('contriblens-root .body').innerText();

  // 1. Basic mode (no token) on a live repo home page: panel opens by itself.
  await page.goto('https://github.com/sktime/sktime', { waitUntil: 'domcontentloaded' });
  await page.locator('contriblens-root .verdict, contriblens-root .error').first().waitFor({ timeout: 90000 });
  const basic = await panelText();
  check('basic report renders on repo home', /Outside PRs accepted/i.test(basic), basic.split('\n')[0]);
  check('basic mode locks token-only tiles', /Add token to unlock/.test(basic));
  check('contribution rules section present', /Contribution rules/i.test(basic));
  await page.waitForTimeout(500);
  check('panel font (Inter) loads on github.com despite CSP', await page.evaluate(() => document.fonts.check('13px "CL Inter"')));
  await page.locator('contriblens-root .card').screenshot({ path: `${out}/basic-sktime.png` });

  // 2. Minimise → pill; reopening shows the report instantly, and a page reload is served from cache.
  await page.locator('contriblens-root button[title="Minimise"]').click();
  check('minimise shows the pill', await page.locator('contriblens-root .pill').isVisible());
  await page.locator('contriblens-root .pill').click();
  check('reopen shows the report instantly', await page.locator('contriblens-root .verdict').isVisible());
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('contriblens-root .verdict').waitFor({ timeout: 10000 });
  check('reload is served from cache', /Cached/.test(await panelText()));

  // 3. Sub-pages show only the pill (the panel was minimised, then reopened → stays open).
  await page.locator('contriblens-root button[title="Minimise"]').click();
  await page.goto('https://github.com/pandas-dev/pandas/issues', { waitUntil: 'domcontentloaded' });
  await page.locator('contriblens-root .pill').waitFor({ timeout: 15000 });
  check('sub-page shows only the pill', !(await page.locator('contriblens-root .card').isVisible()));

  // 4. Non-repo pages and 404s show nothing.
  await page.goto('https://github.com/explore', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2000);
  check('no panel on /explore', (await page.locator('contriblens-root').count()) === 0);
  await page.goto('https://github.com/contriblens-e2e-nobody/does-not-exist', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  check('no panel on a 404 page', (await page.locator('contriblens-root').count()) === 0);

  // 5. Token-mode rendering, from a real report fetched by `npm run live -- --json`.
  //    A placeholder token plus a cached report means no API call is made with it.
  if (existsSync('.tmp/full-report.json')) {
    const report = JSON.parse(readFileSync('.tmp/full-report.json', 'utf8'));
    const key = `report:${report.repo}`.toLowerCase();
    await storage(
      async ({ key, report }) => {
        await chrome.storage.local.set({ token: 'e2e-placeholder-not-a-real-token', panelMinimised: false, [key]: { at: Date.now(), report } });
      },
      { key, report },
    );
    await page.goto(`https://github.com/${report.repo}`, { waitUntil: 'domcontentloaded' });
    await page.locator('contriblens-root .verdict').waitFor({ timeout: 15000 });
    const full = await panelText();
    check('full report renders reply time + maintainers', /First human reply/i.test(full) && /Active maintainers/i.test(full) && !/Add token to unlock/.test(full));
    check('metrics grid is visible (not collapsed)', ((await page.locator('contriblens-root .metrics').boundingBox())?.height ?? 0) > 100);
    check('policy quotes link to file lines', (await page.locator('contriblens-root .quote a[href*="#L"]').count()) > 0);
    await page.locator('contriblens-root .card').screenshot({ path: `${out}/full-${report.repo.replace('/', '-')}.png` });

    await page.emulateMedia({ colorScheme: 'dark' });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('contriblens-root .verdict').waitFor({ timeout: 15000 });
    await page.waitForTimeout(800);
    const theme = await page.locator('contriblens-root').getAttribute('data-theme');
    check('follows GitHub dark theme', theme === 'dark', theme ?? 'none');
    await page.locator('contriblens-root .card').screenshot({ path: `${out}/full-dark.png` });
    await storage(() => chrome.storage.local.remove('token'));
  } else {
    console.log('SKIP  token-mode render (no .tmp/full-report.json)');
  }

  console.log(`extension id: ${extId}`);
} catch (e) {
  check('unexpected error', false, e.message);
} finally {
  await ctx.close();
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {}
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed. Screenshots in ${out}/`);
process.exit(failed ? 1 : 0);
