# Verma Hub — AS-IS Snapshot

**Captured:** 2026-12-05 (UTC)
**Repo:** `C:\Users\hmmhs\OneDrive\Desktop\projects\verma-hub`
**Branch:** `main` @ `75437bf04ca63c9bc5bf380dc8456f52b360fb8c`
**Working tree:** clean, synced with `origin/main`
**Staging:** https://verma-hub-staging.onrender.com — version `75437bf…`, healthy
**Production:** not deployed from this session

---

## 1. Git state

| Item | Value |
| --- | --- |
| HEAD | `75437bf04ca63c9bc5bf380dc8456f52b360fb8c` ("Merge pull request #5") |
| Branch | `main`, up to date with `origin/main` |
| Uncommitted changes | none |
| Remote | `https://github.com/Hamiiz/verma-hub.git` |
| Local extras | `HANDOFF.md`, `AS-IS.md` (these two files; not committed) |

Recent history:

```
75437bf Merge pull request #5 from Hamiiz/fix/sentry-region-token
0db53dd fix(sentry): retry regional hosts and normalize auth tokens
fd6122c Merge pull request #4 from Hamiiz/fix/api-bigint-sentry
d472c63 fix(api): serialize BigInt responses and clarify Sentry errors
18106f6 Merge pull request #3 from Hamiiz/fix/staging-render-hook
90e7f23 fix(ci): restore Render staging deploy hook call
0a29c73 Merge pull request #2 from Hamiiz/fix/otlock-closure-robustness
e09a482 fix(otlock): paginate closure review and confirm final-list delivery
20deb64 feat(sentry): add Sentry issue management and configuration to admin console
```

Open/merged branches still present:

| Branch | State |
| --- | --- |
| `main` | active |
| `ci/otlock-access-hardening` | merged via PR #1 |
| `fix/otlock-closure-robustness` | merged via PR #2 |
| `fix/staging-render-hook` | merged via PR #3 |
| `fix/api-bigint-sentry` | merged via PR #4 |
| `fix/sentry-region-token` | merged via PR #5 |
| `codexfixes`, `miniapp/ui-foundation` | older local branches; not part of this work |

---

## 2. Pull requests

| PR | Title | Merge commit | State |
| --- | --- | --- | --- |
| #1 | OT access hardening + explicit app scopes | `74531c4` | merged |
| #2 | OT closure pagination + delivery-confirmed final list | `0a29c73` | merged |
| #3 | Restore Render staging deploy hook | `18106f6` | merged |
| #4 | BigInt JSON fix + Sentry diagnostics | `fd6122c` | merged |
| #5 | Sentry regional retry + token normalization | `75437bf` | merged |

---

## 3. Deployment state

### Staging

| Check | Result |
| --- | --- |
| URL | `https://verma-hub-staging.onrender.com` |
| `/health` | `200 {"status":"ok","version":"75437bf…"}` |
| `/runtime` | `200 {"status":"ok","botReady":true,"jobsReady":true,"migrationsReady":true}` |
| Platform | Render, single combined Web Service `verma-hub-staging`, `npm run start:render` |
| Deploy workflow | `Deploy staging (Render)` — success |
| Deploy run | https://github.com/Hamiiz/verma-hub/actions/runs/47492427831 |
| CI on `main` | success — https://github.com/Hamiiz/verma-hub/actions/runs/47492427870 |

The combined runtime runs `prisma migrate deploy` in-process. `migrationsReady: true` means all migrations applied, including `20261201000000_otlock_rebuild` and `20261203000000_otlock_final_list_state`.

### Production

| Check | Result |
| --- | --- |
| Platform | Fly.io |
| Workflow | `Deploy production (Fly.io)`, manual `workflow_dispatch` only |
| Last run | none in this session |
| Webhook | still points at the current live setup; **not switched** |
| Legacy migration | **not run** |

Production requires explicit approval before any deploy, webhook switch, or legacy migration.

---

## 4. Verification status (local)

| Check | Result |
| --- | --- |
| `npx prisma generate` | clean |
| `npx tsc -p tsconfig.json --noEmit` | clean |
| `npx tsc -p tsconfig.web.json --noEmit` | clean |
| `npx vitest run` | **41 files / 165 tests passed** |
| `npm run build` | clean |
| `docker compose config --quiet` | clean |
| Docker image build / Trivy | not run locally (daemon stopped); validated in CI |

---

## 5. Live functional checks performed

| Check | Result |
| --- | --- |
| `GET /api/incentives/employees` (staging) | `200`, 108 employees — BigInt crash fixed |
| Linked employee `telegramId` | serialized as string (`"417777909"`) |
| `GET /api/admin/sentry/issues` (staging) | `502 SENTRY_UPSTREAM_ERROR` |
| Sentry upstream detail | `{"detail":"Invalid token"}` for org `cybernovacorp` |
| Sentry region fallback | tried `sentry.io`, `us.sentry.io`, `de.sentry.io` — all rejected the token |
| Org region | US (`cybernovacorp.sentry.io` resolves; `.de.sentry.io` does not) |

---

## 6. Runtime configuration state

Set in the Render dashboard (values not visible to the agent):

| Variable | State |
| --- | --- |
| `SENTRY_ORG` | `cybernovacorp` (confirmed by the API error) |
| `SENTRY_PROJECT` | set (value unknown) |
| `SENTRY_AUTH_TOKEN` | **set but invalid** — Sentry says `Invalid token` |
| `SENTRY_API_URL` | unset/`https://sentry.io`; fallback now tries US/EU automatically |
| `SENTRY_DSN` | set/unknown (server error reporting) |
| `VITE_SENTRY_DSN` | empty at build time (miniapp browser SDK not active in this build) |

Local `.env` exists with live secrets and must never be committed. `.env.example` is the only committed env file.

---

## 7. Open defects and blockers

| # | Item | Severity | Owner / next action |
| --- | --- | --- | --- |
| 1 | Sentry admin tab returns 401 (`Invalid token`) | Medium | Replace `SENTRY_AUTH_TOKEN` on Render `verma-hub-staging` with a new US-org token that has `event:read` |
| 2 | Production not deployed | High (business) | Requires explicit user approval; run manual Fly workflow + cutover |
| 3 | Legacy data migration not run | High (business) | Requires approval; audit links, dry-run, apply |
| 4 | Docker daemon not running locally | Low | Start Docker Desktop if a local image build/Trivy is needed |
| 5 | Staging free instance sleeps when idle | Low | Expected; first request may be slow |

No known crashes remain in the API/bot/jobs paths exercised by CI and staging smoke tests.

---

## 8. Things that are intentionally true (do not "fix")

- `finalListPostedAt` is the permanent dedupe for the OT final list; the `otlock:group-posted:<id>` guard is a short in-flight lock only.
- A terminal delivery failure after partial posting can duplicate some final-list parts on retry. Accepted tradeoff.
- `platform_admin` does not grant app data access; env super admins get every scope; DB admins are explicit.
- Staging deploy hook is a plain `POST "$RENDER_DEPLOY_HOOK"` — no `&ref=` suffix.
- The API installs a global BigInt JSON replacer; removing it re-breaks `/api/incentives/employees`.
- OT commands are private-chat only; hub wizards take precedence over OT text routing.
- `otlock_rebuild` is destructive by design for the dev/staging cutover.

---

## 9. Next-action checklist

- [ ] **Sentry:** create a US-org token with `event:read`; set `SENTRY_AUTH_TOKEN` (and confirm `SENTRY_PROJECT`) on Render `verma-hub-staging`; re-open the Sentry tab.
- [ ] **Confirm staging** still reports `75437bf…` on `/health` and `"migrationsReady":true` on `/runtime`.
- [ ] **Production approval:** ask the user explicitly before running `Deploy production (Fly.io)`.
- [ ] **Legacy migration:** only after approval; follow README "Migration and cutover".
- [ ] **Optional cleanup:** delete merged fix branches.
- [ ] **Optional:** run a local Docker image build + scan once Docker Desktop is running.

---

## 10. One-command status check

```powershell
git -C C:\Users\hmmhs\OneDrive\Desktop\projects\verma-hub status -sb
curl.exe -s https://verma-hub-staging.onrender.com/health
curl.exe -s https://verma-hub-staging.onrender.com/runtime
```

Expected on 2026-12-05:

```
## main...origin/main
{"status":"ok","service":"verma-hub","version":"75437bf…"}
{"botReady":true,"jobsReady":true,"migrationsReady":true,"status":"ok","version":"75437bf…"}
```
