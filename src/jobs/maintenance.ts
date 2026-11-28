import { logger } from '../infra/logger';
import { clearExpiredSessions } from '../infra/session';
import { expireReplyRoutes } from '../domain/feedback/service';
import { purgeExpired } from '../infra/idempotency';

/**
 * Housekeeping for durable state that replaces the legacy in-memory caches:
 * expired wizard sessions, consumed-reply routes, and idempotency keys.
 */
export async function pruneExpired(): Promise<void> {
  const [sessions, routes, keys] = await Promise.all([
    clearExpiredSessions(),
    expireReplyRoutes(),
    purgeExpired(),
  ]);
  if (sessions || routes || keys) {
    logger.info({ sessions, routes, keys }, 'Expired state pruned');
  }
}
