import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { sentryVitePlugin } from '@sentry/vite-plugin';
import process from 'node:process';
import { readFileSync } from 'node:fs';

function getSentryAuthToken(): string | undefined {
  if (process.env.SENTRY_AUTH_TOKEN) return process.env.SENTRY_AUTH_TOKEN;
  try {
    return readFileSync('/run/secrets/sentry_auth_token', 'utf8').trim() || undefined;
  } catch {
    return undefined;
  }
}

const sentryAuthToken = getSentryAuthToken();

const appVersion = process.env.APP_VERSION || 'dev';
const sentryUploadReady = Boolean(
  sentryAuthToken && process.env.SENTRY_ORG && process.env.SENTRY_PROJECT,
);

export default defineConfig({
  base: '/app/',
  // Keep the root .env from switching the production bundle to React's dev runtime.
  envDir: false,
  plugins: [
    react(),
    ...(sentryUploadReady
      ? [
          sentryVitePlugin({
            authToken: sentryAuthToken,
            org: process.env.SENTRY_ORG,
            project: process.env.SENTRY_PROJECT,
            release: { name: appVersion },
            sourcemaps: { assets: './dist/web/**', delete: true },
          }),
        ]
      : []),
  ],
  define: {
    'import.meta.env.VITE_SENTRY_DSN': JSON.stringify(process.env.VITE_SENTRY_DSN || ''),
    'import.meta.env.VITE_SENTRY_ENVIRONMENT': JSON.stringify(
      process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || 'development',
    ),
    'import.meta.env.VITE_APP_VERSION': JSON.stringify(appVersion),
  },
  build: {
    outDir: 'dist/web',
    emptyOutDir: true,
    sourcemap: sentryUploadReady ? 'hidden' : false,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
      '/auth': 'http://localhost:3000',
      '/internal': 'http://localhost:3000',
      '/health': 'http://localhost:3000',
    },
  },
});
