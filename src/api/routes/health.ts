import { Router } from 'express';
import { prisma } from '../../infra/prisma';
import { asyncRoute } from '../http';

export const healthRouter = Router();

healthRouter.get(
  '/',
  asyncRoute(async (_req, res) => {
    let db = 'ok';
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch {
      db = 'unavailable';
    }
    const ok = db === 'ok';
    res.status(ok ? 200 : 503).json({
      status: ok ? 'ok' : 'degraded',
      service: 'verma-hub-api',
      db,
      uptimeSeconds: Math.round(process.uptime()),
      version:
        process.env.RENDER_GIT_COMMIT ??
        process.env.APP_VERSION ??
        process.env.npm_package_version ??
        '0.1.0',
      time: new Date().toISOString(),
    });
  }),
);
