import type { Router } from 'express';
import { describe, expect, it } from 'vitest';
import { openapiDocument } from '../src/api/openapi';
import { adminRouter } from '../src/api/routes/admin';
import { appsRouter } from '../src/api/routes/apps';
import { authRouter } from '../src/api/routes/auth';
import { feedbackRouter } from '../src/api/routes/feedback';
import { healthRouter } from '../src/api/routes/health';
import { incentiveRouter } from '../src/api/routes/incentive';
import { internalRouter } from '../src/api/routes/internal';
import { overtimeRouter } from '../src/api/routes/overtime';

interface RouterLayer {
  route?: { path: string; methods: Record<string, boolean> };
  handle?: { stack?: RouterLayer[] };
}

const HTTP_METHODS = new Set(['get', 'post', 'patch', 'put', 'delete']);

function collectRoutes(router: Router, prefix: string, found: Set<string>): void {
  for (const layer of (router as unknown as { stack: RouterLayer[] }).stack) {
    if (layer.route) {
      for (const method of Object.keys(layer.route.methods)) {
        if (!HTTP_METHODS.has(method)) continue;
        const path = `${prefix}${layer.route.path}`
          .replace(/\/:([A-Za-z0-9_]+)/g, '/{$1}')
          .replace(/\/$/, '');
        found.add(`${method.toUpperCase()} ${path || '/'}`);
      }
    } else if (layer.handle?.stack) {
      collectRoutes(layer.handle as unknown as Router, prefix, found);
    }
  }
}

describe('OpenAPI coverage', () => {
  it('documents every registered API route', () => {
    const routes = new Set<string>();
    for (const [prefix, router] of [
      ['/health', healthRouter],
      ['/auth', authRouter],
      ['/api/apps', appsRouter],
      ['/internal', internalRouter],
      ['/api/incentives', incentiveRouter],
      ['/api/feedback', feedbackRouter],
      ['/api/overtime', overtimeRouter],
      ['/api/admin', adminRouter],
    ] as Array<[string, Router]>) {
      collectRoutes(router, prefix, routes);
    }

    const documented = new Set<string>();
    for (const [path, methods] of Object.entries(openapiDocument.paths)) {
      for (const method of Object.keys(methods)) {
        if (HTTP_METHODS.has(method)) documented.add(`${method.toUpperCase()} ${path}`);
      }
    }

    const missing = [...routes].filter((route) => !documented.has(route)).sort();
    expect(missing).toEqual([]);
  });
});
