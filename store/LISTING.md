# Chrome Web Store listing

Copy these into the developer dashboard. Assets are in this folder.

## Package

- Upload: `contriblens-<version>.zip`, built with `npm run zip`.
- To publish an update, bump `version` in `static/manifest.json` (for example `0.1.1`), run `npm run zip` again, and upload the new zip on the **Package** tab.

## Store listing tab

**Name:** ContribLens (taken from the manifest)

**Summary:** taken from the manifest `description`:
> Is contributing to this GitHub repo worth your time? Acceptance rates, reply times, AI/contribution rules and untaken issues.

**Description:**

```
Before you spend a weekend on a pull request, find out whether it's likely to be looked at.

ContribLens adds a small panel to every GitHub repository page, built from the repository's own recent history:

• Outside PRs accepted: the share of recent pull requests from non-members that were merged, with a confidence range. Repositories that land PRs through merge bots (such as PyTorch) are counted correctly.
• First human reply: how long outside contributors usually wait for a person (not a bot) to respond.
• Time to merge and active maintainers over the last 90 days.
• Outside PRs that have waited more than a week without a reply.
• Contribution rules: AI-use restrictions, AI disclosure requirements, CLA or sign-off, and "discuss first" norms, each quoted with a link to the exact line in CONTRIBUTING, the PR template or AI_POLICY.
• Newcomer issues that nobody has picked up yet, skipping ones that already have an open PR or a recent "I'd like to work on this" comment.
• An overall verdict with the reasons behind it.

Works without setup. Add a free, read-only GitHub token for reply times, maintainer activity and claimed-issue checks (the settings page walks you through it).

Private by design: no server, no analytics. Your token stays in your browser and is sent only to api.github.com.

Open source: https://github.com/Chetansahney/contriblens
```

**Category:** Developer Tools

**Language:** English

**Graphic assets:**

| Field | File |
|---|---|
| Store icon (128×128) | `dist/icons/icon128.png` |
| Screenshots (1280×800) | `store/screenshot-1.png`, `store/screenshot-2.png`, `store/screenshot-3.png` |
| Small promo tile (440×280) | `store/promo-small.png` |
| Edge Add-ons logo (300×300) | `store/edge-logo-300.png` |

Regenerate the screenshots with `npm run store-assets`, after `npm run live -- --json numpy/numpy > .tmp/full-report.json`.

**Official URL:** none. **Homepage URL:** https://github.com/Chetansahney/contriblens. **Support URL:** https://github.com/Chetansahney/contriblens/issues

## Privacy practices tab

**Single purpose:**

```
Shows contribution statistics and contribution rules for the GitHub repository the user is viewing, so they can judge whether contributing to it is worthwhile.
```

**Permission justifications:**

| Permission | Justification |
|---|---|
| `storage` | Stores the user's optional GitHub token and caches computed repository reports for 6 hours so revisiting a repository doesn't repeat API requests. |
| Host permission `https://api.github.com/*` | Fetches public pull request, contribution guideline and issue data for the repository being viewed, from GitHub's official API. |
| Content script on `https://github.com/*` | Displays the statistics panel on GitHub repository pages and reads the page address to identify which repository is open. |

**Remote code:** No, I am not using remote code. All JavaScript is bundled in the package.

**Data usage.** Tick only **Authentication information**: the optional GitHub token, stored locally and sent only to api.github.com. Then tick all three certifications:
- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

**Privacy policy URL:** https://github.com/Chetansahney/contriblens/blob/main/PRIVACY.md

## Distribution tab

- Visibility: **Public** (or **Unlisted** for a soft launch, where only people with the link can install it).
- Regions: all regions.
- Pricing: free.
