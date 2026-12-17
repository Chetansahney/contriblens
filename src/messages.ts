import type { ErrorKind } from './core/github';
import type { Report } from './core/types';

export type Request =
  | { type: 'analyze'; owner: string; name: string; force?: boolean }
  | { type: 'testToken'; token: string }
  | { type: 'clearCache' }
  | { type: 'openOptions' };

export type AnalyzeResponse =
  | { ok: true; report: Report; cachedAt: number; fromCache: boolean }
  | { ok: false; error: { kind: ErrorKind; message: string; resetAt?: string }; hasToken: boolean };

export type TestTokenResponse =
  | { ok: true; login: string; remaining: number; limit: number }
  | { ok: false; message: string };
