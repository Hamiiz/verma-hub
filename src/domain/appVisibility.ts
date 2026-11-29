import { prisma } from '../infra/prisma';
import { APP_CATALOG, type AppId, type AppView } from './apps';

export async function listAppsWithVisibility(): Promise<AppView[]> {
  const rows = await prisma.appVisibility.findMany();
  const byId = new Map(rows.map((row) => [row.appId, row]));
  return APP_CATALOG.map((app) => ({
    ...app,
    isHidden: byId.get(app.id)?.isHidden ?? app.defaultHidden,
  }));
}

export async function hiddenAppIds(): Promise<string[]> {
  const apps = await listAppsWithVisibility();
  return apps.filter((app) => app.isHidden).map((app) => app.id);
}

export async function setAppHidden(
  appId: AppId,
  isHidden: boolean,
  updatedBy?: bigint,
): Promise<AppView> {
  const app = APP_CATALOG.find((item) => item.id === appId);
  if (!app) throw new Error(`Unknown app: ${appId}`);
  const owner = updatedBy ?? null;
  await prisma.appVisibility.upsert({
    where: { appId },
    update: { isHidden, updatedBy: owner },
    create: { appId, isHidden, updatedBy: owner },
  });
  return { ...app, isHidden };
}
