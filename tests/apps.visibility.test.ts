import { beforeEach, describe, expect, it, vi } from 'vitest';

const { findMany, upsert } = vi.hoisted(() => ({
  findMany: vi.fn(async () => [] as Array<{ appId: string; isHidden: boolean }>),
  upsert: vi.fn(async (args: unknown) => args),
}));

vi.mock('../src/infra/prisma', () => ({
  prisma: { appVisibility: { findMany, upsert } },
}));

import { listAppsWithVisibility, setAppHidden } from '../src/domain/appVisibility';
import type { AppId } from '../src/domain/apps';

describe('app visibility', () => {
  beforeEach(() => {
    findMany.mockReset();
    upsert.mockReset();
    findMany.mockImplementation(async () => []);
    upsert.mockImplementation(async (args) => args);
  });

  it('defaults missing rows to the catalog visibility', async () => {
    const apps = await listAppsWithVisibility();
    expect(apps.find((app) => app.id === 'timeoff')?.isHidden).toBe(false);
    expect(apps.find((app) => app.id === 'feedback')?.isHidden).toBe(false);
  });

  it('uses stored visibility when a row exists', async () => {
    findMany.mockImplementation(async () => [{ appId: 'overtime', isHidden: true }]);
    const apps = await listAppsWithVisibility();
    expect(apps.find((app) => app.id === 'overtime')?.isHidden).toBe(true);
  });

  it('persists a hide change with the acting Telegram ID', async () => {
    const app = await setAppHidden('overtime', true, 42n);
    expect(app).toMatchObject({ id: 'overtime', isHidden: true });
    const args = upsert.mock.calls[0][0] as {
      where: { appId: string };
      update: { isHidden: boolean; updatedBy: bigint | null };
      create: { appId: string; isHidden: boolean; updatedBy: bigint | null };
    };
    expect(args.where.appId).toBe('overtime');
    expect(args.update).toEqual({ isHidden: true, updatedBy: 42n });
    expect(args.create).toEqual({ appId: 'overtime', isHidden: true, updatedBy: 42n });
  });

  it('rejects app ids outside the registry', async () => {
    await expect(setAppHidden('unknown' as AppId, true)).rejects.toThrow('Unknown app');
  });
});
