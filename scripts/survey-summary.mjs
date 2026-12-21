// Turns the raw survey reports into a table and headline numbers.
//   node scripts/survey-summary.mjs <rawDir> <outDir> [--top=100] [--min-outside=20]
// Writes <outDir>/data.csv, <outDir>/data.json and <outDir>/summary.json.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [rawDir, outDir] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const flag = (k, d) => Number(process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d);
const TOP = flag('top', 100);
const MIN_OUTSIDE = flag('min-outside', 20);
mkdirSync(outDir, { recursive: true });

// Repositories that are reading material rather than software: link lists, books,
// courses, interview prep, style guides, templates, prompt and agent-skill collections,
// and model-release pages whose repos hold a paper and a README rather than code.
// Their "pull requests" are mostly list entries, so they would distort the numbers.
const CONTENT = new Set(
  `codecrafters-io/build-your-own-x public-apis/public-apis EbookFoundation/free-programming-books
  donnemartin/system-design-primer nilbuild/developer-roadmap mattpocock/skills vinta/awesome-python obra/superpowers
  practical-tutorials/project-based-learning TheAlgorithms/Python ossu/computer-science DigitalPlatDev/FreeDomain
  anthropics/skills avelino/awesome-go trekhleb/javascript-algorithms 521xueweihan/HelloGitHub jackfrued/Python-100-Days
  CyC2018/CS-Notes f/prompts.chat msitarzewski/agency-agents nextlevelbuilder/ui-ux-pro-max-skill Snailclimb/JavaGuide
  Shubhamsaboo/awesome-llm-apps airbnb/javascript iptv-org/iptv ripienaar/free-for-dev yangshun/tech-interview-handbook
  labuladong/fucking-algorithm krahets/hello-algo Leonxlnx/taste-skill Chalarangelo/30-seconds-of-code addyosmani/agent-skills
  microsoft/generative-ai-for-beginners jaywcjlove/awesome-mac papers-we-love/papers-we-love rasbt/LLMs-from-scratch
  goldbergyoni/nodebestpractices microsoft/Web-Dev-For-Beginners iluwatar/java-design-patterns ryanmcdermott/clean-code-javascript
  microsoft/ML-For-Beginners datawhalechina/hello-agents bregman-arie/devops-exercises rohitg00/ai-engineering-from-scratch
  swisskyrepo/PayloadsAllTheThings microsoft/ai-agents-for-beginners d2l-ai/d2l-zh ComposioHQ/awesome-claude-skills
  shareAI-lab/learn-claude-code Asabeneh/30-Days-Of-Python dair-ai/Prompt-Engineering-Guide eternity4719/HowToLiveBetter
  fighting41love/funNLP cloudflare/security-audit-skill mvanhorn/last30days-skill blader/humanizer cathrynlavery/diagram-design
  realworld-apps/realworld sindresorhus/awesome jwasham/coding-interview-university awesome-selfhosted/awesome-selfhosted
  996icu/996.ICU trimstray/the-book-of-secret-knowledge multica-ai/andrej-karpathy-skills getify/You-Dont-Know-JS github/gitignore
  jlevy/the-art-of-command-line x1xhlol/system-prompts-and-models-of-ai-tools VoltAgent/awesome-design-md Hack-with-Github/Awesome-Hacking
  justjavac/free-programming-books-zh_CN ruanyf/weekly Anduin2017/HowToCook mtdvio/every-programmer-should-know
  punkpeye/awesome-mcp-servers florinpop17/app-ideas MunGell/awesome-for-beginners ByteByteGoHq/system-design-101
  TapXWorld/ChinaTextbook mlabonne/llm-course Developer-Y/cs-video-courses awesomedata/awesome-public-datasets
  deepseek-ai/DeepSeek-V3 deepseek-ai/DeepSeek-R1`.split(/\s+/).filter(Boolean),
);
// Software that does not take contributions through GitHub pull requests, so PR data says nothing.
const NOT_VIA_PRS = new Set(['torvalds/linux', 'golang/go']);
// Left out on purpose: tools for bypassing software licensing.
const EXCLUDED = new Set(['massgravel/Microsoft-Activation-Scripts']);

const recs = readdirSync(rawDir)
  .filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(readFileSync(join(rawDir, f), 'utf8')));

const lower = (s) => s.toLowerCase();
const contentLower = new Set([...CONTENT].map(lower));
const kindOf = (name) =>
  EXCLUDED.has(name) ? 'excluded' : NOT_VIA_PRS.has(name) ? 'not-via-prs' : contentLower.has(lower(name)) || !recs ? 'content' : 'software';

const rows = recs.map(({ meta, report: r, error }) => {
  const name = meta.fullName;
  const base = { repo: name, stars: meta.stargazersCount, language: meta.language ?? '', kind: kindOf(name) };
  if (!r) return { ...base, error: error.kind };
  const fr = r.firstResponse;
  return {
    ...base,
    outsideDecided: r.acceptance.decided,
    outsideAccepted: r.acceptance.accepted,
    outsideRate: r.acceptance.rate,
    outsideLow: r.acceptance.low,
    outsideHigh: r.acceptance.high,
    insiderDecided: r.insiderAcceptance.decided,
    insiderRate: r.insiderAcceptance.rate,
    gap: r.insiderAcceptance.rate != null && r.acceptance.rate != null && r.insiderAcceptance.decided >= 8 ? r.insiderAcceptance.rate - r.acceptance.rate : null,
    replyMedianHours: fr?.medianHours ?? null,
    replyEligible: fr?.eligible ?? 0,
    replied7d: fr?.within7d ?? null,
    mergeMedianDays: r.timeToMerge.medianDays,
    mergeN: r.timeToMerge.n,
    maintainers90d: r.maintainers?.count ?? null,
    waiting: r.waiting?.count ?? null,
    waitingEligible: r.waiting?.eligible ?? null,
    verdict: r.verdict.tone,
    verdictLabel: r.verdict.label,
    ai: r.policies.ai.stance,
    aiDisclosure: r.policies.ai.disclosure,
    aiQuote: r.policies.ai.quotes[0]?.text ?? '',
    aiQuoteUrl: r.policies.ai.quotes[0]?.url ?? '',
    cla: r.policies.cla.length > 0,
    issueFirst: r.policies.issueFirst.length > 0,
    agentFiles: r.policies.agentFiles.map((f) => f.path).join(' '),
    hasGuidelines: r.policies.sources.length > 0,
    friendlyLabels: r.issues.labels.join(' '),
    friendlyTotal: r.issues.total,
    friendlyChecked: r.issues.checked,
    friendlyAvailable: r.issues.checked - r.issues.claimed - r.issues.withOpenPr,
    friendlyClaimed: r.issues.claimed,
    friendlyWithPr: r.issues.withOpenPr,
    sampleFrom: r.sample.from,
    sampleTo: r.sample.to,
    warnings: r.warnings.join(' | '),
  };
});

const ranked = rows
  .filter((r) => r.kind === 'software' && !r.error && r.outsideDecided >= MIN_OUTSIDE)
  .sort((a, b) => b.stars - a.stars)
  .slice(0, TOP)
  .map((r, i) => ({ rank: i + 1, ...r }));

// ---- headline numbers -------------------------------------------------------
const nums = (xs) => xs.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
const median = (xs) => {
  const s = nums(xs);
  if (!s.length) return null;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const quart = (xs, q) => {
  const s = nums(xs);
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * (s.length - 1)))] : null;
};
const count = (pred) => ranked.filter(pred).length;
const sum = (k) => ranked.reduce((t, r) => t + (r[k] ?? 0), 0);

const withGap = ranked.filter((r) => r.gap != null);
const summary = {
  generatedAt: new Date().toISOString(),
  candidates: rows.length,
  byKind: Object.fromEntries(['software', 'content', 'not-via-prs', 'excluded'].map((k) => [k, rows.filter((r) => r.kind === k).length])),
  failed: rows.filter((r) => r.error).map((r) => `${r.repo} (${r.error})`),
  tooFewOutside: rows.filter((r) => r.kind === 'software' && !r.error && r.outsideDecided < MIN_OUTSIDE).map((r) => `${r.repo} (${r.outsideDecided})`),
  n: ranked.length,
  starsRange: [ranked.at(-1)?.stars, ranked[0]?.stars],
  outsidePRsTotal: sum('outsideDecided'),
  acceptance: {
    pooled: sum('outsideAccepted') / sum('outsideDecided'),
    median: median(ranked.map((r) => r.outsideRate)),
    q1: quart(ranked.map((r) => r.outsideRate), 0.25),
    q3: quart(ranked.map((r) => r.outsideRate), 0.75),
    under25: count((r) => r.outsideRate < 0.25),
    under50: count((r) => r.outsideRate < 0.5),
    over75: count((r) => r.outsideRate >= 0.75),
  },
  insiderGap: {
    n: withGap.length,
    medianInsiderRate: median(withGap.map((r) => r.insiderRate)),
    medianOutsideRate: median(withGap.map((r) => r.outsideRate)),
    medianGap: median(withGap.map((r) => r.gap)),
    gap30plus: withGap.filter((r) => r.gap >= 0.3).length,
    gap50plus: withGap.filter((r) => r.gap >= 0.5).length,
    outsidersAhead: withGap.filter((r) => r.gap < 0).length,
  },
  reply: {
    n: count((r) => r.replyMedianHours != null),
    medianOfMedians: median(ranked.map((r) => r.replyMedianHours)),
    under24h: count((r) => r.replyMedianHours != null && r.replyMedianHours <= 24),
    over7d: count((r) => r.replyMedianHours != null && r.replyMedianHours > 24 * 7),
    medianReplied7d: median(ranked.map((r) => r.replied7d)),
    replied7dUnder50: count((r) => r.replied7d != null && r.replied7d < 0.5),
  },
  merge: { medianOfMedians: median(ranked.map((r) => r.mergeMedianDays)), over30d: count((r) => r.mergeMedianDays > 30) },
  waiting: {
    total: sum('waiting'),
    eligible: sum('waitingEligible'),
    reposWithAny: count((r) => r.waiting > 0),
    reposMajority: count((r) => r.waitingEligible >= 5 && r.waiting / r.waitingEligible >= 0.5),
  },
  verdicts: Object.fromEntries(['good', 'mixed', 'bad', 'unknown'].map((t) => [t, count((r) => r.verdict === t)])),
  ai: {
    prohibited: count((r) => r.ai === 'prohibited'),
    disclosure: count((r) => r.ai === 'disclosure' || r.aiDisclosure),
    mentioned: count((r) => r.ai === 'mentioned'),
    none: count((r) => r.ai === 'none'),
    agentFiles: count((r) => r.agentFiles),
    agentFilesNoAiRule: count((r) => r.agentFiles && (r.ai === 'none' || r.ai === 'mentioned')),
    noGuidelines: count((r) => !r.hasGuidelines),
  },
  cla: count((r) => r.cla),
  issueFirst: count((r) => r.issueFirst),
  friendly: {
    reposWithLabel: count((r) => r.friendlyLabels),
    reposWithOpen: count((r) => r.friendlyTotal > 0),
    totalOpen: sum('friendlyTotal'),
    checked: sum('friendlyChecked'),
    available: sum('friendlyAvailable'),
    claimed: sum('friendlyClaimed'),
    withPr: sum('friendlyWithPr'),
  },
};

const cols = Object.keys(ranked[0] ?? {});
const cell = (v) => {
  if (v == null) return '';
  const s = typeof v === 'number' ? String(Math.round(v * 1000) / 1000) : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
writeFileSync(join(outDir, 'data.csv'), [cols.join(','), ...ranked.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n') + '\n');
writeFileSync(join(outDir, 'data.json'), JSON.stringify(ranked, null, 2));
writeFileSync(join(outDir, 'all-candidates.json'), JSON.stringify(rows, null, 2));
writeFileSync(join(outDir, 'summary.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
