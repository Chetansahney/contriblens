import { isBotLogin } from './bots';
import type { Assoc, Interaction, IssueLite, PolicySource, PR } from './types';

export type ErrorKind = 'auth' | 'rate' | 'notfound' | 'network' | 'other';

export class GitHubError extends Error {
  constructor(
    message: string,
    public kind: ErrorKind,
    public resetAt?: string,
  ) {
    super(message);
  }
}

/** Runs a GraphQL query and resolves to its `data`. */
export type GraphQL = (query: string, variables: Record<string, unknown>) => Promise<any>;
/** GETs a REST path such as `/repos/o/r/pulls` and resolves to parsed JSON. */
export type Rest = (path: string) => Promise<any>;

const API = 'https://api.github.com';

export function fetchGraphQL(token: string): GraphQL {
  return async (query, variables) => {
    let res: Response;
    try {
      res = await fetch(`${API}/graphql`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, variables }),
      });
    } catch {
      throw new GitHubError('Could not reach api.github.com', 'network');
    }
    if (res.status === 401) throw new GitHubError('GitHub rejected the token', 'auth');
    if (res.status === 403 || res.status === 429) {
      const reset = res.headers.get('x-ratelimit-reset');
      throw new GitHubError('GitHub rate limit reached', 'rate', reset ? epochToIso(reset) : undefined);
    }
    if (res.status >= 500) throw new GitHubError(`GitHub returned ${res.status}`, 'network');
    const json = await res.json();
    return unwrapGraphQL(json);
  };
}

export function unwrapGraphQL(json: any): any {
  const errors: any[] = json?.errors ?? [];
  if (errors.length) {
    if (errors.some((e) => e.type === 'RATE_LIMITED'))
      throw new GitHubError('GitHub rate limit reached', 'rate');
    if (errors.some((e) => e.type === 'NOT_FOUND') && !json.data?.repository)
      throw new GitHubError('Repository not found (or private)', 'notfound');
    if (!json.data) throw new GitHubError(errors[0]?.message ?? 'GraphQL error', 'other');
  }
  return json.data;
}

export function fetchRest(token?: string): Rest {
  return async (path) => {
    let res: Response;
    try {
      res = await fetch(`${API}${path}`, {
        headers: {
          Accept: 'application/vnd.github+json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
    } catch {
      throw new GitHubError('Could not reach api.github.com', 'network');
    }
    if (res.status === 401) throw new GitHubError('GitHub rejected the token', 'auth');
    if (res.status === 404) throw new GitHubError('Not found', 'notfound');
    if (res.status === 403 || res.status === 429) {
      const reset = res.headers.get('x-ratelimit-reset');
      throw new GitHubError(
        'GitHub rate limit reached (60 requests/hour without a token)',
        'rate',
        reset ? epochToIso(reset) : undefined,
      );
    }
    if (!res.ok) throw new GitHubError(`GitHub returned ${res.status}`, 'other');
    return res.json();
  };
}

function epochToIso(s: string): string {
  return new Date(Number(s) * 1000).toISOString();
}

// ---------------------------------------------------------------------------
// GraphQL (token) path
// ---------------------------------------------------------------------------

const ACTOR = '__typename login';

const PR_FIELDS = `
  number title url state createdAt closedAt mergedAt authorAssociation
  author { ${ACTOR} }
  mergedBy { ${ACTOR} }
  labels(first: 15) { nodes { name } }
  comments(first: 10) { nodes { createdAt authorAssociation author { ${ACTOR} } } }
  reviews(first: 10) { nodes { submittedAt createdAt authorAssociation author { ${ACTOR} } } }
  timelineItems(last: 2, itemTypes: [CLOSED_EVENT]) { nodes { ... on ClosedEvent { closer { __typename } } } }
`;

export const PRS_QUERY = `
query ContribLensPRs($owner: String!, $name: String!, $states: [PullRequestState!], $order: IssueOrderField!, $after: String, $n: Int!) {
  rateLimit { remaining resetAt }
  repository(owner: $owner, name: $name) {
    nameWithOwner
    pullRequests(first: $n, after: $after, states: $states, orderBy: { field: $order, direction: DESC }) {
      pageInfo { hasNextPage endCursor }
      nodes { ${PR_FIELDS} }
    }
  }
}`;

function actor(a: any): { login: string; isBot: boolean } | null {
  if (!a?.login) return null;
  return { login: a.login, isBot: isBotLogin(a.login, a.__typename) };
}

export function normaliseGraphQLPR(n: any): PR {
  const interactions: Interaction[] = [];
  for (const c of n.comments?.nodes ?? []) {
    const a = actor(c.author);
    if (a) interactions.push({ login: a.login, isBot: a.isBot, assoc: c.authorAssociation ?? null, at: c.createdAt });
  }
  for (const r of n.reviews?.nodes ?? []) {
    const a = actor(r.author);
    const at = r.submittedAt ?? r.createdAt;
    if (a && at) interactions.push({ login: a.login, isBot: a.isBot, assoc: r.authorAssociation ?? null, at });
  }
  interactions.sort((x, y) => x.at.localeCompare(y.at));
  const closers = (n.timelineItems?.nodes ?? []).map((t: any) => t?.closer?.__typename);
  return {
    number: n.number,
    title: n.title,
    url: n.url,
    author: actor(n.author),
    assoc: (n.authorAssociation as Assoc) ?? null,
    state: n.state,
    createdAt: n.createdAt,
    closedAt: n.closedAt ?? null,
    mergedAt: n.mergedAt ?? null,
    mergedBy: n.mergedBy?.login ?? null,
    closedByCommit: closers.includes('Commit'),
    labels: (n.labels?.nodes ?? []).map((l: any) => l.name),
    interactions,
  };
}

const isExternalAssoc = (a: Assoc | null) =>
  a === 'CONTRIBUTOR' || a === 'FIRST_TIME_CONTRIBUTOR' || a === 'FIRST_TIMER' || a === 'NONE';

export interface PRSample {
  decided: PR[];
  open: PR[];
  rateLimit: { remaining: number; resetAt: string } | null;
}

/**
 * Samples recently closed PRs until there are enough external ones to say
 * something (or a page budget runs out), plus the most recent open PRs.
 */
export async function samplePRsGraphQL(
  gql: GraphQL,
  owner: string,
  name: string,
  opts: { targetExternal?: number; maxPages?: number } = {},
): Promise<PRSample> {
  const target = opts.targetExternal ?? 40;
  const maxPages = opts.maxPages ?? 4;
  let rateLimit: PRSample['rateLimit'] = null;

  const page = async (states: string[], order: string, after: string | null) => {
    let n = 50;
    for (;;) {
      try {
        const data = await gql(PRS_QUERY, { owner, name, states, order, after, n });
        if (!data?.repository) throw new GitHubError('Repository not found (or private)', 'notfound');
        rateLimit = data.rateLimit ?? rateLimit;
        return data.repository.pullRequests;
      } catch (e) {
        // Very large repos occasionally time out (502) on 50 nodes; retry smaller.
        if (e instanceof GitHubError && e.kind === 'network' && n > 10) {
          n = Math.floor(n / 2);
          continue;
        }
        throw e;
      }
    }
  };

  const decided: PR[] = [];
  let after: string | null = null;
  for (let i = 0; i < maxPages; i++) {
    const conn = await page(['MERGED', 'CLOSED'], 'UPDATED_AT', after);
    decided.push(...conn.nodes.map(normaliseGraphQLPR));
    const ext = decided.filter((p) => p.author && !p.author.isBot && isExternalAssoc(p.assoc)).length;
    if (ext >= target || !conn.pageInfo.hasNextPage) break;
    after = conn.pageInfo.endCursor;
  }
  const openConn = await page(['OPEN'], 'CREATED_AT', null);
  const open = openConn.nodes.map(normaliseGraphQLPR);
  return { decided, open, rateLimit };
}

export const POLICY_FILES = {
  prt1: '.github/PULL_REQUEST_TEMPLATE.md',
  prt2: '.github/pull_request_template.md',
  prt3: 'PULL_REQUEST_TEMPLATE.md',
  prt4: 'docs/pull_request_template.md',
  ai1: 'AI_POLICY.md',
  ai2: '.github/AI_POLICY.md',
  ai3: 'AI_USAGE_POLICY.md',
  ag1: 'AGENTS.md',
  ag2: 'CLAUDE.md',
  ag3: '.github/copilot-instructions.md',
} as const;

const AGENT_KEYS = new Set(['ag1', 'ag2', 'ag3']);

export const POLICY_QUERY = `
query ContribLensPolicy($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    url
    defaultBranchRef { name }
    contributingGuidelines { body url }
    ${Object.entries(POLICY_FILES)
      .map(([k, p]) => `${k}: object(expression: "HEAD:${p}") { ... on Blob { text } }`)
      .join('\n    ')}
  }
}`;

export interface PolicyFiles {
  rules: PolicySource[];
  agentFiles: { path: string; url: string }[];
}

export async function fetchPolicyGraphQL(gql: GraphQL, owner: string, name: string): Promise<PolicyFiles> {
  const data = await gql(POLICY_QUERY, { owner, name });
  const repo = data?.repository;
  if (!repo) throw new GitHubError('Repository not found (or private)', 'notfound');
  const branch = repo.defaultBranchRef?.name ?? 'HEAD';
  const blob = (p: string) => `${repo.url}/blob/${branch}/${p}`;
  const rules: PolicySource[] = [];
  const agentFiles: PolicyFiles['agentFiles'] = [];
  const cg = repo.contributingGuidelines;
  if (cg?.body && cg.url) {
    rules.push({ path: pathFromBlobUrl(cg.url) ?? 'CONTRIBUTING.md', url: cg.url, text: cg.body });
  }
  for (const [k, p] of Object.entries(POLICY_FILES)) {
    const text: string | undefined = repo[k]?.text;
    if (text == null) continue;
    if (AGENT_KEYS.has(k)) agentFiles.push({ path: p, url: blob(p) });
    else rules.push({ path: p, url: blob(p), text });
  }
  return { rules, agentFiles };
}

function pathFromBlobUrl(url: string): string | null {
  const m = url.match(/\/blob\/[^/]+\/(.+)$/);
  return m ? decodeURIComponent(m[1]) : null;
}

// Used without a token, when we can't look the repo's labels up first.
const DEFAULT_FRIENDLY_LABELS = ['good first issue', 'good-first-issue', 'help wanted', 'beginner', 'easy'];

/** Label names that signal "suitable for a newcomer", strongest first. */
const FRIENDLY_PATTERNS = [
  /good[\s_-]*first[\s_-]*(issue|bug|pr|contribution)s?|first[\s_-]*timers?[\s_-]*only|first[\s_-]*contribution/i,
  /beginner|newcomer|starter|low[\s_-]*hanging|^e-easy$|difficulty[:\s/_-]*(easy|low|beginner)|^easy$|easy[\s_-]*(fix|pick)|^level:?\s*easy/i,
  /sprintable|^sprint/i,
  /help[\s_-]*wanted|contributions?[\s_-]*welcome|^up[\s_-]*for[\s_-]*grabs$|^pr welcome$/i,
];

export function pickFriendlyLabels(names: string[], max = 6): string[] {
  const picked: string[] = [];
  for (const re of FRIENDLY_PATTERNS) {
    for (const n of names) if (re.test(n) && !picked.includes(n)) picked.push(n);
  }
  return picked.slice(0, max);
}

export function friendlyIssueQuery(owner: string, name: string, labels = DEFAULT_FRIENDLY_LABELS): string {
  const base = `repo:${owner}/${name} is:issue is:open no:assignee sort:updated-desc label:`;
  // GitHub search queries are capped at 256 characters; drop labels until it fits.
  const ls = [...labels];
  let q = base + ls.map((l) => `"${l}"`).join(',');
  while (q.length > 256 && ls.length > 1) {
    ls.pop();
    q = base + ls.map((l) => `"${l}"`).join(',');
  }
  return q;
}

const LABEL_TERMS = ['good', 'first', 'easy', 'beginner', 'help', 'sprint', 'newcomer', 'starter', 'difficulty'];
export const LABELS_QUERY = `
query ContribLensLabels($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    ${LABEL_TERMS.map((t) => `${t}: labels(first: 30, query: "${t}") { nodes { name } }`).join('\n    ')}
  }
}`;

export const ISSUES_QUERY = `
query ContribLensIssues($q: String!) {
  search(query: $q, type: ISSUE, first: 25) {
    issueCount
    nodes {
      ... on Issue {
        number title url updatedAt
        labels(first: 6) { nodes { name } }
        comments(last: 8) { totalCount nodes { body createdAt author { login } } }
        timelineItems(last: 25, itemTypes: [CROSS_REFERENCED_EVENT, CONNECTED_EVENT]) {
          nodes {
            __typename
            ... on CrossReferencedEvent { willCloseTarget source { __typename ... on PullRequest { state } } }
            ... on ConnectedEvent { subject { __typename ... on PullRequest { state } } }
          }
        }
      }
    }
  }
}`;

const CLAIM_RE =
  /\b(i(?:'d| would) (?:like|love) to (?:work|take|tackle|pick|try)|can i (?:work|take|pick|try|tackle)|may i (?:work|take)|could i (?:work|take)|assign (?:this|it|me)|i(?:'m| am) (?:working|going to work) on|i(?:'ll| will) (?:work|take|pick)|let me (?:work|take|try)|working on (?:this|it)|\/assign|\/take|\/claim)\b/i;

export function classifyIssue(node: any, now = Date.now()): IssueLite {
  const prStates: string[] = [];
  for (const t of node.timelineItems?.nodes ?? []) {
    const pr = t?.source?.__typename === 'PullRequest' ? t.source : t?.subject?.__typename === 'PullRequest' ? t.subject : null;
    if (pr) prStates.push(pr.state);
  }
  const recentClaim = (node.comments?.nodes ?? []).find(
    (c: any) => CLAIM_RE.test(c.body ?? '') && now - Date.parse(c.createdAt) < 45 * 864e5,
  );
  let status: IssueLite['status'] = 'available';
  let note: string | undefined;
  if (prStates.includes('OPEN')) {
    status = 'has-open-pr';
    note = 'An open PR already references this issue';
  } else if (recentClaim) {
    status = 'claimed';
    note = `Claimed by @${recentClaim.author?.login ?? 'someone'} recently`;
  } else if (prStates.includes('MERGED')) {
    status = 'possibly-fixed';
    note = 'A merged PR references this issue';
  }
  return {
    number: node.number,
    title: node.title,
    url: node.url,
    updatedAt: node.updatedAt,
    comments: node.comments?.totalCount ?? 0,
    labels: (node.labels?.nodes ?? []).map((l: any) => l.name),
    status,
    note,
  };
}

export async function fetchIssuesGraphQL(gql: GraphQL, owner: string, name: string) {
  const lab = await gql(LABELS_QUERY, { owner, name });
  const names = new Set<string>();
  for (const t of LABEL_TERMS) for (const n of lab?.repository?.[t]?.nodes ?? []) names.add(n.name);
  const labels = pickFriendlyLabels([...names]);
  if (!labels.length) return { total: 0, issues: [] as IssueLite[], verified: true, labels };
  const data = await gql(ISSUES_QUERY, { q: friendlyIssueQuery(owner, name, labels) });
  const nodes = (data?.search?.nodes ?? []).filter((n: any) => n?.number);
  return { total: data?.search?.issueCount ?? 0, issues: nodes.map((n: any) => classifyIssue(n)), verified: true, labels };
}

// ---------------------------------------------------------------------------
// REST (no token) path – 60 requests/hour, so keep it to ~6 calls per repo.
// ---------------------------------------------------------------------------

export function normaliseRestPR(p: any): PR {
  const merged = !!p.merged_at;
  return {
    number: p.number,
    title: p.title,
    url: p.html_url,
    author: p.user ? { login: p.user.login, isBot: isBotLogin(p.user.login, p.user.type) } : null,
    assoc: p.author_association ?? null,
    state: p.state === 'open' ? 'OPEN' : merged ? 'MERGED' : 'CLOSED',
    createdAt: p.created_at,
    closedAt: p.closed_at ?? null,
    mergedAt: p.merged_at ?? null,
    mergedBy: null,
    closedByCommit: false,
    labels: (p.labels ?? []).map((l: any) => l.name),
    interactions: null,
  };
}

export async function samplePRsRest(rest: Rest, owner: string, name: string): Promise<PRSample> {
  const base = `/repos/${owner}/${name}/pulls`;
  const [closed, open] = await Promise.all([
    rest(`${base}?state=closed&sort=updated&direction=desc&per_page=100`),
    rest(`${base}?state=open&sort=created&direction=desc&per_page=50`),
  ]);
  return { decided: closed.map(normaliseRestPR), open: open.map(normaliseRestPR), rateLimit: null };
}

function decodeBase64Utf8(b64: string): string {
  const bin = atob(b64.replace(/\s/g, ''));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export async function fetchPolicyRest(rest: Rest, owner: string, name: string): Promise<PolicyFiles> {
  const profile = await rest(`/repos/${owner}/${name}/community/profile`).catch(() => null);
  const rules: PolicySource[] = [];
  const files = [profile?.files?.contributing, profile?.files?.pull_request_template].filter(Boolean);
  await Promise.all(
    files.map(async (f: any) => {
      if (!f.url?.startsWith(API)) return;
      try {
        const c = await rest(f.url.slice(API.length));
        if (c?.content) rules.push({ path: c.path, url: c.html_url, text: decodeBase64Utf8(c.content) });
      } catch {
        /* missing file – ignore */
      }
    }),
  );
  return { rules, agentFiles: [] };
}

export async function fetchIssuesRest(rest: Rest, owner: string, name: string) {
  const q = encodeURIComponent(friendlyIssueQuery(owner, name));
  const data = await rest(`/search/issues?q=${q}&per_page=20`);
  const issues: IssueLite[] = (data?.items ?? [])
    .filter((i: any) => !i.pull_request)
    .map((i: any) => ({
      number: i.number,
      title: i.title,
      url: i.html_url,
      updatedAt: i.updated_at,
      comments: i.comments ?? 0,
      labels: (i.labels ?? []).map((l: any) => l.name),
      status: 'unverified' as const,
    }));
  return { total: data?.total_count ?? 0, issues, verified: false, labels: DEFAULT_FRIENDLY_LABELS };
}
