import { beforeEach, describe, expect, it, vi } from 'vitest';

const { tx, prismaMock } = vi.hoisted(() => {
  const tx = {
    $queryRaw: vi.fn(),
    oTLockEvent: {
      findMany: vi.fn(),
      deleteMany: vi.fn(),
    },
    oTLockSignup: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      count: vi.fn(),
    },
  };
  const prismaMock = {
    $transaction: vi.fn(),
    oTLockEvent: { findMany: vi.fn() },
  };
  return { tx, prismaMock };
});

vi.mock('../src/infra/prisma', () => ({ prisma: prismaMock }));

import { createSignupAtomic, deleteOldClosedEvents, findOldClosedEvents } from '../src/otlock/data';

const eventRow = (overrides: Record<string, unknown> = {}) => ({
  id: 1,
  isOpen: true,
  disabledDays: [],
  allowedClasses: ['DIALER', 'IB'],
  maxAgents: null,
  ...overrides,
});

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.$transaction.mockImplementation(async (callback: (client: typeof tx) => unknown) =>
    callback(tx),
  );
  tx.$queryRaw.mockResolvedValue([eventRow()]);
  tx.oTLockSignup.findFirst.mockResolvedValue(null);
  tx.oTLockSignup.findMany.mockResolvedValue([]);
  tx.oTLockSignup.findUnique.mockResolvedValue(null);
  tx.oTLockSignup.create.mockResolvedValue({ id: 1 });
});

describe('OTLock transactional signup creation', () => {
  const input = {
    agentTelegramId: 42n,
    eventId: 1,
    day: 'Monday',
    hours: 2,
    classType: 'DIALER',
  };

  it('returns gone when the event row disappeared under the lock', async () => {
    tx.$queryRaw.mockResolvedValue([]);
    await expect(createSignupAtomic(input)).resolves.toBe('gone');
  });

  it('rejects closed events and disabled days before writing', async () => {
    tx.$queryRaw.mockResolvedValue([eventRow({ isOpen: false })]);
    await expect(createSignupAtomic(input)).resolves.toBe('closed');

    tx.$queryRaw.mockResolvedValue([eventRow({ disabledDays: ['Monday'] })]);
    await expect(createSignupAtomic(input)).resolves.toBe('day_disabled');
    expect(tx.oTLockSignup.create).not.toHaveBeenCalled();
  });

  it('rejects classes outside the allowlist, resolving an empty list to all classes', async () => {
    tx.$queryRaw.mockResolvedValue([eventRow({ allowedClasses: ['IB'] })]);
    await expect(createSignupAtomic(input)).resolves.toBe('class_not_allowed');

    tx.$queryRaw.mockResolvedValue([eventRow({ allowedClasses: [] })]);
    await expect(createSignupAtomic(input)).resolves.toBe('created');
  });

  it('blocks a day already booked in another open event', async () => {
    tx.oTLockSignup.findFirst.mockResolvedValue({ id: 9 });
    await expect(createSignupAtomic(input)).resolves.toBe('duplicate_day');
    expect(tx.oTLockSignup.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          day: 'Monday',
          event: { isOpen: true, id: { not: 1 } },
        }),
      }),
    );
    expect(tx.oTLockSignup.create).not.toHaveBeenCalled();
  });

  it('counts distinct agents against capacity', async () => {
    tx.$queryRaw.mockResolvedValue([eventRow({ maxAgents: 2 })]);
    tx.oTLockSignup.findMany.mockResolvedValue([{ agentTelegramId: 1n }, { agentTelegramId: 2n }]);
    await expect(createSignupAtomic(input)).resolves.toBe('full');
    expect(tx.oTLockSignup.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ distinct: ['agentTelegramId'], where: { eventId: 1 } }),
    );
  });

  it('treats an existing same-event day as exists and otherwise creates once', async () => {
    tx.oTLockSignup.findUnique.mockResolvedValue({ id: 4 });
    await expect(createSignupAtomic(input)).resolves.toBe('exists');
    expect(tx.oTLockSignup.create).not.toHaveBeenCalled();

    tx.oTLockSignup.findUnique.mockResolvedValue(null);
    await expect(createSignupAtomic(input)).resolves.toBe('created');
    const data = tx.oTLockSignup.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      agentTelegramId: 42n,
      eventId: 1,
      day: 'Monday',
      classType: 'DIALER',
    });
    expect(String(data.hours)).toBe('2');
  });
});

describe('OTLock cleanup eligibility', () => {
  it('prefers closedAt, then an expired deadline, then createdAt and uses a strict cutoff', async () => {
    prismaMock.oTLockEvent.findMany.mockResolvedValue([
      {
        id: 1,
        title: 'Closed 40 days ago',
        closedAt: daysAgo(40),
        deadline: null,
        createdAt: daysAgo(100),
        _count: { signups: 2 },
      },
      {
        id: 2,
        title: 'Deadline 40 days ago',
        closedAt: null,
        deadline: daysAgo(40),
        createdAt: daysAgo(100),
        _count: { signups: 1 },
      },
      {
        id: 3,
        title: 'Created 40 days ago',
        closedAt: null,
        deadline: new Date(Date.now() + 60_000),
        createdAt: daysAgo(40),
        _count: { signups: 0 },
      },
      {
        id: 4,
        title: 'Recently closed',
        closedAt: daysAgo(10),
        deadline: daysAgo(100),
        createdAt: daysAgo(100),
        _count: { signups: 0 },
      },
      {
        id: 5,
        title: 'Recent and open history',
        closedAt: null,
        deadline: null,
        createdAt: daysAgo(10),
        _count: { signups: 0 },
      },
    ]);

    const rows = await findOldClosedEvents(30);
    expect(rows.map((row) => [row.id, row.basisLabel, row.signupCount])).toEqual([
      [1, 'closed', 2],
      [2, 'deadline', 1],
      [3, 'created', 0],
    ]);
  });

  it('re-evaluates eligibility inside the delete transaction', async () => {
    tx.oTLockEvent.findMany.mockResolvedValue([
      {
        id: 1,
        title: 'Eligible',
        closedAt: daysAgo(40),
        deadline: null,
        createdAt: daysAgo(100),
        _count: { signups: 0 },
      },
      {
        id: 2,
        title: 'Still too new',
        closedAt: daysAgo(5),
        deadline: null,
        createdAt: daysAgo(100),
        _count: { signups: 0 },
      },
    ]);
    tx.oTLockSignup.count.mockResolvedValue(3);
    tx.oTLockEvent.deleteMany.mockResolvedValue({ count: 1 });

    await expect(deleteOldClosedEvents([1, 2], 30)).resolves.toEqual({ events: 1, signups: 3 });
    expect(tx.oTLockEvent.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: [1] }, isOpen: false },
    });
  });
});
