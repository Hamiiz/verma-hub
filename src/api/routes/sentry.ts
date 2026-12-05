import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env';
import { SCOPES } from '../../domain/scopes';
import { logger } from '../../infra/logger';
import { authenticate, requireScope } from '../auth';
import { asyncRoute, HttpError } from '../http';

const nullableString = z.string().nullable().optional();

const sentryIssueSchema = z.object({
  id: z.union([z.string(), z.number()]).transform(String),
  shortId: nullableString,
  title: nullableString,
  status: nullableString,
  level: nullableString,
  count: z.union([z.string(), z.number(), z.null()]).optional(),
  firstSeen: nullableString,
  lastSeen: nullableString,
  permalink: nullableString,
});

function safeHttpUrl(value: string | null | undefined): string {
  if (!value) return '';
  try {
    return new URL(value).toString();
  } catch {
    return '';
  }
}

export const sentryRouter = Router();
sentryRouter.use(authenticate, requireScope(SCOPES.PLATFORM_ADMIN));

sentryRouter.get(
  '/issues',
  asyncRoute(async (req, res) => {
    const status = z.enum(['unresolved', 'all']).default('unresolved').parse(req.query.status);
    const token = env.SENTRY_AUTH_TOKEN.trim();
    const org = env.SENTRY_ORG.trim();
    const project = env.SENTRY_PROJECT.trim();
    const missing = Object.entries({
      SENTRY_AUTH_TOKEN: token,
      SENTRY_ORG: org,
      SENTRY_PROJECT: project,
    })
      .filter(([, value]) => !value)
      .map(([key]) => key);
    if (missing.length > 0) {
      throw new HttpError(
        503,
        `Sentry access is not configured on the server (missing ${missing.join(', ')}).`,
        'SENTRY_NOT_CONFIGURED',
      );
    }

    const url = new URL(
      `/api/0/organizations/${encodeURIComponent(org)}/issues/`,
      env.SENTRY_API_URL,
    );
    url.searchParams.set('project', project);
    url.searchParams.set('limit', '50');
    url.searchParams.set('statsPeriod', '24h');
    url.searchParams.set('sort', 'date');
    url.searchParams.set('query', status === 'unresolved' ? 'is:unresolved' : '');

    let response: Response;
    try {
      response = await fetch(url, {
        headers: {
          accept: 'application/json',
          authorization: `Bearer ${token}`,
        },
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      logger.warn({ err: error, org, project }, 'Could not reach the Sentry API');
      throw new HttpError(502, 'Could not reach Sentry. Try again shortly.', 'SENTRY_UNAVAILABLE');
    }

    if (!response.ok) {
      logger.warn(
        { status: response.status, org, project },
        'Sentry rejected the issues request',
      );
      const hint =
        response.status === 401 || response.status === 403
          ? 'Check that SENTRY_AUTH_TOKEN has the event:read scope, and set SENTRY_API_URL if your organization uses a regional Sentry host.'
          : response.status === 404
            ? 'Check the SENTRY_ORG and SENTRY_PROJECT slugs.'
            : 'Try again shortly.';
      throw new HttpError(
        502,
        `Sentry returned HTTP ${response.status}. ${hint}`,
        'SENTRY_UPSTREAM_ERROR',
      );
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new HttpError(502, 'Sentry returned an invalid response.', 'SENTRY_INVALID_RESPONSE');
    }

    const parsed = z.array(sentryIssueSchema).safeParse(body);
    if (!parsed.success) {
      logger.warn(
        { issues: parsed.error.issues.slice(0, 3), org, project },
        'Sentry returned an unexpected issue payload',
      );
      throw new HttpError(502, 'Sentry returned an invalid response.', 'SENTRY_INVALID_RESPONSE');
    }

    res.setHeader('cache-control', 'private, no-store');
    res.json({
      issues: parsed.data.map((issue) => ({
        id: issue.id,
        shortId: issue.shortId ?? '',
        title: issue.title ?? 'Untitled issue',
        status: issue.status ?? 'unresolved',
        level: issue.level ?? 'error',
        count: String(issue.count ?? '0'),
        firstSeen: issue.firstSeen ?? null,
        lastSeen: issue.lastSeen ?? null,
        permalink: safeHttpUrl(issue.permalink),
      })),
      status,
    });
  }),
);
