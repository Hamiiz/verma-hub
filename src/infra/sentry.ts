import * as Sentry from '@sentry/node';
import { env } from '../config/env';

const sentryEnabled = Boolean(env.SENTRY_DSN) && env.NODE_ENV !== 'test';

Sentry.init({
  dsn: env.SENTRY_DSN || undefined,
  enabled: sentryEnabled,
  environment: env.SENTRY_ENVIRONMENT || env.NODE_ENV,
  release: process.env.APP_VERSION || process.env.FLY_IMAGE_REF || undefined,
  // Keep personal, auth and request payload data out of telemetry.
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
  },
  beforeSend(event) {
    event.user = undefined;
    event.request = undefined;
    event.extra = undefined;
    return event;
  },
});
Sentry.setTag('service', process.env.SERVICE || 'api');

export function setSentryService(service: 'api' | 'bot' | 'jobs' | 'combined'): void {
  Sentry.setTag('service', service);
}

export function captureException(error: unknown, tags: Record<string, string> = {}): void {
  if (!sentryEnabled) return;
  Sentry.withScope((scope) => {
    for (const [key, value] of Object.entries(tags)) scope.setTag(key, value);
    Sentry.captureException(error);
  });
}

export async function closeSentry(timeoutMs = 2_000): Promise<void> {
  if (sentryEnabled) await Sentry.close(timeoutMs);
}
