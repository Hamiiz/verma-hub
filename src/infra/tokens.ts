import jwt from 'jsonwebtoken';
import { env } from '../config/env';

export interface AccessClaims {
  telegramId: string;
  scopes: string[];
  isAdminGroupMember?: boolean;
  chatId?: string;
  username?: string | null;
  firstName?: string;
  lastName?: string;
}

export function issueToken(claims: AccessClaims): string {
  const secret = env.JWT_SECRET || 'development-only-secret';
  return jwt.sign(claims, secret, {
    expiresIn: env.TOKEN_TTL_SECONDS,
    subject: claims.telegramId,
  });
}

export function verifyToken(token: string): AccessClaims {
  const secret = env.JWT_SECRET || 'development-only-secret';
  const decoded = jwt.verify(token, secret);
  if (typeof decoded === 'string') throw new Error('Invalid token payload');
  return decoded as unknown as AccessClaims;
}

export function hasScope(claims: AccessClaims, scope: string): boolean {
  // Scopes are explicit. Environment super admins receive every scope when the
  // token is issued, so platform_admin never implies app access on its own.
  return claims.scopes.includes(scope);
}
