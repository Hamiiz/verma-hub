import { Router } from 'express';
import { listAppsWithVisibility } from '../../domain/appVisibility';
import { authenticate } from '../auth';
import { asyncRoute } from '../http';

export const appsRouter = Router();

appsRouter.use(authenticate);

appsRouter.get(
  '/',
  asyncRoute(async (_req, res) => {
    const apps = await listAppsWithVisibility();
    const visible = apps.filter((app) => app.available && !app.isHidden);
    res.json({
      apps: visible.map((app) => ({
        id: app.id,
        navLabel: app.navLabel,
        title: app.title,
        label: app.label,
        body: app.body,
      })),
      visibleAppIds: visible.map((app) => app.id),
    });
  }),
);
