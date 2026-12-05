import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ZodError } from 'zod';
import { NotLinkedError } from '../domain/incentive/service';
import { logger } from '../infra/logger';
import { captureException } from '../infra/sentry';

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code = 'ERROR',
    public readonly issues?: unknown,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export function asyncRoute(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

/**
 * Prisma returns BigInt for 64-bit Telegram IDs. JSON.stringify cannot
 * serialize them, and casting to Number would lose precision, so every API
 * response exposes them as decimal strings.
 */
export function jsonReplacer(_key: string, value: unknown): unknown {
  return typeof value === 'bigint' ? value.toString() : value;
}

export function errorHandler(error: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (res.headersSent) return;

  if (error instanceof HttpError) {
    res.status(error.status).json({
      error: error.code,
      message: error.message,
      ...(error.issues === undefined ? {} : { issues: error.issues }),
    });
    return;
  }

  if (error instanceof NotLinkedError) {
    res.status(403).json({ error: 'NOT_LINKED', message: 'NOT_LINKED' });
    return;
  }

  if (error instanceof SyntaxError && 'body' in error) {
    res.status(400).json({ error: 'INVALID_JSON', message: 'Malformed JSON body' });
    return;
  }

  if (error instanceof ZodError) {
    res.status(400).json({
      error: 'VALIDATION',
      message: 'Invalid request',
      issues: error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
    return;
  }

  logger.error({ err: error }, 'Unhandled API error');
  captureException(error, { service: 'api', component: 'http' });
  res.status(500).json({ error: 'INTERNAL', message: 'Internal server error' });
}
