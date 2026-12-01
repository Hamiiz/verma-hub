import { prisma } from './prisma';

/**
 * Durable conversational state. Key format: `<telegramId>:<flow>` so a Fly
 * restart or a second instance never loses an in-progress wizard.
 */
export async function getSession<T extends object>(key: string, fallback: T): Promise<T> {
  const row = await prisma.botSession.findUnique({ where: { id: key } });
  if (!row || row.data === null || typeof row.data !== 'object' || Array.isArray(row.data)) {
    return fallback;
  }
  return { ...fallback, ...(row.data as Partial<T>) };
}

export async function setSession<T extends object>(key: string, data: T): Promise<void> {
  await prisma.botSession.upsert({
    where: { id: key },
    create: { id: key, domain: key.split(':')[1] ?? 'general', data: data as object },
    update: { data: data as object },
  });
}

export async function clearSession(key: string): Promise<void> {
  await prisma.botSession.deleteMany({ where: { id: key } });
}

export async function clearExpiredSessions(olderThanMs = 2 * 60 * 1000): Promise<number> {
  const now = Date.now();
  // Sessions carry their own TTL in `data.expiresAt`. Only collect rows that
  // have gone idle; then delete the ones whose TTL has actually elapsed. This
  // keeps longer-lived wizards (for example a multi-day OT edit) alive while
  // still reclaiming abandoned short-lived state.
  const stale = await prisma.botSession.findMany({
    where: { updatedAt: { lt: new Date(now - olderThanMs) } },
    select: { id: true, data: true },
  });
  const expired = stale.filter((row) => {
    const value = (row.data as { expiresAt?: unknown } | null)?.expiresAt;
    return typeof value !== 'number' || value <= now;
  });
  if (expired.length === 0) return 0;
  const result = await prisma.botSession.deleteMany({
    where: { id: { in: expired.map((row) => row.id) } },
  });
  return result.count;
}
