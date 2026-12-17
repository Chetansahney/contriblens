# ContribLens privacy policy

_Last updated: 17 December 2026_

ContribLens is a browser extension that shows contribution statistics on GitHub repository pages. It has no server of its own and does not collect, sell or share personal data.

## What the extension handles

**GitHub personal access token (optional).** If you add one, it is stored only in your browser's extension storage (`chrome.storage.local`) and is sent only to GitHub's API (`api.github.com`) to authenticate requests. It is never sent anywhere else. You can remove it at any time on the settings page.

**The repository you are viewing.** When you open a page on `github.com`, the extension reads the page address to work out which repository it is (for example `pandas-dev/pandas`). It then requests that repository's public data from `api.github.com`: recent pull requests, contribution guidelines and newcomer issues.

**Cached reports.** The statistics computed for each repository are cached in `chrome.storage.local` for up to 6 hours, so revisiting a repository doesn't repeat the requests. You can clear them on the settings page. They are removed when you uninstall the extension.

## What the extension does not do

- It does not send any data to the developer or to any third party other than GitHub.
- It does not use analytics, tracking or advertising.
- It does not read pages outside `github.com`, and on GitHub it reads only the page address.
- It does not load remote code. All code ships inside the extension package.

## GitHub

Requests to `api.github.com` are subject to [GitHub's privacy statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement).

## Contact

Questions or concerns: open an issue at <https://github.com/Chetansahney/contriblens/issues>.
