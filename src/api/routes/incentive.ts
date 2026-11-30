import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { Router } from 'express';
import { z } from 'zod';
import { SCOPES } from '../../domain/scopes';
import {
  closestNameIds,
  generateNameIdVariants,
  parseFullName,
} from '../../domain/incentive/nameId';
import {
  UploadParseError,
  incentiveService,
  normalizeMonthKey,
} from '../../domain/incentive/service';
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
    const input = z.string().min(2).parse(req.query.nameId);
    const employees = await prisma.employee.findMany({
      where: {
        OR: [
          { nameId: { contains: input.toUpperCase() } },
          { fullName: { contains: input, mode: 'insensitive' } },
        ],
      },
      take: 20,
      select: { id: true, nameId: true, fullName: true, isArchived: true },
    });
    const candidates = employees.map((e) => ({
      nameId: e.nameId,
      fullName: e.fullName,
      ...generateNameIdVariants(e.fullName).reduce(
        (acc, variant) => ({ ...acc, [variant]: true }),
        {} as Record<string, boolean>,
      ),
    }));
    res.json({
      exact: employees,
      suggestions: closestNameIds(input.toUpperCase(), candidates, 5),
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

incentiveRouter.get(
  '/employees',
  asyncRoute(async (_req, res) => {
    res.json(await incentiveService.getAllEmployees());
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
  '/upload/preview',
  asyncRoute(async (req, res) => {
    const { fileName, contentBase64 } = z
      .object({ fileName: z.string().min(1), contentBase64: z.string().min(1) })
      .parse(req.body);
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
    try {
      res.json(await incentiveService.parseAndPreviewIncentiveFile(path));
    } catch (error) {
      if (error instanceof UploadParseError) {
        throw new HttpError(400, error.message, 'INVALID_UPLOAD');
      }
      throw error;
    }
  }),
);

const importRowSchema = z.object({
  fullName: z.string().min(1),
  amount: z.number(),
  resolution: z.enum(['create', 'link', 'ignore']),
  employeeId: z.number().int().positive().optional(),
});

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
    const claims = claimsOf(req);
    const result = await incentiveService.importIncentives(month, body.rows, claims.telegramId);
    res.json({ ...result, affected: undefined });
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
    // Snapshot before the merge deletes the source row (legacy controller order).
    const source = await incentiveService.getEmployeeById(body.sourceEmployeeId);
    const result = await incentiveService.mergeUsers(body.targetEmployeeId, body.sourceEmployeeId);
    if (source) {
      await incentiveService.sendMergeNotification(body.targetEmployeeId, source.fullName).catch(() => {});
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
    const claims = claimsOf(req);
    res.json(await incentiveService.sendBroadcast(message, claims.telegramId));
  }),
);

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
