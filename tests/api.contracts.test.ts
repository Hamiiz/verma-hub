import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { HttpError, errorHandler } from '../src/api/http';
import {
  overtimeAgentView,
  overtimeEventView,
  overtimeSignupListView,
  overtimeSignupView,
} from '../src/api/views';

const event = {
  id: 7,
  title: 'Weekend OT',
  days: ['SAT', 'SUN'],
  timeSlots: { MORNING: [8, 10] },
  maxAgents: null,
  isOpen: true,
  disabledDays: ['SUN'],
  allowedClasses: ['DIALER', 'IB'],
  deadline: new Date('2026-12-01T09:00:00.000Z'),
  createdAt: new Date('2026-11-29T09:00:00.000Z'),
  groupChatId: 9_007_199_254_740_993n,
  announcementMessageId: null,
};

describe('Overtime API views', () => {
  it('serializes event ids without leaking BigInt values', () => {
    const view = overtimeEventView(event);
    expect(() => JSON.stringify(view)).not.toThrow();
    expect(view.deadline).toBe('2026-12-01T09:00:00.000Z');
    expect(view.createdAt).toBe('2026-11-29T09:00:00.000Z');
  });

  it('serializes agents and signups with string telegram ids and numeric hours', () => {
    const agent = overtimeAgentView({
      telegramId: 123n,
      telegramUsername: 'hamza',
      agentName: 'Hamza',
      createdAt: new Date('2026-11-28T09:00:00.000Z'),
    });
    expect(agent).toMatchObject({
      telegramId: '123',
      telegramUsername: 'hamza',
      agentName: 'Hamza',
    });

    const rawSignup = {
      id: 12,
      agentTelegramId: 123n,
      eventId: 7,
      day: 'SAT',
      hours: { toString: () => '8.5' },
      classType: 'DIALER',
      confirmedAt: new Date('2026-11-29T10:00:00.000Z'),
      event,
    };
    const signup = overtimeSignupView(rawSignup);
    expect(signup).toMatchObject({
      id: 12,
      agentTelegramId: '123',
      hours: 8.5,
      event: { id: 7, title: 'Weekend OT' },
    });
    expect(() =>
      JSON.stringify(overtimeSignupListView({ ...rawSignup, agent: { agentName: 'Hamza' } })),
    ).not.toThrow();
  });
});

describe('API error envelope', () => {
  it('uses error for the code and message for the human text', () => {
    const json = vi.fn();
    const response = {
      headersSent: false,
      json,
      status: vi.fn().mockReturnThis(),
    } as unknown as Response;
    errorHandler(
      new HttpError(400, 'Please send text or media.', 'EMPTY_FEEDBACK'),
      {} as Request,
      response,
      vi.fn() as NextFunction,
    );
    expect(response.status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith({
      error: 'EMPTY_FEEDBACK',
      message: 'Please send text or media.',
    });
  });
});
