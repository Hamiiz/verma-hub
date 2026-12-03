import { prisma } from '../infra/prisma';

export interface UserPatch {
  username?: string | null;
  firstName?: string;
  lastName?: string | null;
}

export async function ensureUser(telegramId: string | bigint, patch: UserPatch = {}) {
  const id = typeof telegramId === 'bigint' ? telegramId : BigInt(telegramId);
  return prisma.user.upsert({
    where: { telegramId: id },
    update: {
      username: patch.username ?? undefined,
      firstName: patch.firstName ?? undefined,
      lastName: patch.lastName === undefined ? undefined : patch.lastName,
    },
    create: {
      telegramId: id,
      username: patch.username ?? null,
      firstName: patch.firstName ?? 'Unknown',
      lastName: patch.lastName ?? null,
    },
  });
}

export async function getActiveScopes(telegramId: string | bigint): Promise<string[]> {
  const id = typeof telegramId === 'bigint' ? telegramId : BigInt(telegramId);
  const roles = await prisma.userRole.findMany({
    where: { telegramId: id, isActive: true },
    select: { scope: true },
  });
  return roles.map((r) => r.scope);
}

/** Telegram IDs holding an active role for a scope, newest grants included. */
export async function getActiveUsersWithScope(scope: string): Promise<string[]> {
  const roles = await prisma.userRole.findMany({
    where: { scope, isActive: true },
    select: { telegramId: true },
  });
  return roles.map((r) => r.telegramId.toString());
}
