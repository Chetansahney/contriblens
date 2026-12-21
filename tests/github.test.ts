import { describe, expect, it } from 'vitest';
import { isBotLogin } from '../src/core/bots';
import { classifyIssue, friendlyIssueQuery, normaliseGraphQLPR, normaliseRestPR, pickFriendlyLabels } from '../src/core/github';

describe('isBotLogin', () => {
  it.each(['dependabot[bot]', 'pytorchmergebot', 'pytorchbot', 'pytorch-bot', 'k8s-ci-robot', 'codecov-commenter', 'scikit-learn-bot', 'rustbot', 'rust-log-analyzer'])(
    '%s is a bot',
    (l) => expect(isBotLogin(l)).toBe(true),
  );
  it.each(['albanD', 'talbot', 'abbott', 'robotics-fan'])('%s is a person', (l) => expect(isBotLogin(l)).toBe(false));
  it('trusts the GraphQL Bot type', () => expect(isBotLogin('anything', 'Bot')).toBe(true));
});

describe('normaliseGraphQLPR', () => {
  it('detects closed-by-commit landings and orders interactions', () => {
    const p = normaliseGraphQLPR({
      number: 1,
      title: 't',
      url: 'u',
      state: 'CLOSED',
      createdAt: '2026-01-01T00:00:00Z',
      closedAt: '2026-01-03T00:00:00Z',
      mergedAt: null,
      authorAssociation: 'CONTRIBUTOR',
      author: { __typename: 'User', login: 'alice' },
      mergedBy: null,
      labels: { nodes: [{ name: 'Merged' }] },
      comments: { nodes: [{ createdAt: '2026-01-02T00:00:00Z', authorAssociation: 'MEMBER', author: { __typename: 'User', login: 'bob' } }] },
      reviews: { nodes: [{ submittedAt: '2026-01-01T05:00:00Z', authorAssociation: 'MEMBER', author: { __typename: 'User', login: 'carol' } }] },
      timelineItems: { nodes: [{ closer: { __typename: 'Commit' } }] },
    });
    expect(p.closedByCommit).toBe(true);
    expect(p.interactions!.map((i) => i.login)).toEqual(['carol', 'bob']);
  });
});

describe('normaliseRestPR', () => {
  it('maps REST state and merge time', () => {
    const p = normaliseRestPR({
      number: 2,
      title: 't',
      html_url: 'u',
      state: 'closed',
      merged_at: '2026-01-02T00:00:00Z',
      created_at: '2026-01-01T00:00:00Z',
      closed_at: '2026-01-02T00:00:00Z',
      user: { login: 'renovate[bot]', type: 'Bot' },
      author_association: 'NONE',
      labels: [],
    });
    expect(p.state).toBe('MERGED');
    expect(p.author?.isBot).toBe(true);
    expect(p.interactions).toBeNull();
  });
});

describe('friendly labels', () => {
  it('picks newcomer labels, strongest first', () => {
    expect(pickFriendlyLabels(['bug', 'help wanted', 'Good First Issue', 'sprintable', 'difficulty: easy', 'docs'])).toEqual([
      'Good First Issue',
      'difficulty: easy',
      'sprintable',
      'help wanted',
    ]);
  });
  it('keeps the search query within 256 characters', () => {
    const labels = Array.from({ length: 12 }, (_, i) => `a fairly long label name ${i}`);
    expect(friendlyIssueQuery('some-organisation', 'some-repository', labels).length).toBeLessThanOrEqual(256);
  });
});

describe('classifyIssue', () => {
  const NOW = Date.parse('2026-12-17T00:00:00Z');
  const issue = (extra: any) => ({ number: 7, title: 't', url: 'u', updatedAt: '2026-12-01T00:00:00Z', labels: { nodes: [] }, comments: { totalCount: 0, nodes: [] }, timelineItems: { nodes: [] }, ...extra });

  it('available by default', () => expect(classifyIssue(issue({}), NOW).status).toBe('available'));
  it('spots an open PR', () => {
    const i = issue({ timelineItems: { nodes: [{ source: { __typename: 'PullRequest', state: 'OPEN' } }] } });
    expect(classifyIssue(i, NOW).status).toBe('has-open-pr');
  });
  it('spots a recent claim', () => {
    const i = issue({ comments: { totalCount: 1, nodes: [{ body: "Hi! I'd like to work on this.", createdAt: '2026-12-10T00:00:00Z', author: { login: 'eve' } }] } });
    const c = classifyIssue(i, NOW);
    expect(c.status).toBe('claimed');
    expect(c.note).toMatch(/eve/);
  });
  it('ignores stale claims', () => {
    const i = issue({ comments: { totalCount: 1, nodes: [{ body: 'Can I work on this?', createdAt: '2025-01-10T00:00:00Z', author: { login: 'eve' } }] } });
    expect(classifyIssue(i, NOW).status).toBe('available');
  });
});
