import type { Assoc, PolicyReport, PR, Report, Tone } from './types';

const HOUR = 36e5;
const DAY = 864e5;

export const isExternalAssoc = (a: Assoc | null) =>
  a === 'CONTRIBUTOR' || a === 'FIRST_TIME_CONTRIBUTOR' || a === 'FIRST_TIMER' || a === 'NONE';
export const isInsiderAssoc = (a: Assoc | null) => a === 'OWNER' || a === 'MEMBER' || a === 'COLLABORATOR';

export const isExternal = (p: PR) => !!p.author && !p.author.isBot && isExternalAssoc(p.assoc);
export const isInsider = (p: PR) => !!p.author && !p.author.isBot && isInsiderAssoc(p.assoc);

/**
 * Accepted = merged through GitHub, closed by a commit (merge bots / ghstack /
 * internal sync), or labelled "Merged" by a bot after landing out-of-band.
 */
export function isAccepted(p: PR): boolean {
  if (p.state === 'MERGED' || p.mergedAt) return true;
  if (p.state !== 'CLOSED') return false;
  return p.closedByCommit || p.labels.some((l) => /^merged$/i.test(l.trim()));
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** 95% Wilson score interval for k successes out of n. */
export function wilson(k: number, n: number): [number, number] | null {
  if (!n) return null;
  const z = 1.96;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

/**
 * Hours from PR creation to the first human response: a comment or review by someone
 * other than the author, or the PR being merged (landing it is an answer too).
 */
export function firstResponseHours(p: PR): number | null {
  if (!p.interactions || !p.author) return null;
  const r = p.interactions.find((i) => !i.isBot && i.login.toLowerCase() !== p.author!.login.toLowerCase());
  let at = r ? Date.parse(r.at) : Infinity;
  const landed = isAccepted(p) ? (p.mergedAt ?? p.closedAt) : null;
  if (landed) at = Math.min(at, Date.parse(landed));
  if (!Number.isFinite(at)) return null;
  return Math.max(0, (at - Date.parse(p.createdAt)) / HOUR);
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
export function fmtHours(h: number): string {
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
  if (h < 48) return `${Math.round(h)}h`;
  return `${Math.round(h / 24)} days`;
}

export interface AnalyseInput {
  repo: string;
  decided: PR[];
  open: PR[];
  mode: 'full' | 'basic';
  policies: PolicyReport;
  issues: Report['issues'];
  rateLimit: Report['rateLimit'];
  warnings?: string[];
  now?: number;
}

export function analyse(input: AnalyseInput): Report {
  const now = input.now ?? Date.now();
  const { decided, open, mode } = input;
  const warnings = [...(input.warnings ?? [])];
  const full = mode === 'full';

  const extDecided = decided.filter(isExternal);
  const extAccepted = extDecided.filter(isAccepted);
  const insDecided = decided.filter(isInsider);
  const ci = wilson(extAccepted.length, extDecided.length);

  const humans = [...decided, ...open].filter((p) => p.author && !p.author.isBot);
  const extAll = humans.filter(isExternal);
  const insAll = humans.filter(isInsider);
  const externalShare = extAll.length + insAll.length ? extAll.length / (extAll.length + insAll.length) : null;

  // --- Responsiveness (needs comment timelines → token only) ---
  let firstResponse: Report['firstResponse'] = null;
  let waiting: Report['waiting'] = null;
  let maintainers: Report['maintainers'] = null;
  if (full) {
    const extPRs = [...extDecided, ...open.filter(isExternal)];
    const hours = extPRs.map(firstResponseHours).filter((h): h is number => h != null);
    const eligible = extPRs.filter((p) => now - Date.parse(p.createdAt) >= 7 * DAY);
    const within = eligible.filter((p) => {
      const h = firstResponseHours(p);
      return h != null && h <= 7 * 24;
    });
    firstResponse = {
      medianHours: median(hours),
      responded: hours.length,
      eligible: eligible.length,
      within7d: eligible.length ? within.length / eligible.length : null,
    };

    const weekOld = open.filter(isExternal).filter((p) => now - Date.parse(p.createdAt) >= 7 * DAY);
    const unanswered = weekOld
      .filter((p) => firstResponseHours(p) == null)
      .map((p) => ({ number: p.number, title: p.title, url: p.url, ageDays: Math.floor((now - Date.parse(p.createdAt)) / DAY) }))
      .sort((a, b) => b.ageDays - a.ageDays);
    waiting = { count: unanswered.length, eligible: weekOld.length, examples: unanswered.slice(0, 3) };

    const active = new Map<string, number>();
    for (const p of [...decided, ...open]) {
      for (const i of p.interactions ?? []) {
        if (i.isBot || !isInsiderAssoc(i.assoc)) continue;
        if (now - Date.parse(i.at) > 90 * DAY) continue;
        active.set(i.login, (active.get(i.login) ?? 0) + 1);
      }
      if (p.mergedBy && p.mergedAt && now - Date.parse(p.mergedAt) <= 90 * DAY && !/\[bot\]$|bot$/i.test(p.mergedBy)) {
        active.set(p.mergedBy, (active.get(p.mergedBy) ?? 0) + 1);
      }
    }
    const logins = [...active.entries()].sort((a, b) => b[1] - a[1]).map(([l]) => l);
    maintainers = { count: logins.length, logins: logins.slice(0, 8) };
  }

  const mergeDays = extAccepted
    .map((p) => {
      const end = p.mergedAt ?? p.closedAt;
      return end ? (Date.parse(end) - Date.parse(p.createdAt)) / DAY : null;
    })
    .filter((d): d is number => d != null);

  const created = decided.map((p) => p.createdAt).sort();

  // --- Verdict ---
  const rate = extDecided.length ? extAccepted.length / extDecided.length : null;
  const insRate = insDecided.length ? insDecided.filter(isAccepted).length / insDecided.length : null;
  const reasons: string[] = [];
  let tone: Tone = 'unknown';
  let label = 'Not enough data yet';

  if (rate == null || extDecided.length < 8) {
    reasons.push(`Only ${extDecided.length} recently closed PR${extDecided.length === 1 ? '' : 's'} from outside contributors in the sample.`);
  } else {
    reasons.push(`${pct(rate)} of outside contributors' PRs were accepted (${extAccepted.length} of ${extDecided.length}).`);
    const med = firstResponse?.medianHours ?? null;
    const w7 = firstResponse?.within7d ?? null;
    if (med != null) reasons.push(`Typical first human response: ${fmtHours(med)}.`);
    if (w7 != null && firstResponse!.eligible >= 5)
      reasons.push(`${pct(w7)} of outside PRs got a human reply within a week.`);
    const bigGap = insRate != null && insDecided.length >= 5 && insRate - rate >= 0.3;
    if (bigGap) reasons.push(`Insiders get ${pct(insRate!)} accepted — a large gap.`);
    const mergeMed = median(
      extAccepted.map((p) => (Date.parse(p.mergedAt ?? p.closedAt!) - Date.parse(p.createdAt)) / DAY),
    );
    const slow = mergeMed != null && extAccepted.length >= 5 && mergeMed > 30;
    if (slow) reasons.push(`Accepted PRs take a median ${Math.round(mergeMed!)} days to land.`);

    const bad = rate < 0.25 || (w7 != null && firstResponse!.eligible >= 5 && w7 < 0.35);
    const good =
      rate >= 0.5 &&
      !bigGap &&
      !slow &&
      (med == null || med <= 72) &&
      (w7 == null || firstResponse!.eligible < 5 || w7 >= 0.6);
    tone = bad ? 'bad' : good ? 'good' : 'mixed';
    label = bad ? 'Hard for outsiders to land PRs' : good ? 'Welcoming to outside contributors' : 'Possible, with patience';
  }
  if (input.policies.ai.stance === 'prohibited') reasons.push('Does not accept AI-generated contributions — read the policy below.');
  if (input.policies.ai.stance === 'restricted') reasons.push('Limits how AI tools may be used — read the policy below.');
  if (input.policies.ai.disclosure) reasons.push('Requires disclosing AI assistance.');

  if (!full) warnings.push('Add a GitHub token in the options to see response times, active maintainers and claimed issues.');
  if (extDecided.length > 0 && extDecided.length < 20) warnings.push('Small sample: treat the percentages as rough.');

  return {
    repo: input.repo,
    generatedAt: new Date(now).toISOString(),
    mode,
    sample: {
      decided: decided.length,
      open: open.length,
      externalDecided: extDecided.length,
      from: created[0] ?? null,
      to: created[created.length - 1] ?? null,
    },
    acceptance: {
      rate,
      accepted: extAccepted.length,
      decided: extDecided.length,
      low: ci?.[0] ?? null,
      high: ci?.[1] ?? null,
    },
    insiderAcceptance: { rate: insRate, decided: insDecided.length },
    externalShare,
    firstResponse,
    timeToMerge: { medianDays: median(mergeDays), n: mergeDays.length },
    maintainers,
    waiting,
    verdict: { label, tone, reasons },
    policies: input.policies,
    issues: input.issues,
    rateLimit: input.rateLimit,
    warnings,
  };
}
