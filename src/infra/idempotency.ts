import { prisma } from './prisma';

/**
 * Durable equivalent of Django's cache.add(key, value, timeout). Returns true
 * only when the key was free; callers treat false as "duplicate, ignore".
 */
export async function once(key: string, ttlMs: number, value?: string): Promise<boolean> {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlMs);
  try {
    await prisma.idempotencyKey.create({ data: { key, value: value ?? null, expiresAt } });
    return true;
  } catch {
    const existing = await prisma.idempotencyKey.findUnique({ where: { key } });
    return !!existing && existing.expiresAt > now;
  }
}

export async function release(key: string): Promise<void> {
  await prisma.idempotencyKey.deleteMany({ where: { key } });
}

export async function purgeExpired(): Promise<number> {
  const result = await prisma.idempotencyKey.deleteMany({
    where: { expiresAt: { lte: new Date() } },
  });
  return result.count;
}
