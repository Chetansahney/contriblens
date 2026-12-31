import type { Request, TestTokenResponse } from './messages';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const input = $<HTMLInputElement>('token');
const save = $<HTMLButtonElement>('save');
const status = $('status');
const statusText = $('status-text');
const meter = $('meter');

const version = chrome.runtime.getManifest().version;
$('version').textContent = `v${version}`;

// Pre-fill the version so feedback says which build it is about.
const feedback = $<HTMLAnchorElement>('feedback');
feedback.href += `?${new URLSearchParams({ title: 'Feedback: ', body: `\n\n---\nContribLens v${version}` })}`;
// Edge has its own store, so don't send its users to Chrome's.
$('rate').hidden = navigator.userAgent.includes('Edg/');

function say(text: string, state: 'ok' | 'err' | 'idle' = 'idle') {
  statusText.textContent = text;
  status.className = `status ${state}`;
  if (state !== 'ok') meter.classList.remove('show');
}
const send = <T>(m: Request) => chrome.runtime.sendMessage(m) as Promise<T>;

function report(r: TestTokenResponse) {
  if (!r.ok) return say(r.message, 'err');
  say(`Connected as ${r.login}`, 'ok');
  $('meter-fill').style.width = `${Math.max(2, Math.round((r.remaining / r.limit) * 100))}%`;
  $('meter-text').textContent = `${r.remaining.toLocaleString()} / ${r.limit.toLocaleString()} requests left`;
  meter.classList.add('show');
}

async function init() {
  const { token } = (await chrome.storage.local.get('token')) as { token?: string };
  if (token) {
    input.value = token;
    say('Checking token…');
    report(await send<TestTokenResponse>({ type: 'testToken', token }));
  } else {
    say('No token: basic mode, 60 requests an hour');
  }
}

async function saveToken() {
  const token = input.value.trim();
  if (!token) return say('Paste a token first', 'err');
  save.disabled = true;
  say('Checking token…');
  const r = await send<TestTokenResponse>({ type: 'testToken', token });
  save.disabled = false;
  if (!r.ok) return report(r);
  await chrome.storage.local.set({ token });
  await send({ type: 'clearCache' });
  report(r);
}

save.addEventListener('click', saveToken);
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') saveToken();
});

$('remove').addEventListener('click', async () => {
  await chrome.storage.local.remove('token');
  await send({ type: 'clearCache' });
  input.value = '';
  say('Token removed: basic mode, 60 requests an hour');
});

$('clear').addEventListener('click', async () => {
  await send({ type: 'clearCache' });
  const prev = statusText.textContent;
  const cls = status.className;
  statusText.textContent = 'Cached reports cleared';
  setTimeout(() => {
    statusText.textContent = prev;
    status.className = cls;
  }, 1800);
});

init();
