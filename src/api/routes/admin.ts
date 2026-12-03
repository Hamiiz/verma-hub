import { Router } from 'express';
import { z } from 'zod';
import { isEnvSuperAdmin } from '../../domain/appAccess';
import { listAppsWithVisibility, setAppHidden } from '../../domain/appVisibility';
import { isAppId } from '../../domain/apps';
import { ADMIN_SCOPES, isAdminScope, SCOPES } from '../../domain/scopes';
import { ensureUser } from '../../domain/users';
import { prisma } from '../../infra/prisma';
import { authenticate, claimsOf, requireScope } from '../auth';
import { asyncRoute, HttpError } from '../http';

export const adminRouter = Router();

adminRouter.use(authenticate);
adminRouter.use(requireScope(SCOPES.PLATFORM_ADMIN));

adminRouter.get(
  '/roles',
  asyncRoute(async (_req, res) => {
    const roles = await prisma.userRole.findMany({
      orderBy: [{ telegramId: 'asc' }, { scope: 'asc' }],
    });
    res.json(
      roles.map((r) => ({
        ...r,
        telegramId: r.telegramId.toString(),
        addedBy: r.addedBy?.toString() ?? null,
        isEnvSuperAdmin: isEnvSuperAdmin(r.telegramId),
      })),
    );
  }),
);

adminRouter.post(
  '/roles',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        telegramId: z.string().regex(/^\d+$/),
        scope: z.string().min(1),
      })
      .parse(req.body);
    if (!isAdminScope(body.scope)) {
      throw new HttpError(400, `Unknown admin scope: ${body.scope}`, 'UNKNOWN_SCOPE');
    }
    await ensureUser(body.telegramId);
    const role = await prisma.userRole.upsert({
      where: { telegramId_scope: { telegramId: BigInt(body.telegramId), scope: body.scope } },
      update: { isActive: true },
      create: { telegramId: BigInt(body.telegramId), scope: body.scope, isActive: true },
    });
    res.json({ ...role, telegramId: role.telegramId.toString(), addedBy: role.addedBy?.toString() ?? null });
  }),
);

adminRouter.delete(
  '/roles/:telegramId/:scope',
  asyncRoute(async (req, res) => {
    const telegramId = z.string().regex(/^\d+$/).parse(req.params.telegramId);
    const scope = z.string().min(1).parse(req.params.scope);
    if (!isAdminScope(scope)) {
      throw new HttpError(400, `Unknown admin scope: ${scope}`, 'UNKNOWN_SCOPE');
    }
    if (isEnvSuperAdmin(telegramId)) {
      throw new HttpError(
        403,
        'Environment super admins hold every scope and cannot be revoked.',
        'ENV_SUPER_ADMIN',
      );
    }
    await prisma.userRole.update({
      where: { telegramId_scope: { telegramId: BigInt(telegramId), scope } },
      data: { isActive: false },
    });
    res.json({ success: true, telegramId, scope, isActive: false });
  }),
);

adminRouter.get(
  '/scopes',
  asyncRoute(async (_req, res) => {
    res.json({ scopes: Object.values(SCOPES), adminScopes: [...ADMIN_SCOPES] });
  }),
);

adminRouter.get(
  '/apps',
  asyncRoute(async (_req, res) => {
    res.json({ apps: await listAppsWithVisibility() });
  }),
);

adminRouter.patch(
  '/apps/:appId',
  asyncRoute(async (req, res) => {
    const appId = req.params.appId;
    if (!isAppId(appId)) {
      throw new HttpError(404, 'Unknown app', 'UNKNOWN_APP');
    }
    const body = z.object({ isHidden: z.boolean() }).parse(req.body);
    const claims = claimsOf(req);
    const app = await setAppHidden(appId, body.isHidden, BigInt(claims.telegramId));
    res.json(app);
  }),
);
