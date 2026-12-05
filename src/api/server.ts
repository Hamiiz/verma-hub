import { closeSentry, setSentryService } from '../infra/sentry';
import path from 'node:path';
import express, { type Express } from 'express';
import swaggerUi from 'swagger-ui-express';
import { env } from '../config/env';
import { logger } from '../infra/logger';
import { disconnect } from '../infra/prisma';
import { errorHandler, jsonReplacer } from './http';
import { openapiDocument } from './openapi';
import { adminRouter } from './routes/admin';
import { appsRouter } from './routes/apps';
import { authRouter } from './routes/auth';
import { feedbackRouter } from './routes/feedback';
import { healthRouter } from './routes/health';
import { incentiveRouter } from './routes/incentive';
import { overtimeRouter } from './routes/overtime';
import { internalRouter } from './routes/internal';
import { sentryRouter } from './routes/sentry';

export function createApp(mount?: (app: Express) => void) {
  const app = express();
  app.disable('x-powered-by');
  app.set('json replacer', jsonReplacer);
  // Install the larger route-specific parsers first so the default limit does
  // not reject incentive workbook payloads before they reach their handlers.
  app.use('/api/incentives/upload/preview', express.json({ limit: '16mb' }));
  app.use('/api/incentives/import', express.json({ limit: '16mb' }));
  app.use(express.json({ limit: '1mb' }));

  if (mount) mount(app);

  app.use('/health', healthRouter);
  app.get('/openapi.json', (_req, res) => res.json(openapiDocument));
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapiDocument));

  app.use('/auth', authRouter);
  app.use('/internal', internalRouter);
  app.use('/api/apps', appsRouter);
  app.use('/api/incentives', incentiveRouter);
  app.use('/api/overtime', overtimeRouter);
  app.use('/api/feedback', feedbackRouter);
  app.use('/api/admin/sentry', sentryRouter);
  app.use('/api/admin', adminRouter);

  const webDistDir = process.env.WEB_DIST_DIR
    ? path.resolve(process.env.WEB_DIST_DIR)
    : path.resolve(process.cwd(), 'dist/web');
  const webIndex = path.join(webDistDir, 'index.html');
  app.get('/app', (_req, res) => {
    res.setHeader('cache-control', 'no-cache');
    res.sendFile(webIndex);
  });
  app.use('/app', express.static(webDistDir, { index: false, immutable: true, maxAge: '1y' }));
  app.get('/app/*', (_req, res) => {
    res.setHeader('cache-control', 'no-cache');
    res.sendFile(webIndex);
  });

  app.use(errorHandler);
  return app;
}

const isMain = require.main === module;
if (isMain) {
  setSentryService('api');
  const app = createApp();
  const server = app.listen(env.PORT, '0.0.0.0', () => {
    logger.info({ port: env.PORT }, 'Verma Hub API listening');
  });

  const shutdown = async () => {
    server.close(async () => {
      await disconnect();
      await closeSentry();
      process.exit(0);
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
