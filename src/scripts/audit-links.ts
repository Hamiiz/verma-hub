import { PrismaClient } from '@prisma/client';
import { env } from '../config/env';
import { disconnect, prisma } from '../infra/prisma';
import { logger } from '../infra/logger';

interface DuplicateReport {
  source: string;
  kind: string;
  rows: Array<Record<string, unknown>>;
}

async function auditTarget(): Promise<DuplicateReport[]> {
  const telegramDuplicates = await prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
    'SELECT "telegramId", COUNT(*)::int AS count FROM "incentive_links" GROUP BY "telegramId" HAVING COUNT(*) > 1',
  );
  const employeeDuplicates = await prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
    'SELECT "employeeId", COUNT(*)::int AS count FROM "incentive_links" GROUP BY "employeeId" HAVING COUNT(*) > 1',
  );
  return [
    { source: 'verma-hub', kind: 'telegramId with multiple nameIds', rows: telegramDuplicates },
    { source: 'verma-hub', kind: 'nameId with multiple telegramIds', rows: employeeDuplicates },
  ];
}

async function auditLegacy(): Promise<DuplicateReport[]> {
  if (!env.LEGACY_INCENTIVE_DATABASE_URL) return [];
  const legacy = new PrismaClient({
    datasources: { db: { url: env.LEGACY_INCENTIVE_DATABASE_URL } },
  });
  try {
    const telegramDuplicates = await legacy.$queryRawUnsafe<Array<Record<string, unknown>>>(
      'SELECT "telegramId", COUNT(*)::int AS count FROM "users" WHERE "telegramId" IS NOT NULL GROUP BY "telegramId" HAVING COUNT(*) > 1',
    );
    const nameDuplicates = await legacy.$queryRawUnsafe<Array<Record<string, unknown>>>(
      'SELECT "nameId", COUNT(*)::int AS count FROM "users" GROUP BY "nameId" HAVING COUNT(*) > 1',
    );
    const aliasConflicts = await legacy.$queryRawUnsafe<Array<Record<string, unknown>>>(
      'SELECT "alias", COUNT(DISTINCT "userId")::int AS owners FROM "user_aliases" GROUP BY "alias" HAVING COUNT(DISTINCT "userId") > 1',
    );
    return [
      { source: 'legacy-incentivize', kind: 'telegramId with multiple nameIds', rows: telegramDuplicates },
      { source: 'legacy-incentivize', kind: 'duplicate nameId', rows: nameDuplicates },
      { source: 'legacy-incentivize', kind: 'alias mapped to multiple users', rows: aliasConflicts },
    ];
  } finally {
    await legacy.$disconnect();
  }
}

export async function auditLinks(): Promise<boolean> {
  const reports = [...(await auditTarget()), ...(await auditLegacy())];
  const violations = reports.filter((r) => r.rows.length > 0);

  for (const report of reports) {
    if (report.rows.length === 0) {
      logger.info({ source: report.source, kind: report.kind }, 'Audit passed');
    } else {
      logger.error({ source: report.source, kind: report.kind, rows: report.rows }, 'Audit violation');
    }
  }
  return violations.length === 0;
}

const isMain = require.main === module;
if (isMain) {
  auditLinks()
    .then((ok) => {
      if (!ok) {
        logger.error('Strict 1:1 invariant violated — migration blocked');
        process.exitCode = 1;
      } else {
        logger.info('Strict 1:1 invariant holds');
      }
    })
    .catch((error) => {
      logger.error({ err: error }, 'Audit failed');
      process.exitCode = 1;
    })
    .finally(() => disconnect());
}
