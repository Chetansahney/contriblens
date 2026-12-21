# Outside contributions to the 100 most-starred software repos (December 2026)

Data behind the write-up in [POST.md](POST.md). Collected on 20 December 2026 with ContribLens's own analysis code, through the GitHub GraphQL API.

## Files

| File | What it is |
|---|---|
| `data.csv` / `data.json` | One row per repository: acceptance for outsiders and insiders, reply times, waiting PRs, AI and contribution rules, newcomer issues |
| `ai-rules.csv` | The 46 repos with written rules on AI-assisted contributions, categorised by hand (`ban`, `disclosure`, `limits`, `welcome`), with the quoted rule and a link to its source line |
| `all-candidates.json` | All 249 candidates, including the ones left out and why (`kind`) |
| `summary.json` | The headline numbers used in the post |
| `charts/` | The four charts |

## Reproduce

```powershell
gh search repos "stars:>40000" --sort stars --order desc --limit 250 --json fullName,language,isArchived,stargazersCount,description > .tmp/survey/candidates.json
```

```powershell
node scripts/survey.mjs .tmp/survey/candidates.json .tmp/survey/raw
```

```powershell
node scripts/survey-summary.mjs .tmp/survey/raw research/2026-12-top-100
```

```powershell
node scripts/survey-charts.mjs research/2026-12-top-100
```

The survey uses the `gh` CLI's login, so your token stays inside `gh`. It takes about 20 minutes at three repos at a time. `ai-rules.csv` was written by hand and isn't regenerated.

## Method and limits

See "How I measured this" at the end of [POST.md](POST.md). The biggest caveat: GitHub reports staff with private org membership as `CONTRIBUTOR`, so they're counted as outsiders.
