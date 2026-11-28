/**
 * One-off, read-only-by-default migration from the legacy incentivize database.
 * Run `npm run audit:links` first; this script re-runs the 1:1 audit itself.
 * Pass --apply to write into Verma Hub. Source databases are never modified.
 */
import { PrismaClient } from '@prisma/client';
import { env } from '../config/env';
import { SCOPES } from '../domain/scopes';
import { ensureUser } from '../domain/users';
import { disconnect, prisma } from '../infra/prisma';
import { logger } from '../infra/logger';
import { auditLinks } from './audit-links';

interface LegacyUser {
  id: number;
  telegramId: string | null;
  username: string | null;
  nameId: string;
  fullName: string;
  firstName: string;
  fatherName: string;
  grandfatherName: string;
  isLinked: boolean;
  isArchived: boolean;
  linkedAt: Date | null;
}

interface LegacyIncentive {
  id: number;
  userId: number;
  month: string;
  amount: number;
  currency: string;
  createdAt: Date;
}

interface LegacyAlias {
  id: number;
  userId: number;
  alias: string;
}

interface LegacyAdmin {
  id: number;
  telegramId: string;
  name: string;
  isActive: boolean;
}

interface LegacyNotification {
  id: number;
  type: string;
  month: string | null;
  message: string | null;
  sentAt: Date;
  processedBy: string;
  successCount: number;
  failCount: number;
}

export async function migrateIncentive(apply: boolean): Promise<Record<string, number>> {
  if (!env.LEGACY_INCENTIVE_DATABASE_URL) {
    throw new Error('LEGACY_INCENTIVE_DATABASE_URL must be set');
  }

  const ok = await auditLinks();
  if (!ok) throw new Error('Strict 1:1 audit failed — migration aborted');

  const legacy = new PrismaClient({
    datasources: { db: { url: env.LEGACY_INCENTIVE_DATABASE_URL } },
  });

  const counts: Record<string, number> = {
    employees: 0,
    links: 0,
    aliases: 0,
    incentives: 0,
    admins: 0,
    notifications: 0,
  };

  try {
    const users = await legacy.$queryRawUnsafe<LegacyUser[]>('SELECT * FROM "users" ORDER BY "id"');
    const incentives = await legacy.$queryRawUnsafe<LegacyIncentive[]>('SELECT * FROM "incentives" ORDER BY "id"');
    const aliases = await legacy.$queryRawUnsafe<LegacyAlias[]>('SELECT * FROM "user_aliases" ORDER BY "id"');
    const admins = await legacy.$queryRawUnsafe<LegacyAdmin[]>('SELECT * FROM "admins" ORDER BY "id"');
    const notifications = await legacy.$queryRawUnsafe<LegacyNotification[]>(
      'SELECT * FROM "notifications" ORDER BY "id"',
    );

    counts.employees = users.length;
    counts.links = users.filter((u) => u.isLinked && u.telegramId).length;
    counts.aliases = aliases.length;
    counts.incentives = incentives.length;
    counts.admins = admins.length;
    counts.notifications = notifications.length;

    logger.info({ counts, mode: apply ? 'APPLY' : 'DRY_RUN' }, 'Legacy incentive inventory');
    if (!apply) return counts;

    const idMap = new Map<number, number>();
    for (const user of users) {
      const employee = await prisma.employee.upsert({
        where: { nameId: user.nameId.toUpperCase() },
        update: {
          fullName: user.fullName,
          firstName: user.firstName,
          fatherName: user.fatherName,
          grandfatherName: user.grandfatherName,
          isArchived: user.isArchived,
        },
        create: {
          nameId: user.nameId.toUpperCase(),
          fullName: user.fullName,
          firstName: user.firstName,
          fatherName: user.fatherName,
          grandfatherName: user.grandfatherName,
          isArchived: user.isArchived,
        },
      });
      idMap.set(user.id, employee.id);

      if (user.isLinked && user.telegramId) {
        await ensureUser(user.telegramId, {
          username: user.username,
          firstName: user.firstName,
        });
        await prisma.incentiveLink.upsert({
          where: { telegramId: BigInt(user.telegramId) },
          update: {
            employeeId: employee.id,
            isLinked: true,
            linkedAt: user.linkedAt,
            telegramUsername: user.username,
          },
          create: {
            telegramId: BigInt(user.telegramId),
            employeeId: employee.id,
            isLinked: true,
            linkedAt: user.linkedAt,
            telegramUsername: user.username,
          },
        });
      }
    }

    for (const alias of aliases) {
      const employeeId = idMap.get(alias.userId);
      if (!employeeId) continue;
      await prisma.employeeAlias.upsert({
        where: { alias: alias.alias.toUpperCase() },
        update: { employeeId },
        create: { alias: alias.alias.toUpperCase(), employeeId },
      });
    }

    for (const incentive of incentives) {
      const employeeId = idMap.get(incentive.userId);
      if (!employeeId) continue;
      await prisma.incentive.upsert({
        where: { employeeId_month: { employeeId, month: incentive.month } },
        update: { amount: incentive.amount, currency: incentive.currency },
        create: {
          employeeId,
          month: incentive.month,
          amount: incentive.amount,
          currency: incentive.currency,
        },
      });
    }

    for (const admin of admins) {
      await ensureUser(admin.telegramId, { firstName: admin.name });
      for (const scope of [SCOPES.PLATFORM_ADMIN, SCOPES.INCENTIVE_ADMIN]) {
        await prisma.userRole.upsert({
          where: { telegramId_scope: { telegramId: BigInt(admin.telegramId), scope } },
          update: { isActive: admin.isActive },
          create: { telegramId: BigInt(admin.telegramId), scope, isActive: admin.isActive },
        });
      }
    }

    for (const notification of notifications) {
      const existing = await prisma.notification.findFirst({
        where: {
          type: notification.type,
          month: notification.month,
          message: notification.message,
          processedBy: notification.processedBy,
          sentAt: notification.sentAt,
        },
      });
      if (existing) continue;
      await prisma.notification.create({
        data: {
          type: notification.type,
          month: notification.month,
          message: notification.message,
          processedBy: notification.processedBy,
          successCount: notification.successCount,
          failCount: notification.failCount,
          sentAt: notification.sentAt,
        },
      });
    }

    logger.info({ counts }, 'Legacy incentive migration complete');
    return counts;
  } finally {
    await legacy.$disconnect();
  }
}

const isMain = require.main === module;
if (isMain) {
  const apply = process.argv.includes('--apply');
  migrateIncentive(apply)
    .catch((error) => {
      logger.error({ err: error }, 'Migration failed');
      process.exitCode = 1;
    })
    .finally(() => disconnect());
}
