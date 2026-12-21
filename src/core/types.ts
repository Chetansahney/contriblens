export type Assoc =
  | 'OWNER'
  | 'MEMBER'
  | 'COLLABORATOR'
  | 'CONTRIBUTOR'
  | 'FIRST_TIME_CONTRIBUTOR'
  | 'FIRST_TIMER'
  | 'MANNEQUIN'
  | 'NONE';

export interface Interaction {
  login: string;
  isBot: boolean;
  assoc: Assoc | null;
  at: string;
}

/** A pull request normalised from either the GraphQL or the REST API. */
export interface PR {
  number: number;
  title: string;
  url: string;
  /** null when the author account was deleted ("ghost"). */
  author: { login: string; isBot: boolean } | null;
  assoc: Assoc | null;
  state: 'OPEN' | 'CLOSED' | 'MERGED';
  createdAt: string;
  closedAt: string | null;
  mergedAt: string | null;
  mergedBy: string | null;
  /** Closed by a commit (merge bots, ghstack, "Fixes #" pushes) rather than a merge. */
  closedByCommit: boolean;
  labels: string[];
  /** Comments and reviews, oldest first. Only present with a token (GraphQL). */
  interactions: Interaction[] | null;
}

export interface PolicySource {
  path: string;
  url: string; // blob URL, without a line anchor
  text: string;
}

export interface PolicyQuote {
  text: string;
  url: string; // blob URL with #Lnn
  file: string;
  line: number;
}

/**
 * prohibited: AI contributions are banned outright (perhaps with narrow exceptions).
 * disclosure: AI use is allowed but must be disclosed.
 * restricted: AI use is allowed within stated limits (no one-shot PRs, must understand the code…).
 * welcome: AI use is explicitly welcome, with no limits or disclosure required.
 */
export type AiStance = 'prohibited' | 'disclosure' | 'restricted' | 'welcome' | 'mentioned' | 'none';

export interface PolicyReport {
  /** stance is the strictest rule found; disclosure is set whenever a disclosure rule exists too. */
  ai: { stance: AiStance; disclosure: boolean; quotes: PolicyQuote[] };
  cla: PolicyQuote[];
  issueFirst: PolicyQuote[];
  /** Files written for AI agents (AGENTS.md etc.) – listed, never parsed as rules. */
  agentFiles: { path: string; url: string }[];
  sources: { path: string; url: string }[];
}

export type IssueStatus = 'available' | 'claimed' | 'has-open-pr' | 'possibly-fixed' | 'unverified';

export interface IssueLite {
  number: number;
  title: string;
  url: string;
  updatedAt: string;
  comments: number;
  labels: string[];
  status: IssueStatus;
  note?: string;
}

export interface IssuesReport {
  /** Open, unassigned issues carrying a beginner-friendly label. */
  total: number;
  checked: number;
  available: IssueLite[];
  claimed: number;
  withOpenPr: number;
  /** false when we could not check linked PRs (no token). */
  verified: boolean;
  /** The labels that were searched. */
  labels: string[];
}

export type Tone = 'good' | 'mixed' | 'bad' | 'unknown';

export interface Report {
  repo: string;
  generatedAt: string;
  mode: 'full' | 'basic';
  sample: {
    decided: number;
    open: number;
    externalDecided: number;
    from: string | null;
    to: string | null;
  };
  acceptance: {
    rate: number | null;
    accepted: number;
    decided: number;
    low: number | null;
    high: number | null;
  };
  insiderAcceptance: { rate: number | null; decided: number };
  externalShare: number | null;
  firstResponse: {
    medianHours: number | null;
    responded: number;
    /** External PRs at least 7 days old. */
    eligible: number;
    within7d: number | null;
  } | null;
  timeToMerge: { medianDays: number | null; n: number };
  maintainers: { count: number; logins: string[] } | null;
  /** Open outside PRs at least 7 days old that still have no human reply. */
  waiting: {
    count: number;
    eligible: number;
    examples: { number: number; title: string; url: string; ageDays: number }[];
  } | null;
  verdict: { label: string; tone: Tone; reasons: string[] };
  policies: PolicyReport;
  issues: IssuesReport;
  rateLimit: { remaining: number; resetAt: string } | null;
  warnings: string[];
}
