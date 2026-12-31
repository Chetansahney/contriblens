# ContribLens

**[Install from the Chrome Web Store](https://chromewebstore.google.com/detail/contriblens/dgihipiigmbofejjnkjljcejpcneadnm)**

**Is contributing to this GitHub repo worth your time?** ContribLens adds a panel to every GitHub repository page that answers that question from the repo's real history:

- **Outside PRs accepted:** the share of recently closed PRs from non-members that landed, with a 95% confidence range.
- **First human reply:** the median time until someone other than the author comments, reviews or merges the PR. Bots are ignored.
- **Time to merge**, **active maintainers** (last 90 days), and outside PRs that have **waited over a week with no reply**.
- **Contribution rules:** AI-use policy (not accepted, disclosure required, allowed with limits, welcome, mentioned or none), CLA/sign-off and "discuss first" norms. Each one is quoted with a link to the exact line in `CONTRIBUTING.md`, the PR template or `AI_POLICY.md`.
- **Newcomer issues:** open, unassigned issues with the repo's own beginner labels, with those that already have an open PR or a recent "I'd like to work on this" claim filtered out.
- An overall **verdict** with the reasons behind it.

![ContribLens panel on the numpy/numpy repository page](store/screenshot-1.png)

### Screenshots

| Panel (light) | Panel (dark) | Without a token |
|---|---|---|
| <img src="docs/panel-light.png" width="260" alt="Panel in light mode"> | <img src="docs/panel-dark.png" width="260" alt="Panel in dark mode"> | <img src="docs/panel-basic.png" width="260" alt="Panel in basic mode without a token"> |

The settings page opens after install and walks you through creating a token:

| Settings (light) | Settings (dark) |
|---|---|
| <img src="docs/settings-light.png" width="400" alt="Settings page in light mode"> | <img src="docs/settings-dark.png" width="400" alt="Settings page in dark mode"> |

## Install

Get it from the [Chrome Web Store](https://chromewebstore.google.com/detail/contriblens/dgihipiigmbofejjnkjljcejpcneadnm). The settings page opens after install, where you can optionally add a GitHub token.

### From source

```powershell
npm install
npm run build
```

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and pick the `dist` folder.
3. The settings page opens. Optionally add a GitHub token (see below).
4. Open any repository, for example `https://github.com/pandas-dev/pandas`.

The panel opens by itself on a repository's home page. On other pages of the repo it shows a small **ContribLens** button in the bottom-right corner. ↻ re-analyses and skips the 6-hour cache.

### Token: optional, recommended

| | Without a token | With a token |
|---|---|---|
| API budget | 60 requests/hour (about 10 repos) | 5,000 requests/hour |
| Acceptance rate, time to merge, rules, newcomer issues | ✓ | ✓ |
| First human reply, active maintainers, waiting PRs | — | ✓ |
| Filters out issues that already have a PR or a claim | — | ✓ |
| Finds each repo's own beginner labels | common names only | ✓ |

Create a [fine-grained token](https://github.com/settings/personal-access-tokens/new) with **Public repositories (read-only)** access and no other permissions, or a classic token with **no scopes**. The token is stored only in `chrome.storage.local` and is sent only to `api.github.com`. There is no server.

## How the numbers are computed

- **Outside contributor:** the PR author's `authorAssociation` is `CONTRIBUTOR`, `FIRST_TIME_CONTRIBUTOR` or `NONE`. `OWNER`, `MEMBER` and `COLLABORATOR` are insiders. Bots (`[bot]` accounts, the GraphQL `Bot` type, and a list of known CI, CLA and merge bots) are excluded everywhere.
- **Accepted:** merged, **or** closed by a commit, **or** labelled `Merged`. Repos that land PRs through a merge bot (PyTorch's `pytorchmergebot`, ghstack) show those PRs as *closed*, so counting only `merged: true` would wrongly report almost nothing accepted.
- **Sample:** recently closed PRs, sorted by last update, fetched 50 at a time until there are 40 from outsiders (at most 200), plus the 50 newest open PRs. Without a token, 100 closed and 50 open PRs over REST.
- **Verdict:** "Welcoming" needs ≥50% outsider acceptance, a median first reply within 3 days, ≥60% of outside PRs answered within a week, no large insider/outsider gap (≥30 points), and a median time to merge under 30 days. "Hard" means <25% acceptance or <35% answered within a week. Fewer than 8 outside PRs gives "Not enough data".
- **Policy finder:** splits `CONTRIBUTING`, PR templates and `AI_POLICY.md` into sentences, keeping each sentence's section heading and line number. It ignores URLs, `e.g.` and code spans when splitting. AI checkboxes in a PR template count as a disclosure requirement. `AGENTS.md`, `CLAUDE.md` and `copilot-instructions.md` are listed but never parsed as rules, because they are written for agents, not contributors.

Known limits: `authorAssociation` reflects the author's status today, so the first-timer merge rate isn't computed. Members who keep their org membership private appear as outside contributors.

## Development

```powershell
npm test
```

```powershell
npm run typecheck
```

```powershell
npm run live -- pytorch/pytorch numpy/numpy
```

```powershell
npm run e2e
```

- `npm test` runs 45 unit tests: acceptance rules, bot filtering, sentence splitting, policy stance, issue claims and label picking.
- `npm run live` builds real reports in the terminal through the `gh` CLI's login. Add `--basic` for the no-token path, or `--json` for the full report.
- `npm run e2e` loads `dist/` into Chrome and checks live GitHub pages: auto-open, minimise and reopen, cache, sub-pages, `/explore`, 404s, token-mode rendering and dark mode. It loads the extension through the DevTools protocol (`Extensions.loadUnpacked`), because branded Chrome ignores `--load-extension` since v137. For the token-mode check, first run `npm run live -- --json numpy/numpy > .tmp/full-report.json`.

```
src/
  core/            platform-free logic (also runs in Node)
    github.ts      GraphQL (token) + REST (no token) fetchers, issue-claim detection
    analyze.ts     metrics, confidence intervals, verdict
    policy.ts      sentence segmentation + AI/CLA/issue-first rule finder
    report.ts      orchestration
  background.ts    service worker: API calls, 6 h cache, token never reaches the page
  content.ts       panel UI (shadow DOM, textContent only — no repo HTML is injected)
  options.ts       token setup
static/            manifest.json, options.html
scripts/           build, icons, live-check, e2e, zip, store-assets
store/             Chrome Web Store screenshots, promo tile and listing text
```

## Publishing to the Chrome Web Store

```powershell
npm run zip
```

This builds the extension and writes `contriblens-<version>.zip` with `manifest.json` at its root. Everything else the store asks for is ready:

- [`store/LISTING.md`](store/LISTING.md): description, category, single-purpose statement, permission justifications and privacy answers to paste in.
- `store/`: 1280×800 screenshots and the 440×280 promo tile.
- [`PRIVACY.md`](PRIVACY.md): the privacy policy URL the store requires.

To publish an update, bump `version` in `static/manifest.json`, run `npm run zip` again, and upload the new zip.

## Roadmap

- Detect CI that is already failing on the default branch.
- Recommend issues based on your own contribution history.
- Show the repo's history over time (acceptance trend, response trend).
- Firefox build (MV3 + `browser_specific_settings`).

## License

[MIT](LICENSE). The bundled Inter font is under the SIL Open Font License 1.1.
