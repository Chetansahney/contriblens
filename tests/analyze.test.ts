import { describe, expect, it } from 'vitest';
import { analyse, firstResponseHours, isAccepted, median, wilson } from '../src/core/analyze';
import { analysePolicies } from '../src/core/policy';
import type { Interaction, PR } from '../src/core/types';

const NOW = Date.parse('2026-12-17T00:00:00Z');
const daysAgo = (d: number) => new Date(NOW - d * 864e5).toISOString();
const hoursAfter = (iso: string, h: number) => new Date(Date.parse(iso) + h * 36e5).toISOString();

let n = 0;
function pr(over: Partial<PR> = {}): PR {
  n++;
  return {
    number: n,
    title: `PR ${n}`,
    url: `https://github.com/o/r/pull/${n}`,
    author: { login: `user${n}`, isBot: false },
    assoc: 'CONTRIBUTOR',
    state: 'MERGED',
    createdAt: daysAgo(20),
    closedAt: daysAgo(18),
    mergedAt: daysAgo(18),
    mergedBy: 'maint',
    closedByCommit: false,
    labels: [],
    interactions: [],
    ...over,
  };
}
const reply = (login: string, at: string, extra: Partial<Interaction> = {}): Interaction => ({
  login,
  at,
  isBot: false,
  assoc: 'MEMBER',
  ...extra,
});

const noPolicy = analysePolicies([]);
const noIssues = { total: 0, checked: 0, available: [], claimed: 0, withOpenPr: 0, verified: true, labels: [] };

describe('isAccepted', () => {
  it('counts GitHub merges', () => {
    expect(isAccepted(pr({ state: 'MERGED' }))).toBe(true);
  });
  it('counts PRs closed by a commit (merge bots, ghstack)', () => {
    expect(isAccepted(pr({ state: 'CLOSED', mergedAt: null, closedByCommit: true }))).toBe(true);
  });
  it('counts PRs a bot labelled "Merged" after landing', () => {
    expect(isAccepted(pr({ state: 'CLOSED', mergedAt: null, labels: ['triaged', 'Merged'] }))).toBe(true);
  });
  it('does not count plain closes or open PRs', () => {
    expect(isAccepted(pr({ state: 'CLOSED', mergedAt: null }))).toBe(false);
    expect(isAccepted(pr({ state: 'OPEN', mergedAt: null, closedAt: null }))).toBe(false);
  });
});

describe('firstResponseHours', () => {
  it('ignores bots and the author', () => {
    const created = daysAgo(10);
    const p = pr({
      createdAt: created,
      state: 'OPEN',
      closedAt: null,
      mergedAt: null,
      mergedBy: null,
      interactions: [
        reply('codecov', hoursAfter(created, 0.01), { isBot: true }),
        reply('user-self', hoursAfter(created, 1), { assoc: 'CONTRIBUTOR' }),
        reply('maint', hoursAfter(created, 30)),
      ],
      author: { login: 'user-self', isBot: false },
    });
    expect(firstResponseHours(p)).toBeCloseTo(30);
  });
  it('counts a merge with no comment as a response', () => {
    const created = daysAgo(10);
    const p = pr({ createdAt: created, state: 'MERGED', mergedAt: hoursAfter(created, 5), interactions: [] });
    expect(firstResponseHours(p)).toBeCloseTo(5);
  });
  it('uses whichever comes first, comment or merge', () => {
    const created = daysAgo(10);
    const p = pr({
      createdAt: created,
      state: 'MERGED',
      mergedAt: hoursAfter(created, 48),
      interactions: [reply('maint', hoursAfter(created, 3))],
    });
    expect(firstResponseHours(p)).toBeCloseTo(3);
  });
  it('does not count a silent close as a response', () => {
    const created = daysAgo(10);
    const p = pr({ createdAt: created, state: 'CLOSED', closedAt: hoursAfter(created, 2), mergedAt: null, mergedBy: null, interactions: [] });
    expect(firstResponseHours(p)).toBeNull();
  });
  it('is null without timelines (no token)', () => {
    expect(firstResponseHours(pr({ interactions: null }))).toBeNull();
  });
});

describe('stats helpers', () => {
  it('median', () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
  });
  it('wilson interval brackets the rate and narrows with n', () => {
    const [lo, hi] = wilson(7, 10)!;
    expect(lo).toBeLessThan(0.7);
    expect(hi).toBeGreaterThan(0.7);
    const [lo2, hi2] = wilson(70, 100)!;
    expect(hi2 - lo2).toBeLessThan(hi - lo);
    expect(wilson(0, 0)).toBeNull();
  });
});

describe('analyse', () => {
  const base = { repo: 'o/r', mode: 'full' as const, policies: noPolicy, issues: noIssues, rateLimit: null, now: NOW };

  it('computes acceptance only over outside contributors and excludes bots', () => {
    const decided = [
      ...Array.from({ length: 6 }, () => pr()),
      ...Array.from({ length: 4 }, () => pr({ state: 'CLOSED', mergedAt: null })),
      pr({ assoc: 'MEMBER' }),
      pr({ author: { login: 'dependabot[bot]', isBot: true }, assoc: 'NONE' }),
    ];
    const r = analyse({ ...base, decided, open: [] });
    expect(r.acceptance.decided).toBe(10);
    expect(r.acceptance.accepted).toBe(6);
    expect(r.acceptance.rate).toBeCloseTo(0.6);
    expect(r.insiderAcceptance.decided).toBe(1);
  });

  it('flags a welcoming repo', () => {
    const decided = Array.from({ length: 12 }, () => {
      const created = daysAgo(20);
      return pr({ createdAt: created, interactions: [reply('maint', hoursAfter(created, 5))] });
    });
    const r = analyse({ ...base, decided, open: [] });
    expect(r.verdict.tone).toBe('good');
    expect(r.firstResponse?.medianHours).toBeCloseTo(5);
    expect(r.firstResponse?.within7d).toBe(1);
    expect(r.maintainers?.logins).toContain('maint');
  });

  it('does not call a repo welcoming when insiders fare far better or merges are slow', () => {
    const outsiders = Array.from({ length: 10 }, (_, i) => (i < 6 ? pr() : pr({ state: 'CLOSED', mergedAt: null })));
    const insiders = Array.from({ length: 6 }, () => pr({ assoc: 'MEMBER' }));
    // Basic mode: no reply data, so only the acceptance gap decides.
    expect(analyse({ ...base, mode: 'basic', decided: [...outsiders, ...insiders], open: [] }).verdict.tone).toBe('mixed');

    const slow = Array.from({ length: 10 }, () =>
      pr({ createdAt: daysAgo(100), mergedAt: daysAgo(40), closedAt: daysAgo(40), interactions: [reply('maint', daysAgo(99))] }),
    );
    const r = analyse({ ...base, decided: slow, open: [] });
    expect(r.verdict.tone).toBe('mixed');
    expect(r.verdict.reasons.join(' ')).toMatch(/60 days/);
  });

  it('flags a repo that ignores outsiders', () => {
    const decided = Array.from({ length: 12 }, () => pr({ state: 'CLOSED', mergedAt: null, interactions: [] }));
    const r = analyse({ ...base, decided, open: [] });
    expect(r.verdict.tone).toBe('bad');
  });

  it('says "not enough data" for tiny samples', () => {
    const r = analyse({ ...base, decided: [pr(), pr()], open: [] });
    expect(r.verdict.tone).toBe('unknown');
  });

  it('lists outside PRs waiting over a week with no human reply', () => {
    const open = [
      pr({ state: 'OPEN', mergedAt: null, closedAt: null, createdAt: daysAgo(12), interactions: [] }),
      pr({ state: 'OPEN', mergedAt: null, closedAt: null, createdAt: daysAgo(2), interactions: [] }),
      pr({
        state: 'OPEN',
        mergedAt: null,
        closedAt: null,
        createdAt: daysAgo(9),
        interactions: [reply('maint', daysAgo(8))],
      }),
    ];
    const r = analyse({ ...base, decided: [], open });
    expect(r.waiting?.count).toBe(1);
    expect(r.waiting?.eligible).toBe(2);
    expect(r.waiting?.examples[0].ageDays).toBe(12);
  });

  it('basic mode omits timeline metrics and says why', () => {
    const r = analyse({ ...base, mode: 'basic', decided: [pr({ interactions: null })], open: [] });
    expect(r.firstResponse).toBeNull();
    expect(r.maintainers).toBeNull();
    expect(r.warnings.join(' ')).toMatch(/token/);
  });
});
