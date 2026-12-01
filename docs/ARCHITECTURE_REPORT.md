# MediaForge / GrabItDown — Enterprise Architecture Brief

**Audience:** Enterprise architect planning functional enhancements  
**Repository:** `d:\Dev\MediaForge`  
**Observed git HEAD:** `a1bf1e8` on `main` (`chore(release): secure admin bootstrap and finalize private staging preflight`)  
**Python package:** `grabitdown` **0.1.0** (`src/__init__.py`)  
**Proposed staging label in release notes:** `v0.4.0-staging.1` (that note’s recorded target commit is `f43ae56`, which is no longer HEAD)  
**As-of date:** 15 November 2026  
**Evidence:** Current source, Alembic scripts, deploy compose, and `docs/architecture/`. This brief reconciles those sources. Where a design document disagrees with code, the code is the authority and the drift is called out.

Share this file. The detailed design set lives under `docs/architecture/` and should be read after this brief, not instead of it.

---

## 1. Executive summary

MediaForge is a **multi-tenant media acquisition and processing platform**. A customer submits a remote media URL or an already stored file. The platform downloads video or audio, keeps a tenant-scoped copy, can cut and merge clips, can pull YouTube captions, and records commercial usage against a subscription. Operators administer plans, trials, entitlements, and quota rollout from an admin console.

The runtime is a **modular monolith**: one FastAPI application, one PostgreSQL 16 schema (`gid`), one Redis 7 instance, and a separate media-worker process built from the same API image. There is no payment gateway. Public commercial release and hosted VPS deployment are explicitly not authorized in the current private-staging gate.

Three facts dominate any enhancement plan:

1. **Two execution planes.** Downloads still run inside the API process on a thread pool (`GrabItDown` / yt-dlp). Clip and merge jobs are durable PostgreSQL work items claimed by `api/workers/media_worker.py` with `SELECT … FOR UPDATE SKIP LOCKED`.
2. **Two commercial catalogs.** `config/feature_flags.yaml` still describes Basic / Pro / Platinum in personal mode. The authoritative commercial model is now `gid.commercial_plans`, entitlements, subscriptions, reservations, and an enforcement flag that defaults to `disabled`.
3. **Two desktop stacks and an unfinished customer web app.** Electron 44 is the product desktop client. A legacy Python `pywebview` desktop remains in `desktop/*.py`. Next.js is the admin and staging web tier; its customer home still redirects to `/downloads`, and that page does not exist.

Package version `0.1.0`, app name `GrabItDown`, repository name MediaForge, and staging label `v0.4.0-staging.1` are not aligned. Pick one customer-facing name and one version scheme before the next functional release.

---

## 2. Domain

### 2.1 Business capability

The platform acquires media the tenant is allowed to access, stores it on a tenant-scoped filesystem, processes it offline, and accounts for consumption. It is not a public streaming service, a CDN, or a billing processor.

Customer jobs:

1. Register, verify email, sign in, rotate sessions, and call the API with a scoped key.
2. Resolve a URL to provider metadata and download video or audio, including batch and playlist.
3. Pause, resume, cancel, and watch download progress.
4. Cut a time range from a stored file and merge clips. These return `202` and a durable job id.
5. Extract YouTube captions. AI transcription (Whisper) is modeled and not the live path.
6. Browse artifacts and history inside the tenant boundary.
7. Consume a trial or a plan. Limits can be measured, shadowed, or enforced per tenant.

Operator jobs:

1. Author draft plans, publish immutable versions, retire old versions.
2. Assign subscriptions, overrides, and scheduled transitions.
3. Set the default trial length (0–365 days, stored in `gid.app_settings`).
4. Choose quota rollout: `disabled`, `shadow`, or `enforce` for an allowlist.
5. Audit commercial actions.

### 2.2 Bounded contexts

| Context | Owns | Does not own |
|---------|------|----------------|
| Identity | Register, verify, login, refresh, logout, password reset, sessions, API keys | Plan prices |
| Tenancy | Tenant, role, server-derived `tenant_id` | Client-supplied tenant headers |
| Acquisition | URL policy, yt-dlp download, in-process queue, progress | Durable clip queue |
| Media processing | Clip, merge, FFmpeg, `gid.media_work_items` | Download thread pool |
| Artifacts | Lifecycle, checksum, tenant path, retention | Bytes in PostgreSQL |
| Transcription | YouTube captions, romanization | Whisper runtime |
| Commercial control | Plans, entitlements, subscriptions, reservations, audit | Card charges |
| Usage ledger | Append-only `gid.usage_events`, idempotency keys | The legacy in-memory `UsageTracker` |
| Experience | Electron renderer, Next.js admin, CLI | A finished customer website |

`tenant_id` comes from the verified JWT or API key. Routers must not trust `X-User-ID`, `X-Tenant-ID`, or `X-User-Role`.

### 2.3 Commercial posture (do not treat YAML prices as the offer)

`docs/architecture/COMMERCIAL_PLANS_AND_ENTITLEMENTS.md` is the commercial source of truth:

- Plans live in `gid.commercial_plans` with status `draft`, `active`, or `retired`. Published versions are immutable. New prices are new versions.
- Seeded Creator ($19) and Pro ($49) prices were retired as unapproved. Replacement v2 plans are drafts at `price_cents = 0` with `pricing_status: unapproved_pending_commercial_review`.
- Historical paid-tier tenants were moved to subscription status `legacy_active` with `pending_commercial_review` and `verified_payment: false`. They keep technical access during the advisory phase.
- Free-tier tenants stay `active`.
- Default trial is 14 days, stored as `commercial:default_trial_days`. Changing it affects future registrations only.
- Quota enforcement in `gid.app_settings` (`commercial:enforcement`) defaults to `mode: disabled` and an empty allowlist. `shadow` logs what would have blocked. `enforce` blocks only allowlisted tenants. `legacy_active` tenants stay unrestricted even if allowlisted.
- There is no Stripe, Paddle, or LemonSqueezy integration. Do not add one until a plan version is commercially approved.

`config/feature_flags.yaml` still says `mode: personal` and `personal_mode_tier: platinum`, with Basic / Pro / Platinum monthly prices. That file is the **legacy engine gate**. It is not the subscription catalog. An enhancement that edits only the YAML will not change tenant entitlements, and an enhancement that edits only the database will not change `FeatureGate` checks inside `src/grabitdown.py`.

---

## 3. Logical architecture

```
Electron 44 (loopback API)          Next.js 15 (admin + staging web)
CLI (gid / grabitdown)              Legacy pywebview desktop (python -m desktop)
        |                                    |
        +------------------+-----------------+
                           |
                    Caddy 2 (staging only, loopback ports)
                           |
                    FastAPI  /api/v1
                    JWT or X-API-Key, SSRF guard, Redis rate limit
                           |
          +----------------+------------------+
          |                                   |
   In-process download plane            Durable media plane
   GrabItDown facade                    POST /jobs/clips, /jobs/merges
   ThreadPoolExecutor + memory queue    INSERT gid.media_work_items
   yt-dlp + FFmpeg merge                Redis wake channel media_jobs:new
   ProgressBridge -> WebSocket          python -m api.workers.media_worker
          |                                   |
          +---------------- PostgreSQL schema gid
          |                 Redis 7 (limits, wakeups, cancel)
          +---------------- Tenant filesystem (/mediaforge/downloads/<tenant_id>/...)
```

### 3.1 Download path

1. Authenticated client calls `POST /api/v1/downloads` (or batch / playlist).
2. Admission may reserve commercial capacity when enforcement applies. With the default flag, admission is advisory.
3. `GrabItDown` checks the legacy feature gate, disk space, and the in-memory daily counter, then submits to `DownloadEngine`.
4. A daemon thread feeds a `ThreadPoolExecutor` (`max_concurrent_downloads`, default 3).
5. `ProviderRegistry` selects YouTube or the generic yt-dlp provider. Egress is wrapped by `install_yt_dlp_egress_guard()` so loopback, RFC 1918, link-local, and cloud-metadata addresses are refused.
6. `EngineDatabaseSync` writes job progress and, on a successful file, a usage event keyed `download:{job_id}`.
7. `ProgressBridge` pushes progress only to WebSocket subscribers in the same tenant.

This plane dies with the API process. Queue state is process-local. PostgreSQL holds the lagged job row and the ledger event.

### 3.2 Clip and merge path

1. Client receives `202 Accepted` and polls `GET /api/v1/jobs/{job_id}`.
2. The work item is committed to `gid.media_work_items` before any worker sees it.
3. Redis `media_jobs:new` wakes idle workers. If Redis is down, workers poll every 3 seconds.
4. A worker claims one row with `SELECT … FOR UPDATE SKIP LOCKED`, holds a 30-second lease, and heartbeats on the database clock.
5. FFmpeg runs in its own process group. Cancel publishes `media_jobs:cancel` and the worker sends `SIGTERM`, then `SIGKILL`.
6. Success finalizes the artifact, checksum, and usage event in one transaction (`clip:{artifact_id}` or `merge:{artifact_id}`), and only if the worker still owns the lease and the attempt count.
7. Failure and cancellation record zero successful usage.

Cluster-wide FFmpeg concurrency is the sum of per-process semaphores (`GID_WORKER_CONCURRENCY`, default 2). There is no global Redis semaphore yet.

### 3.3 Extension rules already in the code

- HTTP routers call services. Services must not call routers.
- `ProgressBridge` and `EngineDatabaseSync` receive the app and engine through setters so they do not import `api.dependencies` at import time.
- Cross-tenant access returns 404, not 403, to avoid enumeration.
- Usage writes go through `api/services/usage_service.py`. Customers cannot `POST` arbitrary ledger events.
- New site support still implements `BaseMediaProvider` and registers in `src/core/provider_factory.py`. Facebook, Mega, and Dropbox remain enum and YAML entries only.
- New billable operations need an idempotency key, a reservation story, and a single transaction that publishes the artifact and the ledger row together.

---

## 4. Identity, access, and roles

Authentication is deny-by-default. Protected routes use `get_current_user`. Anonymous calls receive 401 and `WWW-Authenticate: Bearer`.

| Mechanism | Behavior |
|-----------|----------|
| Password | Argon2id, t=3, m=64 MiB, p=4. Length 8–128. Rehash on login when parameters change. |
| Access token | PyJWT, HS256, 15 minutes. Claims are not trusted for role or tier; those are reloaded from `gid.users`. |
| Refresh | Rotating refresh tokens. Electron keeps them in the main process via `safeStorage`. The renderer never sees the refresh token. |
| API keys | `X-API-Key`, stored hashed, scoped, revocable. |
| Roles | `owner`, `admin`, `member`, plus system-owner for commercial administration. |
| Database roles | `gid_user` owns schema and runs Alembic. `gid_app` is DML only and is the API/worker login. |

Auth routes under `/api/v1/auth`: `register`, `verify-email`, `resend-verification`, `login`, `refresh`, `logout`, `me`, `forgot-password`, `reset-password`, `change-password`.

The OpenAPI tag text in `api/main.py` still says authentication is future. That comment is stale. The routes are mounted.

Startup does not seed a default tenant. Seeding is an explicit admin step. The earlier personal-mode system user is not the request path anymore.

---

## 5. Data architecture

### 5.1 Engine

- PostgreSQL 16, schema `gid` on the SQLAlchemy metadata. SQLite tests use `schema_translate_map` so `gid` becomes the default schema.
- Alembic is a real dependency. Version table is `gid.alembic_version`.
- Single head: `c3d4e5f6a7b8` (subscription lifecycle and scheduled transitions).
- API startup does **not** call `create_all`. It validates that the database revision matches the script head and refuses to boot on mismatch. `create_schema_tables()` exists only as a test helper.
- `docs/architecture/LIFECYCLE_AND_ROLES.md` still says the expected head is `dd1604fa6959`. The validator computes the head from the scripts. Trust the scripts.

Migration chain:

`dd1604fa6959` → `0ec360091316` → `16f22eb0a094` → `3f371fba5a49` → `5b89a2d1e4f3` → `3f6397f5179d` → `7e2b1c85a49d` → `8b3c2d1e0f4a` → `9c4d3e2f1a5b` → `a1f2b3c4d5e6` → `b2c3d4e5f6a7` → `c3d4e5f6a7b8`

### 5.2 Tables

| Table | Responsibility |
|-------|----------------|
| `tenants`, `users` | Organization and account |
| `pending_registrations` | Email verification before a tenant exists |
| `auth_sessions`, `consumed_refresh_tokens`, `password_reset_tokens` | Session rotation and recovery |
| `api_keys` | Hashed programmatic credentials and scopes |
| `download_jobs` | Download state, progress, playlist parent |
| `media_work_items` | Durable clip/merge queue, lease, attempts |
| `media_artifacts` | Stored output, checksum, lifecycle |
| `transcripts` | Caption payload |
| `usage_events` | Append-only commercial ledger |
| `usage_tracking` | Legacy daily counters |
| `tenant_quotas` | Advisory quota snapshot |
| `commercial_reservations` | Capacity slots: reserved, active, finalized, released, expired |
| `commercial_plans`, `commercial_plan_entitlements` | Versioned catalog |
| `tenant_subscriptions`, `tenant_entitlement_overrides` | What a tenant may do |
| `scheduled_subscription_transitions` | Future status changes |
| `commercial_audit_logs` | Operator audit |
| `app_settings` | Trial days, enforcement mode, other system keys |

Media bytes are files, not rows. Paths must stay under the tenant root.

### 5.3 Ledger idempotency

| Event | Key | When it is written |
|-------|-----|--------------------|
| Download | `download:{job_id}` | Successful file stat in engine sync |
| Clip | `clip:{artifact_id}` | Same transaction as artifact ready |
| Merge | `merge:{artifact_id}` | Same transaction as artifact ready |
| Subtitles | `subtitle:{id}` | Caption extraction, separated from AI |
| AI transcription | `transcription:{id}` | Helper exists; Whisper is not the live pipeline |

A replay with the same key and the same quantities is a no-op. A replay with different quantities raises `IdempotencyConflictError` (HTTP 409).

Outstanding capacity is reserved slots plus active reservation slots plus legacy jobs that have no reservation. Work items are not added on top of their reservation. That formula is the one to preserve if new job types are metered.

---

## 6. Technology inventory

### 6.1 API and engine (`pyproject.toml`)

| Concern | Choice |
|---------|--------|
| Language | Python >= 3.11. Legacy native window prefers 3.11 or 3.12 because `pythonnet` often fails on 3.14. |
| Packaging | Hatchling. Wheel includes `src` and `api`. |
| HTTP | FastAPI >= 0.115, Uvicorn, websockets |
| Contracts | Pydantic v2, pydantic-settings, PyYAML, python-dotenv |
| Data | SQLAlchemy 2 async, asyncpg, aiosqlite, Alembic >= 1.13 |
| Auth | argon2-cffi, PyJWT with crypto |
| Cache / limits / wakeup | redis >= 5 |
| Acquisition | yt-dlp >= 2025.12 |
| Captions script | indic-transliteration, unidecode |
| CLI | Click, Rich. Scripts `gid` and `grabitdown` |
| Media binaries | FFmpeg and ffprobe on `PATH` or `GID_FFMPEG_LOCATION` |
| Legacy desktop extra | pywebview >= 4 |
| Dev | pytest, pytest-asyncio, httpx, ruff, mypy |

### 6.2 Web (`web/package.json`, private `grabitdown-web` 0.1.0)

Next.js **15.5**, React 18, TypeScript 5, Tailwind 3.4, Zustand, sonner, lucide-react, Vitest, Puppeteer-core for browser checks.

Customer routes that exist: `/` (redirects to `/downloads`), `/history`, `/transcripts`, `/providers`, `/settings`. **`/downloads` has no page.** Admin routes that exist: `/admin/login`, `/admin`, `/admin/plans`, `/admin/tenants`, `/admin/audit`, `/admin/scheduler`, `/admin/scheduled-transitions`.

The customer shell is still titled GrabItDown. The admin console is the part of Next.js that matches the commercial backend.

### 6.3 Electron desktop (`desktop/package.json`, `mediaforge-desktop` 0.1.0)

Electron **44.10**, electron-builder, Vite 5, React 18.3, TypeScript 5.6. Windows NSIS x64, `appId` `com.mediaforge.desktop`. ASAR on, Electron fuses applied after pack.

Renderer views: dashboard, downloads, media library, clip, merge, transcripts, jobs, settings, login. API base used by the desktop design is loopback `http://127.0.0.1:58000/api/v1`. Refresh tokens stay in the main process. Cached media is partitioned by tenant, user, and artifact. Playback uses a custom `mediaforge-media://` protocol rather than handing filesystem paths to the renderer.

Python files still sit beside this app (`desktop/app.py`, `dashboard.py`, tray, hotkeys). They are the older pywebview shell. New product function belongs in `desktop/src` and `desktop/electron`, unless the architect explicitly keeps the legacy shell.

### 6.4 Staging topology (`deploy/docker-compose.staging.yml`)

Six services on an isolated bridge, published only to `127.0.0.1`:

| Service | Role | Memory limit |
|---------|------|----------------|
| Caddy 2.8 | TLS reverse proxy. Ports 8443, 8088, 8089 by default | — |
| web | Next.js production image | 512 MB |
| api | FastAPI, port 8000 inside the network | 1 GB |
| worker | Same API image, `python -m api.workers.media_worker` | 1 GB |
| postgres 16 | Database `grabitdown_staging`, host port 55433 | 1 GB |
| redis 7 | AOF, 256 MB, `noeviction` | 256 MB |

Caddy’s staging leaf certificate in the October gate report was a 12-hour internal certificate. Treat that PKI as ephemeral. Headless Chromium does not trust the Caddy local CA unless the operator installs it in the OS store. The gate classified browser trust as partial for that reason.

Private VPS deployment and public commercial release were **not authorized** at that gate. Later commits (`09b2dc3`, `a1bf1e8`) advanced admin bootstrap and staging preflight. They do not, by themselves, authorize a public launch.

---

## 7. API surface an enhancement should extend

Base path `/api/v1`. Contract: `/openapi.json`.

| Area | Prefix | Notes |
|------|--------|-------|
| Health | `/health` | Liveness and readiness probes |
| Auth | `/auth` | Registration through password change |
| API keys | `/api-keys` | Lifecycle and commercial API quota hooks |
| Downloads | `/downloads` | In-process engine |
| Queue | `/queue` | In-process queue controls |
| Resolve / providers | `/resolve`, `/providers` | Metadata and registry |
| Jobs | `/jobs` | Durable clip, merge, cancel, poll |
| Clips | `/clips` | Extract, validate, merge, download bytes |
| Artifacts | `/artifacts` | Tenant-scoped stored media |
| Transcripts | `/transcripts` | YouTube captions |
| Usage | `/usage` | Ledger reads. Public event injection is forbidden |
| History | `/history` | Download history |
| Features | `/features` | Legacy tier matrix, authenticated |
| Config | `/config` | Settings |
| WebSocket | `/ws/progress` | Tenant-filtered progress broadcast |
| Commercial admin | `/admin` | Plans, publish, entitlements, subscriptions, trial setting, enforcement mode, audit, scheduler |

---

## 8. Security invariants to preserve

| Invariant | Where it lives |
|-----------|----------------|
| No anonymous product routes except explicit probes and docs | `get_current_user` |
| Identity from token plus database row | `api/dependencies.py`, `api/security/` |
| SSRF and redirect protection on yt-dlp | `api/security/url_policy.py` |
| Tenant path confinement | `api/security/media_storage.py` |
| Redis rate limit fails closed when configured for staging | `api/middleware/rate_limiter.py` |
| Worker and API run as non-root in the container images | deploy Dockerfiles |
| Usage and artifact completion share one transaction | `complete_job_and_artifact_atomic` |
| Fenced workers cannot bill after losing a lease | same transaction checks `claimed_by` and `attempt_count` |
| Electron renderer has no Node integration and no refresh token | `desktop/electron/preload.ts` |

Legal constraint: downloading from YouTube and other sites is restricted by those services’ terms and by copyright. The SSRF guard is not a rights check. An enterprise rollout needs an allowed-use policy before generic-site, Facebook, Mega, or Dropbox support is marketed.

---

## 9. Quality and operations

- Tests live under `tests/unit` and `tests/integration`, including PostgreSQL concurrency evidence and commercial admin scenarios. Integration tests marked `integration` need network for YouTube.
- Web tests use Vitest. Desktop has typecheck (`tsc` for renderer and Electron).
- Lint is ruff. mypy is a dev dependency.
- Observability today is structured-enough request logs, health checks, worker heartbeat file `/tmp/worker_heartbeat`, and commercial audit rows. There is no metrics or tracing backend in the compose file.
- Local dev database compose remains `docker/docker-compose.dev.yml` (Postgres and Redis). Staging is `deploy/docker-compose.staging.yml`. They are different topologies. Do not point staging rehearsal at the developer database.

---

## 10. Enhancement agenda

Ordered so new function lands on the plane that can actually run it.

### P0 — Make the product coherent before adding capabilities

1. **Declare the customer client.** Electron already implements download, library, clip, merge, transcripts, and jobs. Next.js customer `/downloads` does not exist. Either build that page against the existing API, or remove the customer nav and keep Next.js as the admin/staging UI only.
2. **Collapse the commercial catalogs.** Choose `gid.commercial_plans` as the only offer. Teach `FeatureGate` to read entitlements, or stop consulting `feature_flags.yaml` on the request path. Leave the YAML in place only as a migration shim with a deletion date.
3. **Align names and versions.** Customer string, Python `__version__`, Electron `version`, and the staging tag should be one scheme. GrabItDown can remain the package import name.
4. **Correct stale architecture notes** that still cite Alembic head `dd1604fa6959`, personal-mode auth, or a missing WebSocket broadcast. `ProgressBridge._broadcast` now filters by tenant. The October personal-mode brief does not describe this tree.

### P1 — Functional work the domain already has seams for

5. **Put downloads on the durable plane if the product must survive API restarts.** Today a restart drops the in-memory queue. The worker pattern (lease, fencing, idempotent usage) is the template. Moving downloads there is a project, not a flag.
6. **Quota rollout.** Run `shadow` on a pilot tenant, read `commercial_quota_would_block` audit rows, then `enforce` for that tenant only. Do not flip the global mode to `enforce` with an empty allowlist and expect a behavior change: empty allowlist enforces nobody.
7. **Whisper.** `record_transcription_usage` and tier model sizes exist. There is still no speech engine on the worker. Add it as a new `media_work_items` job type with duration caps, its own idempotency key, and a process limit. Do not run a large model on the download thread pool.
8. **Providers.** YouTube and generic yt-dlp are implemented. New providers implement `BaseMediaProvider` and must pass the egress guard and the entitlement allow-list.

### P2 — Only after commercial sign-off

9. Publish a plan version with an approved `price_cents`, then integrate a payment provider. Until then, trials, admin assignment, and `legacy_active` grandfathering are the access mechanisms.
10. Hosted deployment. The staging compose binds to loopback and uses an internal CA. A VPS needs real DNS, a trusted certificate, secret injection, backup of Postgres and the media volume, and a decision on shared filesystem versus object storage. The worker and API must see the same tenant directories.
11. Horizontal API scale. A second API replica is a second download engine. Scale the worker first. Scale the API download plane only after downloads are durable, or pin downloads to one replica.

---

## 11. Decisions required from the architect

| Decision | What the code already does | Consequence |
|----------|----------------------------|-------------|
| Customer UI | Electron is complete. Next customer shell is not. Admin Next pages exist. | Building both customer UIs doubles every new workflow. |
| Download durability | In-process threads plus a database mirror | Restart loses queued downloads. Clips do not have this flaw. |
| Entitlement source | YAML gate and PostgreSQL plans both exist | Features will ship “on” in one system and “off” in the other. |
| Enforcement | Default `disabled`, allowlist empty, legacy tenants exempt | Metering can be correct while customers are never blocked. |
| Payments | Explicitly absent | Price fields are governance data, not charges. |
| Desktop lineage | Electron and pywebview share `desktop/` | Install docs that only mention pywebview describe the legacy shell. |
| Release scope | Private staging gate passed with warnings. Public release not authorized. | Functional work can continue locally. A public launch is a separate gate. |
| Allowed media sources | yt-dlp generic provider can see many sites | Product policy has to narrow that before marketing. |

---

## 12. Where to read next

| Topic | Document |
|-------|----------|
| Module boundaries and service contracts | `docs/architecture/MODULAR_MONOLITH.md` |
| Auth, Argon2id, JWT, tenant isolation | `docs/architecture/API_SECURITY.md` |
| Plans, trials, legacy reconciliation | `docs/architecture/COMMERCIAL_PLANS_AND_ENTITLEMENTS.md` |
| Quota modes and the single-slot formula | `docs/architecture/COMMERCIAL_QUOTA_ENFORCEMENT.md` |
| Worker leases and cancellation | `docs/architecture/BACKGROUND_WORKERS.md` |
| Schema and Alembic | `docs/architecture/DATABASE_MIGRATIONS.md` |
| Electron security model | `docs/architecture/ELECTRON_DESKTOP.md` |
| Staging qualification and what is not authorized | `docs/architecture/FINAL_PRIVATE_STAGING_RELEASE_GATE.md` |
| URL and storage safety | `docs/architecture/MEDIA_INPUT_SECURITY.md`, `MEDIA_BACKUP_RETENTION.md` |

Treat those documents as design records of the milestones that produced them. Re-check any revision id, version tag, or “not implemented” sentence against the tree before using it as a build instruction.

---

## 13. Bottom line

Extend the FastAPI services, the `gid` schema, and the Electron client. Meter new work through reservations and `usage_events`. Run heavy media on the worker, not on the request thread.

Do not add customer features on the Next.js `/downloads` link, the YAML Platinum tier, the pywebview shell, or a payment integration until the decisions in section 11 are made. The platform can already download, clip, merge, caption, authenticate, isolate tenants, and account for usage. The enhancement risk is splitting that behavior across two catalogs, two job runners, and two desktops, not a lack of domain model.
