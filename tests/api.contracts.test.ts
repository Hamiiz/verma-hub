import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { HttpError, errorHandler, jsonReplacer } from '../src/api/http';
import { createApp } from '../src/api/server';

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

describe('API JSON serialization', () => {
  it('serializes Prisma BigInt values as decimal strings', () => {
    const body = JSON.stringify(
      { telegramId: 123456789012345678n, link: { telegramId: 42n } },
      jsonReplacer,
    );
    expect(body).toBe('{"telegramId":"123456789012345678","link":{"telegramId":"42"}}');
  });

  it('leaves ordinary JSON values unchanged', () => {
    expect(jsonReplacer('', 12)).toBe(12);
    expect(jsonReplacer('', null)).toBe(null);
    expect(jsonReplacer('', 'text')).toBe('text');
  });

  it('installs the replacer on the Express app', () => {
    const app = createApp();
    expect(app.get('json replacer')).toBe(jsonReplacer);
  });
});
