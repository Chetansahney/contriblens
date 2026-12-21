// Runs ContribLens over many repositories and saves one JSON report per repo.
//   node scripts/survey.mjs <candidates.json> <outDir> [--concurrency=3]
// candidates.json is the output of:
//   gh search repos "stars:>40000" --sort stars --limit 250 --json fullName,language,isArchived,stargazersCount,description
// Reports already in outDir are skipped, so the run can be resumed.
// GraphQL goes through the gh CLI, so the token stays inside gh.
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [candidatesPath, outDir] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const concurrency = Number(process.argv.find((a) => a.startsWith('--concurrency='))?.split('=')[1] ?? 3);
if (!candidatesPath || !outDir) {
  console.error('usage: node scripts/survey.mjs <candidates.json> <outDir> [--concurrency=3]');
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });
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

const ghGraphQL = (body) =>
  new Promise((resolve, reject) => {
    const p = spawn('gh', ['api', 'graphql', '--input', '-'], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', () => resolve({ out, err }));
    p.stdin.end(body);
  });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const gql = async (query, variables) => {
  for (let attempt = 0; ; attempt++) {
    const { out, err } = await ghGraphQL(JSON.stringify({ query, variables }));
    if (out) {
      const json = JSON.parse(out);
      const limited = json.errors?.some((e) => /rate limit/i.test(e.message ?? '') || e.type === 'RATE_LIMITED');
      if (limited && attempt < 5) {
        await sleep(60_000 * (attempt + 1));
        continue;
      }
      return core.unwrapGraphQL(json);
    }
    const transient = /secondary rate limit|abuse|error connecting|wsarecv|timeout|timed out|connection reset|EOF|50[234]/i.test(err);
    if (transient && attempt < 6) {
      await sleep(20_000 * (attempt + 1));
      continue;
    }
    throw new core.GitHubError(err || 'empty response', transient ? 'network' : 'other');
  }
};

const candidates = JSON.parse(readFileSync(candidatesPath, 'utf8')).filter((r) => !r.isArchived);
const queue = candidates.filter((r) => !existsSync(join(outDir, r.fullName.replace('/', '__') + '.json')));
console.log(`${candidates.length} candidates, ${queue.length} left to survey`);

let done = 0;
async function worker() {
  for (let c = queue.shift(); c; c = queue.shift()) {
    const [owner, name] = c.fullName.split('/');
    const file = join(outDir, `${owner}__${name}.json`);
    const t0 = Date.now();
    let record;
    try {
      const report = await core.buildReport({ gql, rest: core.fetchRest() }, owner, name);
      record = { meta: c, report };
    } catch (e) {
      record = { meta: c, error: { kind: e.kind ?? 'error', message: String(e.message).slice(0, 300) } };
    }
    // Network failures are not saved, so a rerun tries those repos again.
    if (record.report || record.error.kind !== 'network') writeFileSync(file, JSON.stringify(record));
    done++;
    const r = record.report;
    console.log(
      `[${done}] ${c.fullName} ${((Date.now() - t0) / 1000).toFixed(0)}s ` +
        (r ? `ext=${r.sample.externalDecided} rate=${r.acceptance.rate?.toFixed(2)} ${r.verdict.tone}` : `FAILED ${record.error.kind}`),
    );
  }
}
await Promise.all(Array.from({ length: concurrency }, worker));
console.log('done');
