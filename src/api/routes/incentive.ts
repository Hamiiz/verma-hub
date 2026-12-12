import { randomUUID } from 'node:crypto';
import { existsSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { SCOPES } from '../../domain/scopes';
import { envSuperAdminIds, isEnvSuperAdmin } from '../../domain/appAccess';
import { ensureUser } from '../../domain/users';
import {
  closestNameIds,
  generateNameIdVariants,
  parseFullName,
} from '../../domain/incentive/nameId';
import {
  UploadParseError,
  incentiveService,
  monthSortKey,
  normalizeMonthKey,
} from '../../domain/incentive/service';
import {
  ReconciliationError,
  reconciliationService,
} from '../../domain/incentive/reconciliation';
import { prisma } from '../../infra/prisma';
import { authenticate, claimsOf, requireScope } from '../auth';
import { HttpError, asyncRoute } from '../http';

export const incentiveRouter = Router();
incentiveRouter.use(authenticate);

// ── User endpoints ──────────────────────────────────────────────────────────

incentiveRouter.get(
  '/me',
  asyncRoute(async (req, res) => {
    const profile = await incentiveService.getProfile(claimsOf(req).telegramId);
    res.json({
      nameId: profile.employee.nameId,
      fullName: profile.employee.fullName,
      isLinked: profile.isLinked,
      linkedAt: profile.linkedAt,
      username: profile.telegramUsername,
    });
  }),
);

incentiveRouter.get(
  '/current',
  asyncRoute(async (req, res) => {
    res.json(await incentiveService.getCurrentIncentive(claimsOf(req).telegramId));
  }),
);

incentiveRouter.get(
  '/history',
  asyncRoute(async (req, res) => {
    const months = z.coerce.number().min(1).max(24).default(6).parse(req.query.months);
    res.json(await incentiveService.getIncentiveHistory(claimsOf(req).telegramId, months));
  }),
);

incentiveRouter.post(
  '/link',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        nameId: z.string().min(1),
        username: z.string().nullable().optional(),
        firstName: z.string().optional(),
        lastName: z.string().optional(),
      })
      .parse(req.body);
    const claims = claimsOf(req);
    try {
      const result = await incentiveService.linkUserByNameId(
        body.nameId,
        claims.telegramId,
        body.firstName ?? '',
        body.lastName ?? '',
        body.username ?? null,
      );
      res.json({ linked: true, nameId: body.nameId, telegramId: result.telegramId.toString() });
    } catch (error) {
      const suggestions = (error as { suggestions?: unknown }).suggestions;
      if (suggestions) {
        throw new HttpError(400, (error as Error).message, 'NAME_ID_NOT_FOUND', suggestions);
      }
      if ((error as Error).message.includes('already linked to another Telegram account')) {
        throw new HttpError(409, (error as Error).message, 'NAME_ID_ALREADY_LINKED');
      }
      throw error;
    }
  }),
);

incentiveRouter.get(
  '/lookup',
  asyncRoute(async (req, res) => {
    const input = z.string().min(2).parse(req.query.nameId).trim();
    const upper = input.toUpperCase();
    const lower = input.toLowerCase();

    // Match stored Name IDs, full names and every generated Name ID variant
    // (primary, father-name and grandfather-name formats). The legacy bot
    // lookup was variant-aware; the web dashboard must be too so two-part and
    // alternate-format Name IDs link correctly.
    const employees = await prisma.employee.findMany({
      select: { id: true, nameId: true, fullName: true, isArchived: true },
    });
    const exact = employees
      .filter(
        (employee) =>
          employee.nameId.includes(upper) ||
          employee.fullName.toLowerCase().includes(lower) ||
          generateNameIdVariants(employee.fullName).includes(upper),
      )
      .slice(0, 20);
    const candidates = employees.flatMap((employee) => [
      { nameId: employee.nameId, fullName: employee.fullName },
      ...generateNameIdVariants(employee.fullName)
        .filter((variant) => variant !== employee.nameId)
        .map((variant) => ({ nameId: variant, fullName: employee.fullName })),
    ]);
    res.json({
      exact,
      suggestions: closestNameIds(upper, candidates, 5),
    });
  }),
);

incentiveRouter.get(
  '/me/aliases',
  asyncRoute(async (req, res) => {
    const profile = await incentiveService.getProfile(claimsOf(req).telegramId);
    const aliases = await prisma.employeeAlias.findMany({
      where: { employeeId: profile.employeeId },
      orderBy: { alias: 'asc' },
      select: { id: true, alias: true },
    });
    res.json({ aliases });
  }),
);

incentiveRouter.post(
  '/me/alias',
  asyncRoute(async (req, res) => {
    const { alias } = z.object({ alias: z.string().min(1) }).parse(req.body);
    const profile = await incentiveService.getProfile(claimsOf(req).telegramId);
    try {
      const saved = await incentiveService.addEmployeeAlias(profile.employeeId, alias);
      res.json({ id: saved.id, alias: saved.alias });
    } catch (error) {
      throw new HttpError(400, (error as Error).message, 'ALIAS_REJECTED');
    }
  }),
);

// ── Admin endpoints ─────────────────────────────────────────────────────────

incentiveRouter.use(requireScope(SCOPES.INCENTIVE_ADMIN));

// Admins can release their own Telegram link from the member screen too.
incentiveRouter.post(
  '/me/unlink',
  asyncRoute(async (req, res) => {
    const profile = await incentiveService.getProfile(claimsOf(req).telegramId);
    try {
      await incentiveService.unlinkAccount(profile.employee.nameId);
    } catch (error) {
      throw new HttpError(400, (error as Error).message, 'UNLINK_REJECTED');
    }
    res.json({ linked: false, nameId: profile.employee.nameId });
  }),
);

function saveTemporaryUpload(fileName: string, contentBase64: string): string {
  const buffer = Buffer.from(contentBase64, 'base64');
  if (buffer.length > 10 * 1024 * 1024) {
    throw new HttpError(413, 'File is too large (maximum 10 MB).', 'FILE_TOO_LARGE');
  }
  if (!/\.(xlsx|xls)$/i.test(fileName)) {
    throw new HttpError(400, 'Use an Excel workbook with an .xlsx or .xls extension.', 'INVALID_UPLOAD');
  }
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80);
  const path = join(tmpdir(), `verma-upload-${randomUUID()}-${safeName}`);
  writeFileSync(path, buffer);
  return path;
}

function removeFile(path: string): void {
  try {
    if (existsSync(path)) unlinkSync(path);
  } catch {
    // best effort
  }
}

const importRowSchema = z.object({
  fullName: z.string().min(1),
  amount: z.number(),
  resolution: z.enum(['create', 'link', 'ignore']),
  employeeId: z.number().int().positive().optional(),
  aliases: z.array(z.string()).optional(),
});

function reconciliationError(error: unknown): never {
  if (error instanceof ReconciliationError) {
    throw new HttpError(error.status, error.message, 'RECONCILIATION', error.data);
  }
  if (error instanceof UploadParseError) {
    throw new HttpError(400, error.message, 'INVALID_UPLOAD');
  }
  throw error;
}

incentiveRouter.get(
  '/employees',
  asyncRoute(async (_req, res) => {
    res.json(await incentiveService.getAllEmployees());
  }),
);

incentiveRouter.delete(
  '/employees/:id',
  asyncRoute(async (req, res) => {
    const id = z.coerce.number().int().positive().parse(req.params.id);
    const employee = await prisma.employee.findUnique({ where: { id } });
    if (!employee) throw new HttpError(404, 'Employee not found', 'NOT_FOUND');
    await prisma.employee.delete({ where: { id } });
    res.json({
      success: true,
      message: 'User and all associated incentive records deleted.',
    });
  }),
);

incentiveRouter.post(
  '/unlink',
  asyncRoute(async (req, res) => {
    const { nameId } = z.object({ nameId: z.string().min(1) }).parse(req.body);
    res.json(await incentiveService.unlinkAccount(nameId));
  }),
);

incentiveRouter.post(
  '/upload',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        fileName: z.string().min(1),
        contentBase64: z.string().min(1),
        sheetName: z.string().min(1).optional(),
      })
      .parse(req.body);
    const path = saveTemporaryUpload(body.fileName, body.contentBase64);
    try {
      const preview = await reconciliationService.createDraft(path, {
        requestedSheet: body.sheetName,
        createdBy: claimsOf(req).telegramId,
        fileName: body.fileName,
      });
      res.json({ success: true, message: 'File uploaded and reconciled successfully', data: preview });
    } catch (error) {
      removeFile(path);
      reconciliationError(error);
    }
  }),
);

// Bot analysis path: resolve and report without persisting a draft.
incentiveRouter.post(
  '/upload/preview',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        fileName: z.string().min(1),
        contentBase64: z.string().min(1),
        sheetName: z.string().min(1).optional(),
      })
      .parse(req.body);
    const path = saveTemporaryUpload(body.fileName, body.contentBase64);
    try {
      res.json(await reconciliationService.analyzeFile(path, { requestedSheet: body.sheetName }));
    } catch (error) {
      reconciliationError(error);
    } finally {
      removeFile(path);
    }
  }),
);

incentiveRouter.get(
  '/reconciliations/pending',
  asyncRoute(async (req, res) => {
    try {
      res.json({
        success: true,
        data: await reconciliationService.latestPending(claimsOf(req).telegramId),
      });
    } catch (error) {
      reconciliationError(error);
    }
  }),
);

incentiveRouter.get(
  '/reconciliations/:id',
  asyncRoute(async (req, res) => {
    try {
      res.json({ success: true, data: await reconciliationService.getDraft(req.params.id) });
    } catch (error) {
      reconciliationError(error);
    }
  }),
);

incentiveRouter.patch(
  '/reconciliations/:id',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        sheetName: z.string().min(1).optional(),
        decisions: z.unknown().optional(),
      })
      .passthrough()
      .parse(req.body ?? {});
    try {
      if (body.sheetName) {
        res.json({
          success: true,
          data: await reconciliationService.changeSheet(req.params.id, body.sheetName),
        });
        return;
      }
      const decisions = (body.decisions ?? body) as Parameters<
        typeof reconciliationService.saveDecisions
      >[1];
      res.json({
        success: true,
        data: await reconciliationService.saveDecisions(req.params.id, decisions),
      });
    } catch (error) {
      reconciliationError(error);
    }
  }),
);

incentiveRouter.post(
  '/reconciliations/:id/merge',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        targetUserId: z.number().int().positive(),
        sourceUserId: z.number().int().positive(),
      })
      .parse(req.body);
    try {
      res.json({
        success: true,
        data: await reconciliationService.mergeUsers(
          req.params.id,
          body.targetUserId,
          body.sourceUserId,
          claimsOf(req).telegramId,
        ),
      });
    } catch (error) {
      reconciliationError(error);
    }
  }),
);

incentiveRouter.post(
  '/reconciliations/:id/approve',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        decisions: z.object({
          rows: z
            .array(
              z.object({
                rowNumber: z.number().int().positive(),
                resolution: z.enum(['create', 'link', 'ignore']),
                employeeId: z.number().int().positive().optional(),
              }),
            )
            .optional(),
          duplicateGroups: z
            .array(
              z.object({
                id: z.string().min(1),
                action: z.enum(['sum', 'first', 'last', 'skip']),
              }),
            )
            .optional(),
        }),
      })
      .parse(req.body);
    try {
      const results = await reconciliationService.approve(
        req.params.id,
        body.decisions,
        claimsOf(req).telegramId,
      );
      res.json({ success: true, message: 'Incentives imported successfully', data: results });
    } catch (error) {
      if (error instanceof ReconciliationError && error.needsDuplicateDecision) {
        throw new HttpError(
          409,
          error.message,
          'NEEDS_DUPLICATE_DECISION',
          error.data,
        );
      }
      reconciliationError(error);
    }
  }),
);

incentiveRouter.delete(
  '/reconciliations/:id',
  asyncRoute(async (req, res) => {
    try {
      res.json(await reconciliationService.cancel(req.params.id));
    } catch (error) {
      reconciliationError(error);
    }
  }),
);

// Legacy direct import. Kept for older mobile clients; the dashboard uses the
// reconciliation approval gate instead.
incentiveRouter.post(
  '/import',
  asyncRoute(async (req, res) => {
    const body = z
      .object({ month: z.string().min(1), rows: z.array(importRowSchema) })
      .parse(req.body);
    const month = normalizeMonthKey(body.month);
    if (!month) {
      throw new HttpError(400, 'Use a month like November-2026 or 2026-11.', 'BAD_REQUEST');
    }
    const result = await incentiveService.importIncentives(month, body.rows, claimsOf(req).telegramId);
    res.json({ ...result, affected: undefined, message: `Imported ${result.processed} incentive row(s).` });
  }),
);

incentiveRouter.get(
  '/duplicates',
  asyncRoute(async (_req, res) => {
    res.json({ duplicates: await incentiveService.findPotentialDuplicates() });
  }),
);

incentiveRouter.post(
  '/merge',
  asyncRoute(async (req, res) => {
    const body = z
      .object({ targetEmployeeId: z.number().int(), sourceEmployeeId: z.number().int() })
      .parse(req.body);
    // Snapshot before the merge deletes the source row.
    const source = await incentiveService.getEmployeeById(body.sourceEmployeeId);
    const result = await incentiveService.mergeUsers(body.targetEmployeeId, body.sourceEmployeeId);
    if (source) {
      await incentiveService
        .sendMergeNotification(
          body.targetEmployeeId,
          source.fullName,
          result.transferredMonths ?? [],
          claimsOf(req).telegramId,
        )
        .catch(() => {});
    }
    res.json(result);
  }),
);

incentiveRouter.post(
  '/cleanup',
  asyncRoute(async (req, res) => {
    const { dryRun } = z.object({ dryRun: z.boolean().default(true) }).parse(req.body ?? {});
    res.json(await incentiveService.pruneInactiveUsers(dryRun));
  }),
);

incentiveRouter.post(
  '/alias',
  asyncRoute(async (req, res) => {
    const body = z.object({ employeeId: z.number().int(), alias: z.string().min(1) }).parse(req.body);
    res.json(await incentiveService.addEmployeeAlias(body.employeeId, body.alias));
  }),
);

incentiveRouter.post(
  '/broadcast',
  asyncRoute(async (req, res) => {
    const { message } = z.object({ message: z.string().min(1) }).parse(req.body);
    res.json({ success: true, result: await incentiveService.sendBroadcast(message, claimsOf(req).telegramId) });
  }),
);

incentiveRouter.get(
  '/stats',
  asyncRoute(async (_req, res) => {
    const [totalUsers, linkedUsers, totalIncentives, roleAdmins, grouped] = await Promise.all([
      prisma.employee.count({ where: { isArchived: false } }),
      prisma.incentiveLink.count({ where: { isLinked: true, employee: { isArchived: false } } }),
      prisma.incentive.count(),
      prisma.userRole.findMany({
        where: { scope: SCOPES.INCENTIVE_ADMIN, isActive: true },
        select: { telegramId: true },
      }),
      prisma.incentive.groupBy({
        by: ['month'],
        _sum: { amount: true },
      }),
    ]);

    const adminIds = new Set(roleAdmins.map((role) => role.telegramId.toString()));
    for (const id of envSuperAdminIds()) adminIds.add(id);

    const months = grouped
      .map((row) => ({ month: row.month, total: row._sum.amount ?? 0 }))
      .sort((a, b) => monthSortKey(b.month).localeCompare(monthSortKey(a.month)));
    const latest = months[0];
    const monthlyData = [...months]
      .slice(0, 6)
      .reverse()
      .map((row) => ({ month: row.month, total: row.total }));

    res.json({
      totalUsers,
      linkedUsers,
      unlinkedUsers: totalUsers - linkedUsers,
      totalIncentives,
      totalAdmins: adminIds.size,
      latestMonth: latest?.month ?? '',
      latestMonthTotal: latest?.total ?? 0,
      monthlyData,
    });
  }),
);

incentiveRouter.get(
  '/notifications',
  asyncRoute(async (req, res) => {
    const limit = z.coerce.number().min(1).max(100).default(20).parse(req.query.limit);
    res.json(await incentiveService.getNotificationHistory(limit));
  }),
);

incentiveRouter.get(
  '/recent-incentives',
  asyncRoute(async (req, res) => {
    const limit = z.coerce.number().min(1).max(50).default(10).parse(req.query.limit);
    const rows = await prisma.incentive.findMany({
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: { employee: { select: { fullName: true, nameId: true } } },
    });
    res.json(
      rows.map((row) => ({
        ...row,
        employeeName: row.employee?.fullName,
        employeeNameId: row.employee?.nameId,
      })),
    );
  }),
);

// ── Incentive admins (legacy /admin list/add/remove equivalent) ─────────────

incentiveRouter.get(
  '/admins',
  asyncRoute(async (_req, res) => {
    const roles = await prisma.userRole.findMany({
      where: { scope: SCOPES.INCENTIVE_ADMIN, isActive: true },
      orderBy: { createdAt: 'asc' },
      include: { user: { select: { firstName: true, lastName: true, username: true } } },
    });
    const seen = new Set<string>();
    const admins: Array<{
      telegramId: string;
      name: string;
      username: string | null;
      addedAt: Date | null;
      isEnvSuperAdmin: boolean;
    }> = roles.map((role) => {
      seen.add(role.telegramId.toString());
      return {
        telegramId: role.telegramId.toString(),
        name: [role.user.firstName, role.user.lastName].filter(Boolean).join(' ') || role.user.username || `Admin-${role.telegramId}`,
        username: role.user.username,
        addedAt: role.createdAt,
        isEnvSuperAdmin: isEnvSuperAdmin(role.telegramId),
      };
    });
    for (const id of envSuperAdminIds()) {
      if (seen.has(id)) continue;
      admins.push({
        telegramId: id,
        name: `Admin-${id}`,
        username: null,
        addedAt: null,
        isEnvSuperAdmin: true,
      });
    }
    res.json(admins);
  }),
);

incentiveRouter.post(
  '/admins',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        telegramId: z.string().regex(/^\d+$/),
        name: z.string().trim().min(1).optional(),
      })
      .parse(req.body);
    await ensureUser(body.telegramId, body.name ? { firstName: body.name } : {});
    const role = await prisma.userRole.upsert({
      where: {
        telegramId_scope: {
          telegramId: BigInt(body.telegramId),
          scope: SCOPES.INCENTIVE_ADMIN,
        },
      },
      update: { isActive: true },
      create: {
        telegramId: BigInt(body.telegramId),
        scope: SCOPES.INCENTIVE_ADMIN,
        isActive: true,
        addedBy: BigInt(claimsOf(req).telegramId),
      },
    });
    res.json({ success: true, admin: { ...role, telegramId: role.telegramId.toString() } });
  }),
);

incentiveRouter.post(
  '/admins/remove',
  asyncRoute(async (req, res) => {
    const body = z.object({ telegramId: z.string().regex(/^\d+$/) }).parse(req.body);
    if (isEnvSuperAdmin(body.telegramId)) {
      throw new HttpError(
        403,
        'Environment super admins hold every scope and cannot be revoked.',
        'ENV_SUPER_ADMIN',
      );
    }
    try {
      await prisma.userRole.update({
        where: {
          telegramId_scope: {
            telegramId: BigInt(body.telegramId),
            scope: SCOPES.INCENTIVE_ADMIN,
          },
        },
        data: { isActive: false },
      });
    } catch {
      throw new HttpError(400, 'User is not an incentive admin.', 'NOT_ADMIN');
    }
    res.json({ success: true });
  }),
);

// ── Reports and record management ───────────────────────────────────────────

incentiveRouter.get(
  '/reports/monthly',
  asyncRoute(async (_req, res) => {
    res.json({ text: await incentiveService.getMonthlyReport() });
  }),
);

incentiveRouter.get(
  '/reports/total',
  asyncRoute(async (_req, res) => {
    res.json({ text: await incentiveService.getTotalIncentivesReport() });
  }),
);

incentiveRouter.get(
  '/reports/top',
  asyncRoute(async (req, res) => {
    const limit = z.coerce.number().min(1).max(50).default(15).parse(req.query.limit);
    res.json(await incentiveService.getTopEarnersReport(limit));
  }),
);

incentiveRouter.get(
  '/reports/inactive',
  asyncRoute(async (_req, res) => {
    res.json(await incentiveService.getInactiveUsersReport());
  }),
);

incentiveRouter.get(
  '/reports/recent',
  asyncRoute(async (req, res) => {
    const limit = z.coerce.number().min(1).max(50).default(10).parse(req.query.limit);
    res.json({ text: await incentiveService.getRecentUpdatesReport(limit) });
  }),
);

incentiveRouter.get(
  '/reports/linking',
  asyncRoute(async (_req, res) => {
    res.json({ text: await incentiveService.getLinkingStatusReport() });
  }),
);

incentiveRouter.get(
  '/reports/notifications',
  asyncRoute(async (req, res) => {
    const limit = z.coerce.number().min(1).max(100).default(10).parse(req.query.limit);
    res.json(await incentiveService.getNotificationHistory(limit));
  }),
);

incentiveRouter.get(
  '/latest-month',
  asyncRoute(async (_req, res) => {
    res.json({ month: await incentiveService.getLatestAvailableMonth() });
  }),
);

incentiveRouter.post(
  '/incentive',
  asyncRoute(async (req, res) => {
    const body = z
      .object({ nameId: z.string().min(1), month: z.string().min(1), amount: z.number() })
      .parse(req.body);
    const month = normalizeMonthKey(body.month);
    if (!month) {
      throw new HttpError(400, 'Use a month like November-2026 or 2026-11.', 'BAD_REQUEST');
    }
    res.json(await incentiveService.createOrUpdateIncentive(body.nameId, month, body.amount));
  }),
);

incentiveRouter.post(
  '/employee',
  asyncRoute(async (req, res) => {
    const { fullName } = z.object({ fullName: z.string().min(1) }).parse(req.body);
    res.json(await incentiveService.createOrGetEmployeeFromFullName(fullName));
  }),
);

incentiveRouter.get(
  '/parse-name',
  asyncRoute(async (req, res) => {
    const input = z.string().min(1).parse(req.query.fullName);
    try {
      res.json(parseFullName(input));
    } catch (error) {
      res.status(400).json({ error: 'INVALID_NAME', message: (error as Error).message });
    }
  }),
);

