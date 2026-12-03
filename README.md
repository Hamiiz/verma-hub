# Verma Hub

Unified Department Hub platform for the three production Telegram bots (`feedback`, `incentivize`, `otlock`). One Telegraf bot, one Express REST API, one Postgres database, with OpenAPI docs at `/docs`.

## Guiding rules

1. **Original repositories stay untouched.** The live repos in `../feedback`, `../incentivize` and `../otlock` keep running on their own databases and webhooks until cutover. `npm run verify:originals` checks their SHA-256 hashes against `original-checksums.json` and fails if a byte changes.
2. **`reference/` is editable source material.** `reference/{feedback,incentivize,otlock}` are working copies used for the port. Runtime code never imports from `reference/`; CI enforces this.
3. **Business logic is preserved.** Rules from the source audit live in `src/domain/`. The only intentional divergences are true per-submission feedback anonymity with working replies, and platform hardening (durable sessions, shared idempotency, retries).
4. **Telegram ID is the auth anchor.** Each domain keeps its own local identity: `nameId` for incentives, agent name for overtime, anonymous/ban state for feedback.
5. **Strict 1:1 incentive links.** `incentive_links.telegram_id` is the primary key and `incentive_links.employee_id` is unique. `npm run audit:links` verifies both before migration.

## Layout

```
reference/              editable copies of the legacy sources (not imported at runtime)
src/config/             validated environment configuration
src/infra/              Prisma, logger, JWT, rate limit, outbox, durable sessions, idempotency
src/domain/
  incentive/            frozen nameId rules, linking, upload, reports, notifications
  feedback/             anonymity, categories, moderation, sealed reply routes
  overtime/             signup/capacity/deadline rules, CSV, closure workflow
src/api/                Express REST API, OpenAPI at /docs and /openapi.json
src/bot/                single Telegraf bot: menu, domain commands, durable wizards
src/jobs/               outbox delivery, deadline sweep, state pruning
src/web/                React Mini App: Telegram auth, Home hub, admin console
src/uitokens/           design kit source (style only, no copied assets or copy)
prisma/                 schema and migrations
tests/                  rule-parity, anonymity and platform tests
scripts/                original-repo checksums, smoke checks
.github/workflows/      ci, deploy-staging (Render), deploy-prod (Fly.io)
render.yaml             staging blueprint (Render)
fly*.toml               production apps (API, bot, jobs) on Fly.io
```

## Domains

### Incentives
`Month-Year` keys, six-row history trim, `nameId` derivation and aliases, raw `0.80` similarity merge, fuzzy suggestions, Excel preview/import, broadcasts and all legacy reports. Admin actions require `incentive.admin`.

### Feedback
- Anonymity is chosen **per submission**, never inferred from a sticky profile flag.
- Anonymous notifications show only an `ANON-XXXXX` alias; no name, username, Telegram ID or `tg://` link is written to any readable table.
- The reply path is a sealed one-shot token keyed by the admin notification's `message_id`. An admin replies to that message and the token delivers the response to the original sender.
- Media (photo, video, voice, audio, document, sticker, video note), categories, bans and statistics are supported.

### Overtime
- Cross-event conflicts are **same-day only across open events**; different days in overlapping open OTs are allowed.
- Capacity counts **distinct agents**, not signup rows.
- Signups revalidate event state, disabled days, class permissions, conflicts and capacity under a Postgres advisory lock at commit time.
- Deadline and capacity closures are **review-first**: close + disable the group button + DM admins immediately; final list and CSV are posted only after approval. The legacy dashboard direct-close equivalent is available through the REST API.
- `allowed_classes = []` means all classes; CSV tables use the legacy `TOPLIST, IB, DIALER, SUPERVISOR` order.

## Local development

```bash
cp .env.example .env
npm install
npx prisma generate
npx prisma migrate dev
npm run seed
npm run dev:api
npm run dev:bot
npm run dev:jobs
```

- API: `http://localhost:3000` — docs at `/docs`, raw spec at `/openapi.json`
- Health: `GET /health` (DB-backed)
- Bot: long-polling when `TELEGRAM_WEBHOOK_URL` is empty; otherwise a secret-validated webhook at `/telegram/webhook`
- `xlsx` is pinned to the SheetJS CDN release `0.20.3`; the public npm registry still publishes only `0.18.5`. The lockfile carries the CDN tarball so installs remain reproducible.

### Mini App

- Telegram `initData` is the only auth flow. The app calls `POST /auth/miniapp`; there is no password form.
- JWT scopes gate the admin tabs. Feedback replies use sealed one-shot routes and never expose sender identity; admins can keep replying to the latest bot confirmation.
- Platform admins manage app visibility in Admin Console > Apps. Hidden apps disappear from Home, navigation and the bot menu; new apps join the shared registry and default to visible. Time Off is visible by default and can be hidden by an admin.
- React/Vite source lives in `src/web`. Tokens are generated from `src/uitokens/tokens.json`; the design kit supplies style only.
- `npm run dev:web` serves the app at `http://localhost:5173/app/` and proxies API, auth, internal and health requests to port 3000.
- `npm run build` emits the static app to `dist/web`. The same Express service serves it at `/app`; there is no separate Mini App deployment.
- `npm run tokens:generate` regenerates CSS variables. `npm run check:contrast` verifies both Telegram themes.
- Overtime is available as its own Mini App module and uses the OTLock tables and validation rules. First-time agents save their roster name once; subsequent Mini App and bot signups keep that name fixed. Admins can publish/edit events, review signups, export CSVs, close signup for review and approve final lists.

With Docker instead:

```bash
docker compose up --build
```

## Verification

```bash
npm run build          # TypeScript build
npm test               # rule-parity, anonymity and platform tests
npm run verify:originals  # proves the live original repos remain byte-identical
npm run check:contrast # verifies dark and light token contrast
npm run audit:links    # fails if a Telegram ID has >1 nameId or vice versa
npm run smoke          # requires a running API in API_BASE_URL; checks /app/
```

## Migration and cutover

1. Point `LEGACY_INCENTIVE_DATABASE_URL`, `LEGACY_FEEDBACK_DATABASE_URL` and `LEGACY_OTLOCK_DATABASE_URL` at **read-only** replicas of the old databases.
2. `npm run audit:links` — any 1:1 violation halts the incentive migration with a report.
3. `npm run migrate:incentive` (dry run), then `npm run migrate:incentive -- --apply`.
4. Replay fixture flows through both bots and diff against the frozen rule checklists.
5. Deploy to staging (Render), run smoke + integration tests against the staging bot and group chat.
6. Manual approval → production (Fly.io). Cutover is a Telegram webhook switch.
7. Rollback = point the webhook back to the legacy bot. Legacy databases are never modified.

## Deployment

- **CI (every PR):** `npm ci` → `npm run check:reference-imports` → Prisma generate → build → tests → compose validation → image build → critical-vulnerability scan. Original-repo checksums are verified locally with `npm run verify:originals` because CI does not contain the live original repos.
- **Staging (push to `main`):** build/push immutable SHA-tagged image and the mutable `:staging` tag → one Render deploy hook → health wait → runtime readiness wait → smoke → live staging bot webhook check. The single Render Web Service listens immediately, runs migrations in-process, then starts jobs and the bot, so Render never kills it while waiting on a pre-listen migration command.
- **Production (manual `workflow_dispatch`, protected environment):** same verification → build/push → Fly deploy (expand migration as release command) → bot → jobs → smoke → auto-rollback on failure.

Render staging uses one free Web Service running the combined entrypoint:

| Service | Render type | Docker Command |
| --- | --- | --- |
| Verma Hub staging | Web Service | `npm run start:render` |

Render labels this field **Docker Command** for image-based services. Use that field; there is no separate Start Command field for Docker images.

That one process serves:

```text
/health             process liveness for Render
/runtime            migration + jobs readiness for the deploy workflow
/app/               Telegram Mini App
/docs/              OpenAPI docs
/telegram/webhook   Telegram webhook
/api/*              REST API
```

`/health` returns 200 as soon as the HTTP server is listening. `/runtime` returns 503 until migrations, automatic app-visibility seeding, automatic admin-role seeding from `INITIAL_ADMIN_IDS` / `ADMIN_IDS`, and background workers are ready, so the staging workflow waits for it before running smoke checks.

Point it at `ghcr.io/hamiiz/verma-hub:staging`. GHCR repository paths must be lowercase, so use `hamiiz`, not `Hamiiz`. Do not create a Static Site or separate bot/jobs services; the Mini App is served by the API at `/app`.

For the first setup, build and push `:staging` once, create the one Render Web Service and its deploy hook, add the GitHub Environment secrets, then push `main`. A free Render service sleeps when idle, so staging bot checks may wake it first; this is acceptable for staging but not production.

Secrets live only in GitHub repository/environment settings and platform secret stores. `.env.example` is the only env file in Git.

Required deployment configuration:

| Purpose | Variables |
| --- | --- |
| GHCR publishing | `GHCR_PAT` as a repository secret: rotated PAT with `write:packages` |
| Unified bot | `BOT_TOKEN`, `BOT_USERNAME`, `TELEGRAM_WEBHOOK_URL`, `WEBHOOK_SECRET`, `API_BASE_URL` |
| Bot → API auth | `JWT_SECRET`, `BOT_SERVICE_SECRET` |
| Domain destinations | `ADMIN_CHAT_ID` (feedback), `GROUP_CHAT_ID` (overtime) |
| Admin bootstrap | `INITIAL_ADMIN_IDS` / `ADMIN_IDS` (all receive incentive, feedback, overtime and platform admin scopes) |
| Migration | `LEGACY_INCENTIVE_DATABASE_URL`, `LEGACY_FEEDBACK_DATABASE_URL`, `LEGACY_OTLOCK_DATABASE_URL` |
| Staging workflow | `RENDER_DEPLOY_HOOK`, `STAGING_API_URL`, `WEBHOOK_SECRET` |
| Production workflow | `FLY_API_TOKEN`, `PROD_API_URL` |
| Sentry server events | `SENTRY_DSN` set as a secret on the Render staging service and each Fly app |
| Sentry Admin Console | Render API service: `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT`; Fly API receives them from the production GitHub environment |
| Miniapp Sentry + source maps | `VITE_SENTRY_DSN`, `SENTRY_ORG`, `SENTRY_WEB_PROJECT` as GitHub environment variables; `SENTRY_AUTH_TOKEN` as a GitHub environment secret |

Additional overtime admins are runtime-managed through `/api/overtime/admins`; feedback admins need the `feedback.admin` scope.

## Environment notes

`BOT_TOKEN` and `BOT_USERNAME` drive the unified bot and OT deep links. `ADMIN_CHAT_ID` receives feedback notifications; `GROUP_CHAT_ID` receives OT announcements and final lists. `ADMIN_IDS` and `INITIAL_ADMIN_IDS` seed super-admin scopes; additional overtime admins are managed at runtime through `/api/overtime/admins`. Feedback admins need the `feedback.admin` scope.

Sentry is optional until `SENTRY_DSN` is configured. The Node SDK reports unexpected API, bot and jobs exceptions; the Miniapp DSN is built into the browser bundle separately. Pino remains the local structured logger. Set the same Node DSN on the API, bot and jobs services, and use the matching Sentry project variables and auth token in the GitHub staging and production environments to upload Miniapp source maps. Source maps are removed from the built app after upload. Error events omit request details, user identity, cookies, headers, bodies and UI-click breadcrumbs; tracing and replay are disabled.

The platform admin console includes a read-only Sentry issues tab. Configure `SENTRY_ORG` and `SENTRY_PROJECT` with the Sentry organization and project slugs, plus `SENTRY_AUTH_TOKEN` with `event:read`. The GitHub environment token also needs `project:releases` to upload source maps. On Fly, the production workflow stores these values as secrets on the API app; on Render, add them to the API service environment. The Sentry API URL defaults to `https://sentry.io`; set `SENTRY_API_URL` if your Sentry organization uses a regional API host.

## Frozen behaviors

`Month-Year` keys, six-row history trim, `nameId` derivation and aliases, raw `0.80` merge threshold, empty `allowed_classes` = all classes, distinct-agent capacity, cross-event same-day block, review-first OT closure, and all EAT/local/UTC conventions. Only feedback anonymity and platform-level hardening are allowed to differ.
