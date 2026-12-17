// Builds real reports from the command line, without the browser.
//   node scripts/live-check.mjs pytorch/pytorch pandas-dev/pandas   (uses the `gh` CLI's login)
//   node scripts/live-check.mjs --basic sktime/sktime               (no token, REST only)
// Add --json to print the whole report.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const basic = args.includes('--basic');
const asJson = args.includes('--json');
const repos = args.filter((a) => !a.startsWith('--'));
if (!repos.length) repos.push('sktime/sktime');

mkdirSync('.tmp', { recursive: true });
await build({
  entryPoints: ['src/core/node-entry.ts'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: '.tmp/core.mjs',
  logLevel: 'warning',
});
const core = await import(pathToFileURL('.tmp/core.mjs').href + `?t=${Date.now()}`);

// GraphQL via the gh CLI: the token stays inside gh.
const gql = async (query, variables) => {
  writeFileSync('.tmp/gql-body.json', JSON.stringify({ query, variables }));
  let out;
  try {
    out = execFileSync('gh', ['api', 'graphql', '--input', '.tmp/gql-body.json'], { encoding: 'utf8', maxBuffer: 64e6, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    out = e.stdout || '';
    if (!out) throw new core.GitHubError(String(e.stderr || e.message), /50[234]/.test(String(e.stderr)) ? 'network' : 'other');
  }
  return core.unwrapGraphQL(JSON.parse(out));
};

for (const repo of repos) {
  const [owner, name] = repo.split('/');
  const t0 = Date.now();
  try {
    const r = await core.buildReport({ gql: basic ? undefined : gql, rest: core.fetchRest() }, owner, name);
    if (asJson) {
      console.log(JSON.stringify(r, null, 2));
      continue;
    }
    const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`);
    console.log(`\n=== ${r.repo} (${r.mode}, ${Date.now() - t0}ms) ===`);
    console.log(`Verdict: ${r.verdict.label} [${r.verdict.tone}]`);
    r.verdict.reasons.forEach((x) => console.log('  •', x));
    console.log(`Sample: ${r.sample.decided} closed (${r.sample.externalDecided} external), ${r.sample.open} open`);
    console.log(`Acceptance: ${pct(r.acceptance.rate)} (${r.acceptance.accepted}/${r.acceptance.decided}) CI ${pct(r.acceptance.low)}–${pct(r.acceptance.high)}; insiders ${pct(r.insiderAcceptance.rate)} of ${r.insiderAcceptance.decided}`);
    if (r.firstResponse) console.log(`First response median: ${r.firstResponse.medianHours?.toFixed(1)}h; within 7d ${pct(r.firstResponse.within7d)} of ${r.firstResponse.eligible}`);
    console.log(`Time to merge median: ${r.timeToMerge.medianDays?.toFixed(1)} days (n=${r.timeToMerge.n})`);
    if (r.maintainers) console.log(`Active maintainers (90d): ${r.maintainers.count} → ${r.maintainers.logins.join(', ')}`);
    if (r.waiting) console.log(`Outside PRs open 7d+ with no human reply: ${r.waiting.count} of ${r.waiting.eligible}`);
    console.log(`AI policy: ${r.policies.ai.stance}${r.policies.ai.disclosure ? ' + disclosure' : ''}`);
    r.policies.ai.quotes.forEach((q) => console.log(`  "${q.text}"  ← ${q.file}:${q.line}`));
    r.policies.cla.forEach((q) => console.log(`  CLA: "${q.text}"  ← ${q.file}:${q.line}`));
    r.policies.issueFirst.forEach((q) => console.log(`  Issue-first: "${q.text}"  ← ${q.file}:${q.line}`));
    if (r.policies.agentFiles.length) console.log(`  Agent files: ${r.policies.agentFiles.map((f) => f.path).join(', ')}`);
    console.log(`Friendly issues [${r.issues.labels.join(', ')}]: ${r.issues.total} total; checked ${r.issues.checked}: ${r.issues.withOpenPr} with open PR, ${r.issues.claimed} claimed`);
    r.issues.available.forEach((i) => console.log(`  #${i.number} ${i.title}`));
    r.warnings.forEach((w) => console.log('  ! ' + w));
    if (r.rateLimit) console.log(`Rate limit remaining: ${r.rateLimit.remaining}`);
  } catch (e) {
    console.log(`\n=== ${repo} FAILED: [${e.kind ?? 'error'}] ${e.message}`);
  }
}
