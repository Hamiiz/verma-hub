import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env';
import { SCOPES } from '../../domain/scopes';
import { authenticate, requireScope } from '../auth';
import { asyncRoute, HttpError } from '../http';

const sentryIssueSchema = z.object({
  id: z.string(),
  shortId: z.string().optional().default(''),
  title: z.string().optional().default('Untitled issue'),
  status: z.string().optional().default('unresolved'),
  level: z.string().optional().default('error'),
  count: z.union([z.string(), z.number()]).optional().default('0'),
  firstSeen: z.string().nullable().optional(),
  lastSeen: z.string().nullable().optional(),
  permalink: z.string().url().optional().default(''),
});

export const sentryRouter = Router();
sentryRouter.use(authenticate, requireScope(SCOPES.PLATFORM_ADMIN));

sentryRouter.get(
  '/issues',
  asyncRoute(async (req, res) => {
    const status = z.enum(['unresolved', 'all']).default('unresolved').parse(req.query.status);
    if (!env.SENTRY_AUTH_TOKEN || !env.SENTRY_ORG || !env.SENTRY_PROJECT) {
      throw new HttpError(503, 'Sentry access is not configured on the server', 'SENTRY_NOT_CONFIGURED');
    }

    const url = new URL(
      `/api/0/organizations/${encodeURIComponent(env.SENTRY_ORG)}/issues/`,
      env.SENTRY_API_URL,
    );
    url.searchParams.set('project', env.SENTRY_PROJECT);
    url.searchParams.set('limit', '50');
    url.searchParams.set('statsPeriod', '24h');
    url.searchParams.set('sort', 'date');
    url.searchParams.set('query', status === 'unresolved' ? 'is:unresolved' : '');

    let response: Response;
    try {
      response = await fetch(url, {
        headers: {
          accept: 'application/json',
          authorization: `Bearer ${env.SENTRY_AUTH_TOKEN}`,
        },
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new HttpError(502, 'Could not reach Sentry. Try again shortly.', 'SENTRY_UNAVAILABLE');
    }

    if (!response.ok) {
      throw new HttpError(502, 'Sentry could not return issue data. Check the server token and project settings.', 'SENTRY_UPSTREAM_ERROR');
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new HttpError(502, 'Sentry returned an invalid response.', 'SENTRY_INVALID_RESPONSE');
    }

    const parsed = z.array(sentryIssueSchema).safeParse(body);
    if (!parsed.success) {
      throw new HttpError(502, 'Sentry returned an invalid response.', 'SENTRY_INVALID_RESPONSE');
    }

    res.setHeader('cache-control', 'private, no-store');
    res.json({
      issues: parsed.data.map((issue) => ({
        id: issue.id,
        shortId: issue.shortId,
        title: issue.title,
        status: issue.status,
        level: issue.level,
        count: String(issue.count),
        firstSeen: issue.firstSeen ?? null,
        lastSeen: issue.lastSeen ?? null,
        permalink: issue.permalink,
      })),
      status,
    });
  }),
);
