import type { NextFunction, Request, Response } from 'express';
import { envSuperAdminScopes } from '../domain/appAccess';
import { SCOPES } from '../domain/scopes';
import { getActiveScopes } from '../domain/users';
import { env } from '../config/env';
import { hasScope, issueToken, verifyToken, type AccessClaims } from '../infra/tokens';
import { HttpError } from './http';

export interface AuthenticatedRequest extends Request {
  claims?: AccessClaims;
}

export function claimsOf(req: Request): AccessClaims {
  const claims = (req as AuthenticatedRequest).claims;
  if (!claims) throw new HttpError(401, 'Authentication required', 'UNAUTHORIZED');
  return claims;
}

export function authenticate(req: Request, _res: Response, next: NextFunction): void {
  const header = req.header('authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) {
    next(new HttpError(401, 'Bearer token required', 'UNAUTHORIZED'));
    return;
  }
  try {
    (req as AuthenticatedRequest).claims = verifyToken(match[1]);
    next();
  } catch {
    next(new HttpError(401, 'Invalid or expired token', 'UNAUTHORIZED'));
  }
}

export function requireScope(scope: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      const claims = claimsOf(req);
      if (!hasScope(claims, scope)) {
        next(new HttpError(403, `Missing required scope: ${scope}`, 'FORBIDDEN'));
        return;
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requireBotSecret(req: Request, _res: Response, next: NextFunction): void {
  const provided = req.header('x-bot-secret') ?? '';
  const expected = env.BOT_SERVICE_SECRET;
  if (!expected || provided !== expected) {
    next(new HttpError(401, 'Invalid bot secret', 'UNAUTHORIZED'));
    return;
  }
  next();
}

export async function issueBotToken(
  telegramId: string,
  requestedScopes?: string[],
  extras: Partial<Pick<AccessClaims, 'isAdminGroupMember' | 'chatId' | 'username' | 'firstName' | 'lastName'>> = {},
) {
  const dbScopes = await getActiveScopes(telegramId);
  // Environment super admins hold every scope even before the role seed runs.
  const granted = Array.from(
    new Set([SCOPES.USER, ...dbScopes, ...envSuperAdminScopes(telegramId)]),
  );
  const scopes = requestedScopes
    ? granted.filter((s) => requestedScopes.includes(s))
    : granted;

  const claims: AccessClaims = {
    telegramId,
    scopes,
    isAdminGroupMember: extras.isAdminGroupMember ?? false,
    chatId: extras.chatId,
    username: extras.username,
    firstName: extras.firstName,
    lastName: extras.lastName,
  };

  return {
    token: issueToken(claims),
    scopes,
    expiresIn: env.TOKEN_TTL_SECONDS,
  };
}
