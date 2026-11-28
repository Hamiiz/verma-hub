import { env } from '../config/env';

interface CachedToken {
  token: string;
  scopes: string[];
  expiresAt: number;
}

const tokenCache = new Map<string, CachedToken>();

export interface ApiContext {
  username?: string | null;
  firstName?: string;
  lastName?: string;
  isAdminGroupMember?: boolean;
  chatId?: string;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly issues?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function tokenFor(telegramId: string, ctx: ApiContext): Promise<CachedToken> {
  const cached = tokenCache.get(telegramId);
  if (cached && cached.expiresAt > Date.now() + 30_000) return cached;

  const response = await fetch(`${env.API_BASE_URL}/internal/token`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-bot-secret': env.BOT_SERVICE_SECRET,
    },
    body: JSON.stringify({
      telegramId,
      username: ctx.username ?? null,
      firstName: ctx.firstName,
      lastName: ctx.lastName,
      isAdminGroupMember: ctx.isAdminGroupMember ?? false,
      chatId: ctx.chatId,
    }),
  });

  if (!response.ok) {
    throw new ApiError(response.status, 'TOKEN_ISSUE_FAILED', `Token issuance failed: ${response.status}`);
  }

  const body = (await response.json()) as { token: string; scopes: string[]; expiresIn: number };
  const result: CachedToken = {
    token: body.token,
    scopes: body.scopes,
    expiresAt: Date.now() + Math.max(60, body.expiresIn - 30) * 1000,
  };
  tokenCache.set(telegramId, result);
  return result;
}

export async function getScopes(telegramId: string, ctx: ApiContext): Promise<string[]> {
  return (await tokenFor(telegramId, ctx)).scopes;
}

export async function api<T>(
  telegramId: string,
  path: string,
  options: { method?: string; body?: unknown } = {},
  ctx: ApiContext = {},
): Promise<T> {
  const token = await tokenFor(telegramId, ctx);
  const response = await fetch(`${env.API_BASE_URL}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token.token}`,
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  const text = await response.text();
  const data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  if (!response.ok) {
    throw new ApiError(
      response.status,
      typeof data.error === 'string' ? data.error : 'API_ERROR',
      typeof data.message === 'string' ? data.message : `API request failed: ${response.status}`,
      data.issues,
    );
  }
  return data as T;
}
