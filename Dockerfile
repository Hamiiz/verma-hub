FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --fetch-retries=10 --fetch-retry-mintimeout=2000 --fetch-retry-maxtimeout=60000 --no-audit --no-fund
COPY prisma ./prisma
RUN npx prisma generate

FROM deps AS build
COPY tsconfig.json tsconfig.web.json vite.config.ts index.html ./
COPY scripts ./scripts
COPY src ./src
RUN npm run build

FROM node:22-alpine AS runtime-base
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev --fetch-retries=10 --fetch-retry-mintimeout=2000 --fetch-retry-maxtimeout=60000 --no-audit --no-fund && npm cache clean --force
# The runtime only executes node, so drop the base image's bundled npm toolchain.
# It ships its own dependency tree (e.g. cross-spawn) that is irrelevant here and
# otherwise shows up as a vulnerability in image scans.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx \
    /usr/local/lib/node_modules/corepack /usr/local/bin/corepack /root/.npm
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
