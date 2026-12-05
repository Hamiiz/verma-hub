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

/**
 * Environment UIs often paste values with quotes or a full "Bearer ..." header.
 * Normalize them so a correct token is not rejected because of formatting.
 */
function normalizeSecret(value: string): string {
  return value
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/^Bearer\s+/i, '')
    .trim();
}

function upstreamDetail(body: string): string {
  try {
    const parsed = JSON.parse(body) as { detail?: unknown; error?: unknown; message?: unknown };
    const detail = parsed.detail ?? parsed.error ?? parsed.message;
    return typeof detail === 'string' ? detail.slice(0, 160) : '';
  } catch {
    return '';
  }
}

const SENTRY_REGIONS = ['https://us.sentry.io', 'https://de.sentry.io'];
let preferredRegion: string | null = null;

export function resetSentryRegionCache(): void {
  preferredRegion = null;
}

/**
 * Sentry auth tokens are region-scoped. If the app is still pointed at the
 * generic host, retry the two SaaS regions once so a valid regional token is
 * not reported as a bad token.
 */
export async function requestIssues(
  base: string,
  path: string,
  params: URLSearchParams,
  token: string,
): Promise<Response> {
  const attempt = (origin: string) => {
    const url = new URL(path, origin);
    url.search = params.toString();
    return fetch(url, {
      headers: {
        accept: 'application/json',
        authorization: `Bearer ${token}`,
      },
      signal: AbortSignal.timeout(10_000),
    });
  };

  const primary = preferredRegion ?? base;
  const response = await attempt(primary);
  const canRetry =
    (response.status === 401 || response.status === 403) &&
    new URL(primary).host === 'sentry.io';
  if (!canRetry) return response;

  for (const region of SENTRY_REGIONS) {
    const retry = await attempt(region);
    if (retry.ok) {
      preferredRegion = region;
      logger.info({ region }, 'Using Sentry regional API');
      return retry;
    }
  }
  return response;
}

export const sentryRouter = Router();
sentryRouter.use(authenticate, requireScope(SCOPES.PLATFORM_ADMIN));

sentryRouter.get(
  '/issues',
  asyncRoute(async (req, res) => {
    const status = z.enum(['unresolved', 'all']).default('unresolved').parse(req.query.status);
    const token = normalizeSecret(env.SENTRY_AUTH_TOKEN);
    const org = normalizeSecret(env.SENTRY_ORG);
    const project = normalizeSecret(env.SENTRY_PROJECT);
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
    if (/^https?:\/\//i.test(token)) {
      throw new HttpError(
        503,
        'SENTRY_AUTH_TOKEN is a DSN, not an auth token. Create an auth token with event:read in Sentry settings.',
        'SENTRY_NOT_CONFIGURED',
      );
    }

    const path = `/api/0/organizations/${encodeURIComponent(org)}/issues/`;
    const params = new URLSearchParams({
      project,
      limit: '50',
      statsPeriod: '24h',
      sort: 'date',
      query: status === 'unresolved' ? 'is:unresolved' : '',
    });

    let response: Response;
    try {
      response = await requestIssues(env.SENTRY_API_URL, path, params, token);
    } catch (error) {
      logger.warn({ err: error, org, project }, 'Could not reach the Sentry API');
      throw new HttpError(502, 'Could not reach Sentry. Try again shortly.', 'SENTRY_UNAVAILABLE');
    }

    if (!response.ok) {
      const detail = upstreamDetail(await response.text().catch(() => ''));
      const host = new URL(preferredRegion ?? env.SENTRY_API_URL).host;
      logger.warn(
        { status: response.status, detail, org, project, host },
        'Sentry rejected the issues request',
      );
      const hint =
        response.status === 401 || response.status === 403
          ? 'Create an auth token in the same Sentry region with the event:read scope, then set SENTRY_AUTH_TOKEN. Set SENTRY_API_URL to that region (https://us.sentry.io or https://de.sentry.io) if it is not the default.'
          : response.status === 404
            ? 'Check the SENTRY_ORG and SENTRY_PROJECT slugs.'
            : 'Try again shortly.';
      throw new HttpError(
        502,
        `Sentry returned HTTP ${response.status}${detail ? ` (${detail})` : ''} for organization "${org}" via ${host}. ${hint}`,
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
