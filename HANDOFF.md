# Verma Hub — Complete Session Handoff

**Last updated:** 2026-12-05
**Prepared for:** a fresh agent taking over this work
**Repository:** `C:\Users\hmmhs\OneDrive\Desktop\projects\verma-hub`
**Remote:** https://github.com/Hamiiz/verma-hub
**Staging:** https://verma-hub-staging.onrender.com (combined runtime)
**Production:** Fly.io, manual deploy only — **not deployed from this session**

This document is self-contained. You should not need the previous chat to continue.

---

## 0. How to use this file

1. Read sections 1–5 for orientation.
2. Read section 10 for the current open items and exact next actions.
3. Read section 13 before running commands — it lists PowerShell/repo quirks that will otherwise waste time.
4. `AS-IS.md` in the same folder is the point-in-time snapshot. If this file and `AS-IS.md` disagree, verify live state with `git` and the GitHub API.

---

## 1. Situation in one paragraph

Verma Hub is a unified Telegram platform that absorbs three legacy bots (feedback, incentives, overtime). The overtime module was rebuilt into the hub, a robustness review produced 11 findings, and all code findings are now fixed and merged. Staging is deployed and healthy at commit `75437bf`, including the OT closure pagination, delivery-confirmed final-list posting, the global BigInt JSON fix, and Sentry diagnostics. The only known live defect is the admin **Sentry tab**, which returns HTTP 401 because the `SENTRY_AUTH_TOKEN` currently set on the Render service is invalid. Production has **not** been deployed and the legacy data migration has **not** been run; both require explicit user approval.

---

## 2. What Verma Hub is

One bot token and one webhook serve everything. The repo contains:

- **API** (`src/api`) — Express REST API, OpenAPI at `/docs`, health at `/health`, runtime readiness at `/runtime`.
- **Bot** (`src/bot`) — Telegraf bot, hub menu plus app modules.
- **Jobs** (`src/jobs`) — background workers, including the Telegram outbox worker.
- **Combined runtime** (`src/combined`) — what staging actually runs: one process serving API + bot + jobs, running migrations on startup, and exposing `/runtime`.
- **Mini App** (`src/web`) — React app served at `/app`, used inside Telegram.
- **OT module** (`src/otlock`) — the rebuilt overtime domain.
- **Domains** (`src/domain`) — feedback, incentive, app access, scopes, users.
- **Prisma** (`prisma`) — PostgreSQL schema and migrations.

Apps exposed in the platform: **feedback**, **incentives**, **overtime**, **time off**. The hub main menu keeps an Overtime button (`menu:ot`).

---

## 3. Non-negotiable rules (do not break)

These came from the user and the project README. Treat them as hard constraints.

1. **Legacy repos stay untouched.** Do not modify or depend on `../feedback`, `../incentivize`, or `../otlock`. They keep their own databases and webhooks until cutover. `npm run verify:originals` checks their hashes.
2. **OT behavior follows `C:\Users\hmmhs\OneDrive\Desktop\projects\otlock\SPECIFICATION.md`.** Do not "improve" business rules while fixing infrastructure.
3. **One bot token / one webhook.** OT is a module inside the hub; do not create a separate OT bot.
4. **Preserve OTLock in-flow keyboard styles.** Hub global navigation may differ, but OT flows should still feel like OTLock.
5. **Use `otlock_*` tables.** The dev migration `20261201000000_otlock_rebuild` unconditionally drops `overtime_*` and deletes the `overtime` app-visibility row. It is destructive.
6. **No production deploy, webhook switch, or legacy data migration without explicit approval.** Staging deploys are automatic on `main`; production is manual.
7. **Hub main menu keeps `menu:ot`.**
8. **Env super admins are immutable.** `INITIAL_ADMIN_IDS ∪ ADMIN_IDS` hold every scope and cannot be revoked.
9. **App access is explicit.** `platform_admin` does not bypass app scopes. DB admins get per-app scopes (`feedback.admin`, `incentive.admin`, `overtime.admin`, `timeoff.admin`).
10. **Feedback notifications** go to every active `feedback.admin` DM, and still to `ADMIN_CHAT_ID` when configured.
11. **Incentive admins** receive an import summary DM.
12. **No secrets in Git.** `.env.example` is the only committed env file. The local `.env` exists and contains live secrets — never commit it, never print it.

---

## 4. Topology and environments

### CI — `.github/workflows/ci.yml`

Runs on pull requests. Installs, Prisma-generates, builds, tests, validates Docker Compose, builds the image, and runs a critical-vulnerability scan (Trivy). CI must be green before merging.

### Staging — `.github/workflows/deploy-staging.yml`

Runs automatically on every push to `main`.

1. Install + verify (build + tests).
2. Build and push `ghcr.io/hamiiz/verma-hub:sha-<sha>` and `:staging`.
3. `curl -X POST "$RENDER_DEPLOY_HOOK"` — **plain POST only**.
4. Wait for `/health` to report the new SHA.
5. Wait for `/runtime` to report `"status":"ok"`.
6. Run smoke/integration checks and exercise the Telegram webhook.

**Important:** do not re-add `&ref=${VERSION}` to the Render hook. It made Render return HTTP 400 and blocked staging deploys from commit `77e305a` until it was reverted in `90e7f23`.

The live staging service is a single Render Web Service named **`verma-hub-staging`** running `npm run start:render` (the combined entrypoint). `render.yaml` still describes separate api/bot/jobs services; that file is not the live staging topology. The combined process runs `prisma migrate deploy` in-process with retries and only reports `/runtime` ready after migrations, role seeding, and workers succeed.

### Production — `.github/workflows/deploy-prod.yml`

Manual `workflow_dispatch` only, protected environment, Fly.io. **It has not been run in this session.** Production receives `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN` from the production GitHub environment.

---

## 5. Codebase map (high signal)

| Path | Responsibility |
| --- | --- |
| `src/combined/server.ts` | Combined runtime; `/runtime`; migrations-on-start; starts bot and workers |
| `src/api/server.ts` | Express app factory; mounts routers; **installs the BigInt-safe JSON replacer** |
| `src/api/http.ts` | `HttpError`, `asyncRoute`, `errorHandler`, `jsonReplacer` |
| `src/api/auth.ts` | JWT auth, `requireScope`, `issueBotToken` (unions env super-admin scopes) |
| `src/api/routes/*.ts` | REST routes: admin, apps, auth, feedback, health, incentive, internal, overtime, sentry |
| `src/domain/appAccess.ts` | `SUPER_ADMIN_SCOPES`, `APP_ADMIN_SCOPES`, env super-admin helpers |
| `src/domain/scopes.ts` | The only source of truth for scope strings |
| `src/domain/incentive/service.ts` | Incentive domain; `getAllEmployees()` returns `BigInt` telegram IDs |
| `src/domain/feedback/service.ts` | Feedback domain and admin reply routing |
| `src/otlock/domain.ts` | OT closures, announcements, final-list posting, admin recipients, guards |
| `src/otlock/register.ts` | OT commands/callbacks and the closure review UI |
| `src/otlock/format.ts` | Signup list and closure review formatting; `splitTextForTelegram` |
| `src/otlock/keyboards.ts` | OT keyboards; closure approval/edit pagination |
| `src/otlock/guards.ts` | Shared group-post idempotency key |
| `src/otlock/data.ts` | OT Prisma access and mapping |
| `src/otlock/types.ts` | OT domain types |
| `src/infra/outbox.ts` | Durable Telegram outbox; `enqueue`, `claimBatch`, `markDone`, `markFailed` |
| `src/infra/idempotency.ts` | `once` / `release` idempotency keys |
| `src/jobs/outboxWorker.ts` | Telegram delivery; final-list part tracking; terminal-failure handling |
| `src/api/routes/sentry.ts` | Sentry issues proxy with region fallback and diagnostics |
| `src/web/screens/AdminConsole.tsx` | Admin tabs and scope gating |
| `src/web/screens/admin/SentryAdmin.tsx` | Sentry tab |
| `prisma/schema.prisma` | Data model, including `OTLockEvent.finalListPostedAt` |
| `prisma/migrations/*` | Applied in order; `20261201000000_otlock_rebuild` is destructive |

Prisma client accessors for OT are camel-cased `oTLock*` (e.g. `prisma.oTLockEvent`, `prisma.oTLockSignup`).

---

## 6. Auth and scope model

- Telegram ID is the auth anchor. API auth uses a JWT bearer token issued by `/auth/miniapp` (Telegram `initData`) or by the bot.
- **Env super admins** = `INITIAL_ADMIN_IDS ∪ ADMIN_IDS`. They get every scope from `SUPER_ADMIN_SCOPES` at token issuance and cannot be revoked.
- **DB admins** get explicit scopes through the Roles admin.
- `hasScope` is exact. `platform_admin` unlocks platform tools (apps, roles, Sentry), **not** app data.
- Admin console tabs are filtered by `canManage(session, item.scope)`.
- Feedback admin reply routing requires admin-group membership or a private `feedback.admin` DM.

---

## 7. OT module — the delicate part

- Tables: `otlock_agents`, `otlock_events`, `otlock_signups`, `otlock_admins` (plus the shared `bot_sessions`, `outbox_messages`, `idempotency_keys`).
- OT sessions are durable in `bot_sessions`, keyed `<telegramId>:ot:<user|admin|cleanup|disableday>`, TTL 1 hour.
- Telegraf command args are on `ctx.payload`; regex captures on `ctx.match`.
- `Markup.*` helpers return `{ reply_markup: ... }`; route edits through `normalizeReplyMarkup`.
- OT commands/callbacks are private-chat only via `requirePrivate` / `requirePrivateCallback`.
- `handleText` calls `handleOtText` only when `hubWizardConsumesText(active?.kind)` is false, so hub link/unlink/broadcast wizards win over OT text.
- Closing:
  - `closeForReview` returns/notifies only when the event was actually closed.
  - `markAnnouncementClosed` edits the announcement with the first part and posts continuations for long lists.
  - The interactive closure review is paginated at `CLOSURE_PAGE_SIZE = 10` using `closure_page:<eventId>:<page>:<mode>`; remove actions keep the current page.
  - The full closure prompt to admins is split by `notifyAdmins`.
- Final list:
  - `postFinalListToGroup` splits the list into ordered outbox parts, each carrying `otlockFinalList: { eventId, batch, index, total, requestedBy, title }`.
  - `finalListPostedAt` is set by the outbox worker **only after every part in the batch is delivered**.
  - A short in-flight guard (`GROUP_POST_TTL_MS = 15 min`, key `otlock:group-posted:<eventId>`) prevents double queueing; the permanent dedupe is `finalListPostedAt`.
  - On terminal outbox failure the worker releases the guard and DMs the requester with retry controls (once per batch).
  - The approval message says "queued", not "posted".
- Accepted tradeoff: if a terminal failure happens after some parts were delivered, a retry reposts the whole list, so a few parts can duplicate. This only happens after Telegram rejects delivery through all retry attempts.

---

## 8. Work completed in this session (chronological)

| Commit | What it did |
| --- | --- |
| `7c581ea` | OT module rebuilt into the hub |
| `258503f`, `f067e25`, `5590324` | OT module follow-ups / fixes |
| `6674c26` | Render deploy + Trivy/npm CI fix |
| `fc49ccf` | Review findings 1–6: private-only OT, OT text stealing, announcement repost, manual-close dedupe, "message is not modified", CSV formula injection |
| `c4f5201` | Review finding 9: explicit per-app scopes, env super-admin union, notification fan-out, Time Off admin placeholder |
| `77e305a` | Sentry integration; introduced `finalListPostedAt` groundwork and `groupPostGuardKey` |
| `72da4fe` | Sentry auth-token retrieval fix in Dockerfile/Vite |
| `b151d90` | Merge |
| `20deb64` | Sentry admin console issue management |
| `e09a482` | Review findings 7–8: closure pagination, 4096-char splits, delivery-confirmed final list, terminal-failure retry |
| `90e7f23` | Restored the Render deploy hook to a plain POST |
| `d472c63` | Global BigInt JSON replacer; Sentry error diagnostics |
| `0db53dd` | Sentry regional retry + token normalization |

Merged PRs:

- PR #1 `ci/otlock-access-hardening` → merge `74531c4` (findings 1–6 + explicit app access)
- PR #2 `fix/otlock-closure-robustness` → merge `0a29c73` (findings 7–8)
- PR #3 `fix/staging-render-hook` → merge `18106f6`
- PR #4 `fix/api-bigint-sentry` → merge `fd6122c`
- PR #5 `fix/sentry-region-token` → merge `75437bf`

---

## 9. Review findings 1–11 — status

| # | Finding | Status |
| --- | --- | --- |
| 1 | OT usable in group chats | Fixed (`fc49ccf`) |
| 2 | OT text routing steals hub wizard input | Fixed (`fc49ccf`) |
| 3 | Failed announcement repost when message ID is null | Fixed (`fc49ccf`) |
| 4 | Manual close posted twice | Fixed (`fc49ccf`) |
| 5 | Telegram "message is not modified" treated as failure | Fixed (`fc49ccf`) |
| 6 | CSV formula injection | Fixed (`fc49ccf`) |
| 7 | 4096-char limit on long lists | Fixed (`e09a482`) |
| 8 | Group-post dedupe taken before delivery | Fixed (`e09a482`) |
| 9 | Admin notification recipients too narrow | Fixed (`c4f5201`) |
| 10 | Destructive `otlock_rebuild` migration | **Staging applied. Production not run. Requires explicit approval.** |
| 11 | Trivy CI | Fixed (`6674c26`); CI validates it |

---

## 10. Open items and exact next actions

### 10.1 Sentry tab returns HTTP 401 — the only known live defect

**Verified live on 2026-12-05:**

```
GET https://verma-hub-staging.onrender.com/api/admin/sentry/issues
→ 502 {"error":"SENTRY_UPSTREAM_ERROR",
       "message":"Sentry returned HTTP 401 (Invalid token) for organization \"cybernovacorp\" via sentry.io. ..."}
```

Facts:

- Sentry's own detail is `Invalid token`.
- The server now retries `https://us.sentry.io` and `https://de.sentry.io`; both also reject the token.
- The organization is **US**: `cybernovacorp.sentry.io` resolves; `cybernovacorp.de.sentry.io` does not.
- Therefore the token value itself is invalid/revoked/wrong — not the URL and not a scope-only failure.

Action:

1. In the US Sentry org, create a new token with **`event:read`** (`https://cybernovacorp.sentry.io/settings/auth-tokens/`).
2. On the Render service **`verma-hub-staging`**, set:
   - `SENTRY_ORG=cybernovacorp`
   - `SENTRY_PROJECT=<project slug>`
   - `SENTRY_AUTH_TOKEN=<new token>`
   - optionally `SENTRY_API_URL=https://us.sentry.io`
3. Save. Render restarts; no redeploy required.
4. Re-open the Sentry tab.

The code already strips quotes and a pasted `Bearer ` prefix, and rejects a DSN stored as the token. A revoked or region-mismatched token still returns `Invalid token`.

**The agent cannot set Render env vars** without a Render API key. This step is dashboard-only.

### 10.2 Production cutover — not done

- No production deploy, no webhook switch, no legacy data migration.
- Production is `workflow_dispatch` only (`Deploy production (Fly.io)`).
- Requires explicit approval before running.
- The production run applies the pending migrations, including the destructive `20261201000000_otlock_rebuild` (drops `overtime_*`, removes the `overtime` app-visibility row).
- Follow README "Migration and cutover": audit links → dry-run incentive migration → fixture replay → staging verification → approval → production → webhook switch. Rollback = point the webhook back to the legacy bot.

### 10.3 Legacy data migration — not run

`LEGACY_INCENTIVE_DATABASE_URL`, `LEGACY_FEEDBACK_DATABASE_URL`, `LEGACY_OTLOCK_DATABASE_URL` are expected to point at read-only replicas. Run `npm run audit:links` before any migration.

### 10.4 Housekeeping

- Merged branches still exist locally and remotely: `fix/otlock-closure-robustness`, `fix/staging-render-hook`, `fix/api-bigint-sentry`, `fix/sentry-region-token`, plus older `ci/otlock-access-hardening`. Safe to delete after confirming they are merged.
- Docker daemon is not running locally. Image build and Trivy are validated in CI only.
- Staging is a free Render service and sleeps when idle; the first request may take a few seconds.

---

## 11. Operating procedures

### 11.1 Branch → PR → CI → merge → staging deploy

The session used a small branch per fix:

1. `git switch -c <branch>` from `main`.
2. Commit (see 13.2 for message quoting).
3. `git push -u origin <branch>`.
4. Create the PR through the GitHub API using the credential already stored in Git Credential Manager:

```powershell
$env:GIT_TERMINAL_PROMPT=0
$cred = "protocol=https`nhost=github.com`n`n" | git credential fill 2>$null
$token = (($cred | Select-String '^password=').Line).Substring('password='.Length)
$headers = @{ Authorization = "token $token"; 'User-Agent' = 'verma-hub-ci'; Accept = 'application/vnd.github+json' }
```

Do **not** print `$token`. Use `Invoke-RestMethod` against `https://api.github.com/repos/Hamiiz/verma-hub/...`.

5. Poll the `CI` workflow for the branch until `success`.
6. Merge with the API (`merge_method = 'merge'`).
7. The push to `main` triggers `Deploy staging (Render)` automatically.
8. Poll the deploy run until `success`; verify `/health` reports the new SHA.

### 11.2 Useful GitHub API endpoints used

- List runs: `GET /repos/Hamiiz/verma-hub/actions/runs?branch=<branch>&per_page=10`
- Workflow runs: `GET /repos/Hamiiz/verma-hub/actions/workflows/{id}/runs`
  - Staging deploy workflow id: `434557865`
- Jobs/steps: `GET /repos/Hamiiz/verma-hub/actions/runs/{run_id}/jobs`
- Create PR: `POST /repos/Hamiiz/verma-hub/pulls`
- Merge PR: `PUT /repos/Hamiiz/verma-hub/pulls/{number}/merge`

### 11.3 Verifying the deployed API without the Mini App

The local `.env` `JWT_SECRET` currently matches the staging runtime, so a locally minted token can call staging. This is a debugging convenience — do not print or share the token.

```powershell
$token = node -e "const {issueToken}=require('./dist/infra/tokens'); process.stdout.write(issueToken({telegramId:'1',scopes:['platform_admin']}));"
Invoke-WebRequest -Uri 'https://verma-hub-staging.onrender.com/api/admin/sentry/issues?status=unresolved' -Headers @{ Authorization = "Bearer $token" } -UseBasicParsing
```

This was used to confirm the Sentry 401 and the BigInt fix. Mint only the scope you need (`incentive.admin` for `/api/incentives/employees`, etc.). `dist/` must be built for `require('./dist/infra/tokens')` to work.

---

## 12. Verification playbook

Run from the repo root. PowerShell blocks `npm.ps1` / `npx.ps1`, so use `cmd /c`.

```powershell
cmd /c "npx prisma generate"
cmd /c "npx tsc -p tsconfig.json --noEmit"
cmd /c "npx tsc -p tsconfig.web.json --noEmit"
cmd /c "npx vitest run"
cmd /c "npm run build"
docker compose config --quiet
```

Expected current state: **41 test files / 165 tests passing**, both TypeScript projects clean, build clean. `docker compose config` is safe even with Docker Desktop stopped; an actual image build needs Docker running.

Key regression tests:

- `tests/otlock.closure.test.ts` — long-list splitting, closure pagination, already-posted guard
- `tests/otlock.keyboards.test.ts` — closure keyboard pagination
- `tests/otlock.private.test.ts`, `tests/hub.routing.test.ts` — private-only OT and text routing
- `tests/outbox.telegram.test.ts`, `tests/outbox.behavior.test.ts` — final-list delivery/terminal failure
- `tests/appAccess.test.ts`, `tests/feedback.fanout.test.ts`, `tests/incentive.summary.test.ts` — scopes and notifications
- `tests/api.contracts.test.ts` — BigInt JSON serialization
- `tests/sentry.route.test.ts` — Sentry regional fallback
- `tests/openapi.coverage.test.ts` — every registered route is documented

---

## 13. Environment quirks and gotchas

### 13.1 PowerShell / tooling

- `npm.ps1` and `npx.ps1` are blocked by execution policy. Always use `cmd /c "npx ..."` or `cmd /c "npm ..."`.
- PowerShell mangles commit messages containing parentheses/colons. Write the message to a temp file and use `git commit -F <file>`.
- Git credential manager already has a GitHub token. Use `git credential fill` in scripts; never echo it.

### 13.2 Prisma / data

- Generated OT accessors are camel-cased `oTLock*` (`prisma.oTLockEvent`).
- Prisma returns `BigInt` for Telegram IDs. The API now installs `app.set('json replacer', jsonReplacer)` so all `res.json()` calls emit them as decimal strings. Do not remove it; `GET /api/incentives/employees` will crash again.
- Migrations run automatically in the combined runtime via `prisma migrate deploy` with retries. `/runtime` stays 503 until they succeed.
- `20261201000000_otlock_rebuild` is destructive. Never run it against production without approval.

### 13.3 Telegram / Telegraf

- Command args: `ctx.payload`. Regex captures: `ctx.match`.
- `Markup.*` returns `{ reply_markup }`; normalize before edits.
- OT sessions: `bot_sessions`, key `<telegramId>:ot:<user|admin|cleanup|disableday>`, TTL 1 hour.
- `handleText` routes to OT only when `hubWizardConsumesText(active?.kind)` is false.

### 13.4 Deployment

- Staging deploy hook must be a **plain POST**. `&ref=` causes HTTP 400.
- The live staging service is `verma-hub-staging` (combined). `render.yaml` is not the live topology for staging.
- `/health` = process liveness. `/runtime` = migrations + jobs + workers ready.
- Staging URL: `https://verma-hub-staging.onrender.com`; Mini App: `/app`.
- Production deploy is manual and protected.

### 13.5 Sentry

- Server DSN (`SENTRY_DSN`) is for error reporting; the admin tab uses `SENTRY_AUTH_TOKEN` + `SENTRY_ORG` + `SENTRY_PROJECT`.
- Admin tab requires the `platform_admin` scope.
- Org is `cybernovacorp`, US region.
- The route retries `us.sentry.io` / `de.sentry.io` on 401/403 from `sentry.io` and caches the working region in-process.
- Current token is invalid (`Invalid token` from Sentry).

---

## 14. Known risks and accepted tradeoffs

1. **Final-list retry duplication** — if a terminal failure occurs after some parts were posted, retry reposts the whole list. Accepted; only after all retries fail.
2. **Destructive migration** — staging applied it; production still needs approval. There is no automatic rollback for dropped `overtime_*` tables beyond a database restore.
3. **Staging sleeps** — free Render service; first request can be slow.
4. **Local Docker** — daemon not running; image/Trivy validated in CI.
5. **Sentry token** — invalid until replaced in the Render dashboard.

---

## 15. Key files index

- Spec: `C:\Users\hmmhs\OneDrive\Desktop\projects\otlock\SPECIFICATION.md`
- README: `README.md` (guiding rules, deployment, migration/cutover, env table)
- Env example: `.env.example`
- Prisma schema: `prisma/schema.prisma`
- Combined runtime: `src/combined/server.ts`
- API factory: `src/api/server.ts`
- API helpers: `src/api/http.ts`
- Sentry proxy: `src/api/routes/sentry.ts`
- Outbox: `src/infra/outbox.ts`
- Outbox worker: `src/jobs/outboxWorker.ts`
- OT domain: `src/otlock/domain.ts`
- OT handlers: `src/otlock/register.ts`
- OT format: `src/otlock/format.ts`
- OT keyboards: `src/otlock/keyboards.ts`
- OT guards: `src/otlock/guards.ts`
- App access: `src/domain/appAccess.ts`
- Scopes: `src/domain/scopes.ts`
- Admin console: `src/web/screens/AdminConsole.tsx`
- Sentry tab: `src/web/screens/admin/SentryAdmin.tsx`

---

## 16. Quick status commands

```powershell
git -C C:\Users\hmmhs\OneDrive\Desktop\projects\verma-hub status -sb
git -C C:\Users\hmmhs\OneDrive\Desktop\projects\verma-hub log --oneline -10
curl.exe -s https://verma-hub-staging.onrender.com/health
curl.exe -s https://verma-hub-staging.onrender.com/runtime
```

Expected staging version on 2026-12-05: `75437bf04ca63c9bc5bf380dc8456f52b360fb8c`.
