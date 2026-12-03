import * as Sentry from '@sentry/react';

const dsn = import.meta.env.VITE_SENTRY_DSN;

if (dsn) {
  Sentry.init({
    dsn,
    environment: import.meta.env.VITE_SENTRY_ENVIRONMENT || import.meta.env.MODE,
    release: import.meta.env.VITE_APP_VERSION || undefined,
    // The Miniapp includes agent names and feedback content; avoid user-level
    // fields, request payloads, and click breadcrumbs in telemetry.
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
    beforeBreadcrumb(breadcrumb) {
      return breadcrumb.category?.startsWith('ui.') ? null : breadcrumb;
    },
  });
}

export { Sentry };
