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
  const result = await prisma.botSession.deleteMany({
    where: { updatedAt: { lt: new Date(Date.now() - olderThanMs) } },
  });
  return result.count;
}
