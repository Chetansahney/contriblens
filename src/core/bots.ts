// Accounts that comment on PRs automatically. Their comments must not count as
// a maintainer "response", and their PRs are not external contributions.
const KNOWN_BOTS = new Set(
  [
    'pytorchmergebot',
    'pytorch-bot',
    'facebook-github-bot',
    'meta-cla',
    'codecov',
    'codecov-commenter',
    'netlify',
    'vercel',
    'github-actions',
    'dependabot',
    'renovate',
    'pre-commit-ci',
    'sonarcloud',
    'sonarqubecloud',
    'coveralls',
    'mergify',
    'stale',
    'allcontributors',
    'review-notebook-app',
    'lgtm-com',
    'codspeed-hq',
    'meeseeksmachine',
    'pep8speaks',
    'googlebot',
    'google-cla',
    'cla-checker-service',
    'claassistant',
    'cla-bot',
    'linux-foundation-easycla',
    'k8s-ci-robot',
    'k8s-triage-robot',
    'openshift-ci',
    'copilot-pull-request-reviewer',
    'copilot',
    'coderabbitai',
    'gemini-code-assist',
    'sourcery-ai',
    'changeset-bot',
    'welcome',
    'boring-cyborg',
    'azure-pipelines',
    'read-the-docs-community',
    'readthedocs',
    'cla-assistant',
    // rust-lang: plain user accounts that post automatic comments
    'rustbot',
    'rust-log-analyzer',
    'rust-timer',
    'bors',
  ].map((s) => s.toLowerCase()),
);

export function isBotLogin(login: string, typename?: string | null): boolean {
  if (typename === 'Bot') return true;
  const l = login.toLowerCase();
  if (l.endsWith('[bot]')) return true;
  if (KNOWN_BOTS.has(l)) return true;
  // "pytorchbot", "scikit-learn-bot", "k8s-ci-robot", "rust-highfive-bot"…
  // A bare "bot" suffix also matches surnames such as Talbot, so require a
  // separator or a project-ish prefix.
  return (
    /(^|[-_.])(bot|robot)$/.test(l) ||
    /(merge|ci|py|torch|test|build|release|doc|docs|deploy|auto|sync|triage|label|github|git|lint|format|bench|cla)bot$/.test(l)
  );
}
