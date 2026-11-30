import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  queryRaw: vi.fn(),
  eventFindUnique: vi.fn(),
  signupFindFirst: vi.fn(),
  signupGroupBy: vi.fn(),
  signupFindUnique: vi.fn(),
  signupCreate: vi.fn(),
  agentFindUnique: vi.fn(),
  agentUpsert: vi.fn(),
  userUpsert: vi.fn(),
}));

vi.mock('../src/infra/prisma', () => {
  const tx = {
    $queryRaw: mocks.queryRaw,
    overtimeEvent: { findUnique: mocks.eventFindUnique },
    overtimeSignup: {
      findFirst: mocks.signupFindFirst,
      groupBy: mocks.signupGroupBy,
      findUnique: mocks.signupFindUnique,
      create: mocks.signupCreate,
    },
    overtimeAgent: {
      findUnique: mocks.agentFindUnique,
      upsert: mocks.agentUpsert,
    },
    user: { upsert: mocks.userUpsert },
  };

  return {
    prisma: {
      $transaction: (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
    },
  };
});

import { commitSignup } from '../src/domain/overtime/service';

const input = {
  eventId: 7,
  telegramId: '123456789',
  agentName: 'Exact Roster Name',
  day: 'Monday',
  hours: 2,
  classType: 'DIALER',
};

const event = {
  id: 7,
  isOpen: true,
  deadline: null,
  days: ['Monday'],
  timeSlots: { Monday: [2, 4] },
  disabledDays: [],
  allowedClasses: [],
  maxAgents: null,
};

async function commitWith(overrides: Partial<typeof event> = {}) {
  mocks.eventFindUnique.mockResolvedValueOnce({ ...event, ...overrides });
  return commitSignup(input);
}

describe('overtime signup commit guards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.queryRaw.mockResolvedValue(undefined);
    mocks.signupFindFirst.mockResolvedValue(null);
    mocks.signupGroupBy.mockResolvedValue([]);
    mocks.signupFindUnique.mockResolvedValue(null);
    mocks.signupCreate.mockResolvedValue({});
    mocks.agentFindUnique.mockResolvedValue(null);
    mocks.agentUpsert.mockResolvedValue({});
    mocks.userUpsert.mockResolvedValue({});
  });

  it('rejects a signup after the deadline', async () => {
    await expect(commitWith({ deadline: new Date(Date.now() - 1000) })).resolves.toBe('deadline_passed');
    expect(mocks.signupCreate).not.toHaveBeenCalled();
  });

  it('rejects a day that is no longer part of the event', async () => {
    await expect(commitWith({ days: ['Tuesday'] })).resolves.toBe('invalid_day');
    expect(mocks.signupCreate).not.toHaveBeenCalled();
  });

  it('rejects an hour that is no longer available', async () => {
    mocks.eventFindUnique.mockResolvedValueOnce({ ...event });
    await expect(commitSignup({ ...input, hours: 6 })).resolves.toBe('invalid_hours');
    expect(mocks.signupCreate).not.toHaveBeenCalled();
  });

  it('rejects a disabled day', async () => {
    await expect(commitWith({ disabledDays: ['Monday'] })).resolves.toBe('day_disabled');
    expect(mocks.signupCreate).not.toHaveBeenCalled();
  });

  it('rejects a class outside the allowed set', async () => {
    await expect(commitWith({ allowedClasses: ['IB'] })).resolves.toBe('class_not_allowed');
    expect(mocks.signupCreate).not.toHaveBeenCalled();
  });

  it('creates the agent and signup in one transaction when all guards pass', async () => {
    mocks.signupGroupBy.mockResolvedValueOnce([{ agentTelegramId: 123n }]);
    await expect(commitWith()).resolves.toBe('created');
    expect(mocks.queryRaw).toHaveBeenCalled();
    expect(mocks.agentUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ agentName: input.agentName }),
      }),
    );
    expect(mocks.signupCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ day: 'Monday', hours: 2, classType: 'DIALER' }),
      }),
    );
  });
});
