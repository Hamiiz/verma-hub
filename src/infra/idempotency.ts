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
    if (existing && existing.expiresAt > now) return false;
    // The row is gone or its lease expired; take the key again. deleteMany is
    // conditional so two workers racing for the same expired key cannot both
    // win.
    const cleared = await prisma.idempotencyKey.deleteMany({
      where: { key, expiresAt: { lte: now } },
    });
    if (cleared.count === 0) return false;
    try {
      await prisma.idempotencyKey.create({ data: { key, value: value ?? null, expiresAt } });
      return true;
    } catch {
      return false;
    }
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
