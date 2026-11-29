import { COPY } from './copy';

export interface Session {
  token: string;
  scopes: string[];
  telegramId: string;
  expiresAt: number;
}

interface TokenResponse {
  token: string;
  scopes: string[];
  telegramId: string;
  expiresIn: number;
}

let initData: string | null = null;
let session: Session | null = null;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly issues?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function currentSession(): Session | null {
  return session;
}

export function clearSession(): void {
  session = null;
}

export async function signIn(value: string): Promise<Session> {
  initData = value;
  return refreshSession();
}

export async function refreshSession(): Promise<Session> {
  if (!initData) throw new ApiError(401, 'NO_INIT_DATA', COPY.telegramRequired);
  const response = await fetch('/auth/miniapp', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ initData }),
  });
  if (!response.ok) {
    throw new ApiError(response.status, 'AUTH_FAILED', COPY.authFailed);
  }
  const body = (await response.json()) as TokenResponse;
  session = {
    token: body.token,
    scopes: body.scopes,
    telegramId: body.telegramId,
    expiresAt: Date.now() + body.expiresIn * 1000,
  };
  return session;
}

export async function validSession(): Promise<Session> {
  if (session && session.expiresAt > Date.now() + 30_000) return session;
  return refreshSession();
}

async function authorizedFetch(path: string, init: RequestInit = {}, allowRetry = true): Promise<Response> {
  const active = await validSession();
  const headers = new Headers(init.headers);
  headers.set('authorization', `Bearer ${active.token}`);
  if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');

  const response = await fetch(path, { ...init, headers });
  if (response.status === 401 && allowRetry) {
    clearSession();
    return authorizedFetch(path, init, false);
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as {
      code?: string;
      error?: string;
      message?: string;
      issues?: unknown;
    };
    throw new ApiError(
      response.status,
      body.error ?? body.code ?? 'REQUEST_FAILED',
      body.message ?? COPY.requestFailed,
      body.issues,
    );
  }
  return response;
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await authorizedFetch(path, init);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export async function apiText(path: string, init: RequestInit = {}): Promise<string> {
  const response = await authorizedFetch(path, init);
  return response.text();
}
