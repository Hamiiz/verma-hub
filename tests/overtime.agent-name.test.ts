import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findUnique: vi.fn(),
  update: vi.fn(),
  agentUpsert: vi.fn(),
  userUpsert: vi.fn(),
}));

vi.mock('../src/infra/prisma', () => ({
  prisma: {
    overtimeAgent: {
      findFirst: mocks.findFirst,
      findUnique: mocks.findUnique,
      update: mocks.update,
      upsert: mocks.agentUpsert,
    },
    user: { upsert: mocks.userUpsert },
  },
}));

import { renameAgentByAdmin, upsertAgent } from '../src/domain/overtime/service';

describe('overtime roster name uniqueness', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findFirst.mockResolvedValue(null);
    mocks.findUnique.mockResolvedValue({ telegramId: 123n, agentName: 'Old Name' });
    mocks.update.mockResolvedValue({});
    mocks.agentUpsert.mockResolvedValue({});
    mocks.userUpsert.mockResolvedValue({});
  });

  it('refuses to assign a roster name already used by another agent', async () => {
    mocks.findFirst.mockResolvedValueOnce({ telegramId: 999n });

    await expect(upsertAgent('123', 'Taken Name')).rejects.toThrow('already assigned');
    expect(mocks.userUpsert).not.toHaveBeenCalled();
    expect(mocks.agentUpsert).not.toHaveBeenCalled();
  });

  it('allows a new agent to use a free roster name', async () => {
    await expect(upsertAgent('123', 'Free Name')).resolves.toBeDefined();
    expect(mocks.agentUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ telegramId: 123n, agentName: 'Free Name' }),
      }),
    );
  });

  it('refuses an admin rename that would collide with another agent', async () => {
    mocks.findFirst.mockResolvedValueOnce({ telegramId: 999n });

    await expect(renameAgentByAdmin('123', 'Taken Name')).rejects.toThrow('already assigned');
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('applies a non-colliding admin rename', async () => {
    await expect(renameAgentByAdmin('123', 'New Name')).resolves.toBeDefined();
    expect(mocks.update).toHaveBeenCalledWith({
      where: { telegramId: 123n },
      data: { agentName: 'New Name' },
    });
  });
});
