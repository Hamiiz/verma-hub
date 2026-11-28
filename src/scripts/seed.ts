import { env } from '../config/env';
import { SCOPES } from '../domain/scopes';
import { ensureUser } from '../domain/users';
import { prisma, disconnect } from '../infra/prisma';
import { logger } from '../infra/logger';

export function adminIds(): string[] {
  return Array.from(
    new Set(
      [env.INITIAL_ADMIN_IDS, env.ADMIN_IDS]
        .flatMap((value) => value.split(','))
        .map((value) => value.trim())
        .filter((value) => /^\d+$/.test(value)),
    ),
  );
}

export async function seed(): Promise<void> {
  const ids = adminIds();
  if (ids.length === 0) {
    logger.warn('No admin IDs configured; skipping role seed');
    return;
  }

  for (const telegramId of ids) {
    await ensureUser(telegramId, { firstName: 'Admin' });
    for (const scope of [
      SCOPES.PLATFORM_ADMIN,
      SCOPES.INCENTIVE_ADMIN,
      SCOPES.FEEDBACK_ADMIN,
      SCOPES.OVERTIME_ADMIN,
    ]) {
      await prisma.userRole.upsert({
        where: { telegramId_scope: { telegramId: BigInt(telegramId), scope } },
        update: { isActive: true },
        create: { telegramId: BigInt(telegramId), scope, isActive: true },
      });
    }
  }
  logger.info({ count: ids.length }, 'Admin roles seeded');
}

const isMain = require.main === module;
if (isMain) {
  seed()
    .catch((error) => {
      logger.error({ err: error }, 'Seed failed');
      process.exitCode = 1;
    })
    .finally(() => disconnect());
}
