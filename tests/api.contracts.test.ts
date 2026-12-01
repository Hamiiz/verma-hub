import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { HttpError, errorHandler } from '../src/api/http';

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
