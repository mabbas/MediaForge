# MediaForge — Gate 1 Local Development Infrastructure Report

**Gate:** Gate 1 (local investigation, implementation, technical verification)  
**Date:** 29 November 2026  
**Repository:** `D:\Dev\MediaForge` (`https://github.com/mabbas/MediaForge`)  
**Branch:** `main` @ `a1bf1e8` (working tree dirty; **no commit, no push**)  
**Companion stack:** `D:\Dev\XpertPOS` (untouched)

---

## 1. Executive summary

MediaForge now has an independent Docker Compose project (`mediaforge`) with project-scoped container names, preserved named volumes, loopback port allocation that does not collide with XpertPOS, reconciled `deploy/.env` secrets, separated `gid_user` / `gid_app` roles, Alembic head `c3d4e5f6a7b8`, seeded default tenant/user, healthy API + worker containers, and PowerShell lifecycle scripts for initialize / start / stop / restart / status / verify.

**Verified:** `Verify-Dev.ps1 -IncludeApi` → **36 PASS / 0 FAIL**.  
**API readiness:** `database=ok`, `ffmpeg=ok`, `yt_dlp=2026.11.23`.  
**XpertPOS:** same container IDs and uptime posture as the pre-change baseline.  
**Git:** changes remain local only. Existing `docs/ARCHITECTURE_REPORT.md` modification was preserved.

---

## 2. Initial environment findings

| Item | Finding |
|------|---------|
| Git | `main`, clean except pre-existing `docs/ARCHITECTURE_REPORT.md` |
| Docker | Desktop 4.95 / Engine 29.8.2 / Compose v5.6.0 |
| MediaForge before | Project `mediaforge` running 4 infra containers with **global** names `postgres`, `redis`, `mailpit`, `pgadmin` |
| Volumes | `mediaforge_pgdata` (+ redis/mailpit/pgadmin); labeled historically as project `mediaforge-dev` |
| Network | `mediaforge_net` (isolated from `xpertpos_default`) |
| DB state | Schema `gid` existed; **0 tables**; role `gid_user` only; **no** `gid_app`; **no** `alembic_version` |
| `deploy/.env` | Present but **legacy keys** (`APP_DB_*`, `MAILPIT_UI_PORT`); missing `GID_APP_PASSWORD`, `GID_JWT_SECRET_KEY`, Docker/runtime URLs, `API_PORT` |
| Compose config | Failed: required `GID_DB_PASSWORD` / blank `GID_APP_PASSWORD` |
| XpertPOS | Project `xpertpos`, containers `xpertpos-*`, ports 5432/8080/8443/8081/8082/16379/1025/8025/5672/15672/8333 |
| Host Python | 3.14.7 (no host `alembic` module); Node v24.18.0 / npm 11.16.0 |
| Preferred ports | 55432, 26379, 51025, 58025, 58080 free of foreign listeners; 58000 free until API start |

---

## 3. Verified root causes

1. **Global `container_name`** on postgres/redis/mailpit/pgadmin → Docker Desktop name collisions and unclear ownership vs other stacks.
2. **`Initialize-Dev.ps1` outdated** vs `.env.example` / compose → did not generate `GID_APP_PASSWORD`, JWT, dual DB URLs; pointed app URL at migrator role.
3. **Postgres service missing `GID_APP_PASSWORD`** → init script `02-provision-roles.sh` could not provision `gid_app` on fresh volumes.
4. **`Set-UserPassword.ps1` used `--password`** → rejected by `manage_user.py` (stdin/file only).
5. **Dockerfile `pip install .` before copying `api/`/`src/`** → hatchling package install invalid for current packaging.
6. **CORS defaults omitted Vite `:5173` and Next `:3002`**; comma-separated `GID_API_CORS_ORIGINS` broke pydantic-settings without `NoDecode`.
7. **No unified Start/Stop/Status** lifecycle for Docker + native Electron/Next.js.
8. **Empty DB never migrated** → API could not pass revision validation until Alembic head applied via containerized migrator.

---

## 4. Remediation decisions and rationale

| Decision | Rationale |
|----------|-----------|
| Remove fixed `container_name` | Project-scoped `mediaforge-<service>-1` names; keep service DNS (`postgres`, `redis`) |
| Mark network/volumes `external: true` | Reuse existing `mediaforge_*` data; avoid empty replacement volumes |
| Reconcile `.env` without `-Force` | Preserve operator secrets; generate only missing keys |
| Sync both role passwords via `Provision-Roles.ps1` | Existing volume cannot re-run init scripts |
| Migrate via `compose run api python -m alembic` | Host Python 3.14 lacks project deps; API image is Python 3.11 |
| Lifecycle scripts + `DevCommon.ps1` | Single source for ports, compose project name, PID ownership |
| No XpertPOS changes | Hard Gate 1 constraint |

---

## 5. Files created

| Path | Purpose |
|------|---------|
| `deploy/scripts/DevCommon.ps1` | Shared helpers (env load, ports, compose invoke, PID ownership) |
| `deploy/scripts/Start-Dev.ps1` | Daily start (infra + api/worker + optional Desktop/Web) |
| `deploy/scripts/Stop-Dev.ps1` | Stop MediaForge only; never `-v` |
| `deploy/scripts/Restart-Dev.ps1` | Targeted restart |
| `deploy/scripts/Status-Dev.ps1` | Consolidated status |
| `web/.env.example` | Next.js local API URL template |
| `docs/engineering/MEDIAFORGE_GATE1_LOCAL_DEVELOPMENT_INFRASTRUCTURE_REPORT.md` | This report |

---

## 6. Files modified

| Path | Change |
|------|--------|
| `deploy/docker-compose.yml` | Drop global names; pass `GID_APP_*`; require JWT/DB URLs; external net/volumes; CORS env |
| `deploy/.env.example` | Full variable set including frontend ports/URLs |
| `deploy/scripts/Initialize-Dev.ps1` | Idempotent reconcile, ports, roles, empty-DB migrate, seed hooks |
| `deploy/scripts/Provision-Roles.ps1` | Sync `gid_user` + `gid_app`; project-scoped compose |
| `deploy/scripts/Seed-Database.ps1` | Load `deploy/.env` |
| `deploy/scripts/Set-UserPassword.ps1` | `--password-stdin` only |
| `deploy/scripts/Verify-Dev.ps1` | Project naming, roles, revision, API checks |
| `deploy/api/Dockerfile` | Copy `api`/`src`/`config` before `pip install .` |
| `deploy/README.md` | Operator quick-start matching scripts |
| `api/config.py` | CORS origins for 3002/5173; `NoDecode` + comma parser |
| `.gitignore` | `.dev-pids/`, Gate1 baseline artifacts, frontend `.env.local` |
| `docs/ARCHITECTURE_REPORT.md` | **Pre-existing local edit — preserved, not overwritten by this Gate** |

Local secret file updated (gitignored): `deploy/.env`.

---

## 7. Docker resource architecture — before / after

### Before
- Containers: `postgres`, `redis`, `mailpit`, `pgadmin` (project label `mediaforge`)
- No `api` / `worker`
- Volumes: pg/redis/mailpit/pgadmin (project label historically `mediaforge-dev`)
- Network: `mediaforge_net`

### After (verified)
| Name | Status | Ports |
|------|--------|-------|
| `mediaforge-postgres-1` | healthy | `127.0.0.1:55432→5432` |
| `mediaforge-redis-1` | healthy | `127.0.0.1:26379→6379` |
| `mediaforge-mailpit-1` | healthy | `127.0.0.1:51025→1025`, `58025→8025` |
| `mediaforge-pgadmin-1` | healthy | `127.0.0.1:58080→80` |
| `mediaforge-api-1` | healthy | `127.0.0.1:58000→8000` |
| `mediaforge-worker-1` | healthy | (internal) |
| Volumes | all six `mediaforge_*` present | preserved |
| Network | `mediaforge_net` | external |

---

## 8. Port allocation — before / after

Preferred map unchanged and verified free of foreign Docker conflicts:

| Service | Port | Variable |
|---------|-----:|----------|
| API | 58000 | `API_PORT` |
| Postgres | 55432 | `POSTGRES_PORT` |
| Redis | 26379 | `REDIS_PORT` |
| Mailpit SMTP | 51025 | `MAILPIT_SMTP_PORT` |
| Mailpit UI | 58025 | `MAILPIT_WEB_PORT` |
| pgAdmin | 58080 | `PGADMIN_PORT` |
| Vite | 5173 | `VITE_PORT` (`strictPort: true`) |
| Next.js | 3002 | `WEB_PORT` |

XpertPOS continues on 5432/8080/8443/16379/etc. No MediaForge change to those ports.

---

## 9. Environment configuration improvements

- Legacy `APP_DB_PASSWORD` → `GID_DB_PASSWORD`; `MAILPIT_UI_PORT` → `MAILPIT_WEB_PORT`
- Generated missing `GID_APP_PASSWORD` and `GID_JWT_SECRET_KEY` only
- Rebuilt URL trio: host app, Docker app, host migrator (URL-encoded credentials)
- Compose validated with `docker compose config --quiet` (no secret dump)
- Frontend URL keys: `NEXT_PUBLIC_API_URL`, `API_INTERNAL_URL`, `MEDIAFORGE_API_URL`, `ELECTRON_DEV_URL`

---

## 10. Database initialization and migration findings

| Check | Result |
|-------|--------|
| Database identity | `grabitdown` |
| Roles | `gid_user` (DDL) + `gid_app` (DML) |
| Alembic head | `c3d4e5f6a7b8` |
| Table count in `gid` | 23 |
| Seed | Idempotent `system@grabitdown.local` / tenant `default` |
| Volume wipe | **Not performed** |

Migrations are executed with the API image as a one-shot `compose run` using the migrator role over Docker DNS (`postgres:5432`).

---

## 11. Security verification

| Control | Status |
|---------|--------|
| Secrets not printed by scripts | PASS (lengths only) |
| `deploy/.env` gitignored | PASS |
| Password CLI args removed from Set-UserPassword | PASS (`--password-stdin`) |
| Runtime not superuser / not schema owner | PASS (`gid_app`) |
| Loopback publish only | PASS |
| No destructive `down -v` / prune | PASS |
| Electron security model not weakened | PASS (config/docs only; no IPC changes) |
| Wildcard CORS not introduced | PASS (explicit origin list) |

---

## 12. Technical verification — commands and results

| Command / check | Result |
|-----------------|--------|
| `Verify-Dev.ps1 -IncludeApi` | **36 PASS / 0 FAIL** |
| `GET /api/v1/health` | OK |
| `GET /api/v1/health/ready` | `healthy`; db/ffmpeg/yt-dlp OK |
| Worker health | `running healthy` |
| `docker compose config --quiet` | exit 0 |
| Desktop `npm run typecheck` | exit 0 |
| Web `tsc --noEmit` | exit 0 |
| Web `npm test` | **21 passed** |
| Authenticated GUI automation | **NOT RUN** (forbidden) |

---

## 13. XpertPOS non-interference evidence

Pre-change container IDs (captured to `deploy/backups/xpertpos_pre_gate1_state.txt`) match post-change `docker ps -a --filter name=xpertpos` IDs, including:

- `bf8b12ada2ef` `xpertpos-api-1` (still Exited)
- `1853f6e9b97a` `xpertpos-postgres-1` (still Up ~4 days)
- Remaining `xpertpos-*` services unchanged in identity

No XpertPOS compose files, networks, or volumes were modified. MediaForge stop/start used `--project-name mediaforge` only.

---

## 14. Existing MediaForge data preservation evidence

- Named volumes retained (`mediaforge_pgdata` et al.); Compose references them as `external: true`
- No `docker compose down -v`, no volume prune
- Empty schema was migrated forward (no user business rows existed to destroy)
- Pre-existing `docs/ARCHITECTURE_REPORT.md` local modification remains in the working tree

---

## 15. Remaining blockers / limitations

1. **Host Python 3.14** cannot run Alembic/seed without installing the project; scripts use the **API container** for migrations. Prefer Python 3.11/3.12 for host tooling.
2. **First login password** is not set automatically (by design). Operator must run `Set-UserPassword.ps1` or `bootstrap-admin`.
3. **Electron/Next daily GUI login** not automated (Gate restriction). Manual checklist below.
4. **Volume project label** historically `mediaforge-dev`; external volumes avoid recreation but fresh machines must run `Initialize-Dev.ps1` (creates volumes if missing).
5. Customer Next.js `/downloads` page remains missing (product gap; out of Gate 1 infra scope).

---

## 16. Operator manual verification checklist

- [ ] Open http://127.0.0.1:58000/docs
- [ ] Open http://127.0.0.1:58025 (Mailpit)
- [ ] Open http://127.0.0.1:58080 (pgAdmin) → connect host `postgres`, db `grabitdown`
- [ ] `.\deploy\scripts\Set-UserPassword.ps1 -Email system@grabitdown.local`
- [ ] `.\deploy\scripts\Start-Dev.ps1 -Desktop` → Electron loads, API status green
- [ ] Optional: `.\deploy\scripts\Start-Dev.ps1 -Web` → http://127.0.0.1:3002
- [ ] Confirm XpertPOS UI/API still reachable on its own ports
- [ ] `.\deploy\scripts\Stop-Dev.ps1` → MediaForge stops; XpertPOS remains

---

## 17. Exact first-time installation commands

```powershell
cd D:\Dev\MediaForge
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\deploy\scripts\Initialize-Dev.ps1 -InstallFrontends
.\deploy\scripts\Seed-Database.ps1
.\deploy\scripts\Set-UserPassword.ps1 -Email system@grabitdown.local
.\deploy\scripts\Start-Dev.ps1 -Desktop
.\deploy\scripts\Verify-Dev.ps1 -IncludeApi
```

---

## 18. Exact daily startup and shutdown commands

```powershell
cd D:\Dev\MediaForge
.\deploy\scripts\Start-Dev.ps1 -Desktop
# or full:
.\deploy\scripts\Start-Dev.ps1 -Desktop -Web

.\deploy\scripts\Status-Dev.ps1
.\deploy\scripts\Stop-Dev.ps1
```

---

## 19. Final Git working-tree status (no commit)

```
 M .gitignore
 M api/config.py
 M deploy/.env.example
 M deploy/README.md
 M deploy/api/Dockerfile
 M deploy/docker-compose.yml
 M deploy/scripts/Initialize-Dev.ps1
 M deploy/scripts/Provision-Roles.ps1
 M deploy/scripts/Seed-Database.ps1
 M deploy/scripts/Set-UserPassword.ps1
 M deploy/scripts/Verify-Dev.ps1
 M docs/ARCHITECTURE_REPORT.md          # pre-existing; preserved
?? deploy/scripts/DevCommon.ps1
?? deploy/scripts/Restart-Dev.ps1
?? deploy/scripts/Start-Dev.ps1
?? deploy/scripts/Status-Dev.ps1
?? deploy/scripts/Stop-Dev.ps1
?? web/.env.example
?? docs/engineering/MEDIAFORGE_GATE1_LOCAL_DEVELOPMENT_INFRASTRUCTURE_REPORT.md
```

`deploy/.env` remains untracked (gitignored). **No commit. No push. No PR.**

---

## 20. Gate 1 acceptance matrix

| # | Criterion | Status |
|---|-----------|--------|
| 1 | Independent Compose project `mediaforge` | **PASS** |
| 2 | No conflict with XpertPOS container names | **PASS** |
| 3 | Isolated network + volumes | **PASS** |
| 4 | Configurable ports | **PASS** |
| 5 | Existing MediaForge volumes preserved | **PASS** |
| 6 | XpertPOS unaffected | **PASS** |
| 7 | Init complete, secure, idempotent | **PASS** |
| 8 | Existing valid secrets preserved | **PASS** |
| 9 | Runtime/migration role separation | **PASS** |
| 10 | Schema init reliable (Alembic head) | **PASS** |
| 11 | Secure user password provisioning | **PASS** (script; manual password set by operator) |
| 12 | FastAPI builds and starts | **PASS** |
| 13 | Liveness + readiness | **PASS** |
| 14 | Worker healthy | **PASS** |
| 15 | Electron typecheck / startup configured | **PASS** (typecheck); GUI login **NOT RUN** |
| 16 | Next.js independent port 3002 + tests | **PASS** (tsc + 21 tests); GUI **NOT RUN** |
| 17 | Frontend URLs + CORS consistent | **PASS** |
| 18 | Unified start/stop/status utilities | **PASS** |
| 19 | Documentation matches implementation | **PASS** (`deploy/README.md`) |
| 20 | No unauthorized Git operations | **PASS** |
| 21 | No unrelated business logic rewrite | **PASS** |
| 22 | No automated authenticated GUI testing | **PASS** |

---

*End of Gate 1 report.*
