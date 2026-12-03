import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getDynamicAdmins, isDynamicAdmin, getActiveUsersWithScope, getScopes, envMock } =
  vi.hoisted(() => ({
    getDynamicAdmins: vi.fn(),
    isDynamicAdmin: vi.fn(),
    getActiveUsersWithScope: vi.fn(),
    getScopes: vi.fn(),
    envMock: {
      INITIAL_ADMIN_IDS: '900',
      ADMIN_IDS: '',
      OT_ADMIN_IDS: '700',
      GROUP_CHAT_ID: '',
      BOT_USERNAME: '',
    },
  }));

vi.mock('../src/config/env', () => ({ env: envMock, isProduction: false }));
vi.mock('../src/domain/users', () => ({ getActiveUsersWithScope }));
vi.mock('../src/bot/apiClient', () => ({ getScopes }));
vi.mock('../src/otlock/data', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/otlock/data')>();
  return { ...actual, getDynamicAdmins, isDynamicAdmin };
});
vi.mock('../src/infra/outbox', () => ({ enqueue: vi.fn() }));

import { adminRecipients, isOtAdmin, staticAdminIds } from '../src/otlock/domain';

describe('OT admin recipients', () => {
  beforeEach(() => {
    getDynamicAdmins.mockReset();
    isDynamicAdmin.mockReset();
    getActiveUsersWithScope.mockReset();
    getScopes.mockReset();
    getDynamicAdmins.mockResolvedValue([]);
    isDynamicAdmin.mockResolvedValue(false);
    getActiveUsersWithScope.mockResolvedValue([]);
  });

  it('unions env super admins, the OT list, dynamic rows and overtime.admin holders', async () => {
    getDynamicAdmins.mockResolvedValue([{ telegramId: 333n }]);
    getActiveUsersWithScope.mockResolvedValue(['111']);

    expect(await adminRecipients()).toEqual(['111', '333', '700', '900']);
    expect(staticAdminIds()).toEqual(new Set(['700', '900']));
    expect(getActiveUsersWithScope).toHaveBeenCalledWith('overtime.admin');
  });

  it('requires overtime.admin instead of treating platform_admin as a bypass', async () => {
    getScopes.mockResolvedValue(['platform_admin']);
    expect(await isOtAdmin({ telegramId: '111' })).toBe(false);

    getScopes.mockResolvedValue(['overtime.admin']);
    expect(await isOtAdmin({ telegramId: '111' })).toBe(true);
  });
});
