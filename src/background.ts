// Service worker: talks to the GitHub API and caches reports, so content
// scripts never see the token.
import { fetchGraphQL, fetchRest, GitHubError } from './core/github';
import { buildReport } from './core/report';
import type { Report } from './core/types';
import type { AnalyzeResponse, Request, TestTokenResponse } from './messages';

const TTL_MS = 6 * 60 * 60 * 1000;
const MAX_CACHED = 60;

interface Cached {
  at: number;
  report: Report;
}

const inflight = new Map<string, Promise<AnalyzeResponse>>();

async function getToken(): Promise<string | undefined> {
  const { token } = await chrome.storage.local.get('token');
  return typeof token === 'string' && token.trim() ? token.trim() : undefined;
}

async function pruneCache() {
  const all = await chrome.storage.local.get(null);
  const entries = Object.entries(all).filter(([k]) => k.startsWith('report:')) as [string, Cached][];
  if (entries.length <= MAX_CACHED) return;
  entries.sort((a, b) => a[1].at - b[1].at);
  await chrome.storage.local.remove(entries.slice(0, entries.length - MAX_CACHED).map(([k]) => k));
}

async function analyze(owner: string, name: string, force: boolean): Promise<AnalyzeResponse> {
  const token = await getToken();
  const mode = token ? 'full' : 'basic';
  const key = `report:${owner}/${name}`.toLowerCase();

  if (!force) {
    const cached = (await chrome.storage.local.get(key))[key] as Cached | undefined;
    if (cached && Date.now() - cached.at < TTL_MS && cached.report.mode === mode) {
      return { ok: true, report: cached.report, cachedAt: cached.at, fromCache: true };
    }
  }

  try {
    const report = await buildReport({ gql: token ? fetchGraphQL(token) : undefined, rest: fetchRest(token) }, owner, name);
    const at = Date.now();
    await chrome.storage.local.set({ [key]: { at, report } satisfies Cached });
    pruneCache().catch(() => {});
    return { ok: true, report, cachedAt: at, fromCache: false };
  } catch (e) {
    const err =
      e instanceof GitHubError
        ? { kind: e.kind, message: e.message, resetAt: e.resetAt }
        : { kind: 'other' as const, message: e instanceof Error ? e.message : String(e) };
    return { ok: false, error: err, hasToken: !!token };
  }
}

async function testToken(token: string): Promise<TestTokenResponse> {
  try {
    const data = await fetchGraphQL(token.trim())('query { viewer { login } rateLimit { remaining limit } }', {});
    return { ok: true, login: data.viewer.login, remaining: data.rateLimit.remaining, limit: data.rateLimit.limit };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

chrome.runtime.onMessage.addListener((msg: Request, _sender, sendResponse) => {
  switch (msg?.type) {
    case 'analyze': {
      const id = `${msg.owner}/${msg.name}`.toLowerCase();
      let p = inflight.get(id);
      if (!p || msg.force) {
        p = analyze(msg.owner, msg.name, !!msg.force).finally(() => inflight.delete(id));
        inflight.set(id, p);
      }
      p.then(sendResponse);
      return true; // async response
    }
    case 'testToken':
      testToken(msg.token).then(sendResponse);
      return true;
    case 'clearCache':
      chrome.storage.local.get(null).then(async (all) => {
        await chrome.storage.local.remove(Object.keys(all).filter((k) => k.startsWith('report:')));
        sendResponse({ ok: true });
      });
      return true;
    case 'openOptions':
      chrome.runtime.openOptionsPage();
      return false;
  }
  return false;
});

chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') chrome.runtime.openOptionsPage();
});
