# syntax=docker/dockerfile:1.7
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --fetch-retries=10 --fetch-retry-mintimeout=2000 --fetch-retry-maxtimeout=60000 --no-audit --no-fund
COPY prisma ./prisma
RUN npx prisma generate

FROM deps AS build
ARG APP_VERSION=dev
ARG VITE_SENTRY_DSN=
ARG SENTRY_ENVIRONMENT=production
ARG SENTRY_ORG=
ARG SENTRY_PROJECT=
ENV APP_VERSION=${APP_VERSION}
ENV VITE_SENTRY_DSN=${VITE_SENTRY_DSN}
ENV SENTRY_ENVIRONMENT=${SENTRY_ENVIRONMENT}
ENV SENTRY_ORG=${SENTRY_ORG}
ENV SENTRY_PROJECT=${SENTRY_PROJECT}
COPY tsconfig.json tsconfig.web.json vite.config.ts index.html ./
COPY scripts ./scripts
COPY src ./src
RUN --mount=type=secret,id=sentry_auth_token,env=SENTRY_AUTH_TOKEN,required=false npm run build

FROM node:22-alpine AS runtime-base
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev --fetch-retries=10 --fetch-retry-mintimeout=2000 --fetch-retry-maxtimeout=60000 --no-audit --no-fund && npm cache clean --force
# The base image's npm bundles cross-spawn, which current Trivy databases flag as
# critical. Keep npm (deploy commands use `npm run` / `npx`) but install a current
# npm, which uses @npmcli/promise-spawn instead.
RUN npm install -g npm@11.20.0 --no-audit --no-fund \
    && rm -rf /usr/local/lib/node_modules/npm/node_modules/cross-spawn \
    && npm cache clean --force
COPY --from=deps /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build /app/dist ./dist
COPY prisma ./prisma
USER node
EXPOSE 3000

# One-off migration job: docker build --target migrate
# Uses the deps stage so the Prisma CLI is available without a network download.
FROM deps AS migrate
CMD ["npx", "prisma", "migrate", "deploy"]

# Default image. SERVICE=api|bot|jobs is set by the platform/compose.
FROM runtime-base AS app
ARG APP_VERSION=dev
ENV APP_VERSION=${APP_VERSION}
ENV SERVICE=api
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["sh", "-c", "node dist/${SERVICE}/server.js"]
