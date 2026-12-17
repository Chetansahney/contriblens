import { analyse } from './analyze';
import {
  fetchIssuesGraphQL,
  fetchIssuesRest,
  fetchPolicyGraphQL,
  fetchPolicyRest,
  GitHubError,
  samplePRsGraphQL,
  samplePRsRest,
  type GraphQL,
  type PolicyFiles,
  type Rest,
} from './github';
import { analysePolicies } from './policy';
import type { IssueLite, Report } from './types';

export interface Transports {
  /** Present when the user configured a token. */
  gql?: GraphQL;
  rest: Rest;
}

export async function buildReport(t: Transports, owner: string, name: string): Promise<Report> {
  const full = !!t.gql;
  const warnings: string[] = [];

  const prsP = full ? samplePRsGraphQL(t.gql!, owner, name) : samplePRsRest(t.rest, owner, name);
  const policyP: Promise<PolicyFiles> = (full ? fetchPolicyGraphQL(t.gql!, owner, name) : fetchPolicyRest(t.rest, owner, name)).catch(
    (e) => {
      if (e instanceof GitHubError && (e.kind === 'auth' || e.kind === 'notfound')) throw e;
      warnings.push('Could not load contribution guidelines.');
      return { rules: [], agentFiles: [] };
    },
  );
  const issuesP: Promise<{ total: number; issues: IssueLite[]; verified: boolean; labels: string[] }> = (full ? fetchIssuesGraphQL(t.gql!, owner, name) : fetchIssuesRest(t.rest, owner, name)).catch(() => {
    warnings.push('Could not search for beginner-friendly issues (search is rate limited).');
    return { total: 0, issues: [] as IssueLite[], verified: false, labels: [] as string[] };
  });

  const [prs, policy, issues] = await Promise.all([prsP, policyP, issuesP]);

  return analyse({
    repo: `${owner}/${name}`,
    decided: prs.decided,
    open: prs.open,
    mode: full ? 'full' : 'basic',
    policies: analysePolicies(policy.rules, policy.agentFiles),
    issues: {
      total: issues.total,
      checked: issues.issues.length,
      available: issues.issues.filter((i) => i.status === 'available' || i.status === 'unverified').slice(0, 5),
      claimed: issues.issues.filter((i) => i.status === 'claimed').length,
      withOpenPr: issues.issues.filter((i) => i.status === 'has-open-pr').length,
      verified: issues.verified,
      labels: issues.labels,
    },
    rateLimit: prs.rateLimit,
    warnings,
  });
}
