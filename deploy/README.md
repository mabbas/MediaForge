# MediaForge — Local Development Infrastructure

Self-contained Docker Compose development stack for MediaForge, designed to run **alongside XpertPOS** on the same Docker Desktop without shared networks, volumes, container names, or ports.

Compose project name: **`mediaforge`** (explicit in `docker-compose.yml` and `COMPOSE_PROJECT_NAME`).

---

## 1. Prerequisites

- Docker Desktop for Windows (WSL2 backend)
- PowerShell 5.1+ or PowerShell 7+
- Node.js 18+ and npm (Electron + Next.js)
- Python 3.11+ recommended for host-side Alembic/seed utilities (API container uses 3.11)
- FFmpeg/ffprobe on the host are optional when using the containerized API (image includes FFmpeg)

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
```

---

## 2. Port allocation (configurable via `deploy/.env`)

| Service | Variable | Default host port |
|---|---|---:|
| FastAPI | `API_PORT` | 58000 |
| PostgreSQL 16 | `POSTGRES_PORT` | 55432 |
| Redis 7 | `REDIS_PORT` | 26379 |
| Mailpit SMTP | `MAILPIT_SMTP_PORT` | 51025 |
| Mailpit Web | `MAILPIT_WEB_PORT` | 58025 |
| pgAdmin | `PGADMIN_PORT` | 58080 |
| Electron Vite | `VITE_PORT` | 5173 |
| Next.js | `WEB_PORT` | 3002 |

Bindings are loopback-only (`127.0.0.1`). These defaults avoid typical XpertPOS ports (3000/3001/8083/5432/16379/…).

---

## 3. First-time initialization

From the repository root:

```powershell
cd D:\Dev\MediaForge
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\deploy\scripts\Initialize-Dev.ps1
```

What it does:

1. Reconciles `deploy/.env` (preserves existing secrets; generates only missing ones)
2. Maps legacy keys (`APP_DB_PASSWORD` → `GID_DB_PASSWORD`, `MAILPIT_UI_PORT` → `MAILPIT_WEB_PORT`)
3. Validates Compose with `docker compose config --quiet`
4. Starts infrastructure (postgres/redis/mailpit/pgadmin) **without deleting volumes**
5. Reconciles `gid_user` / `gid_app` roles
6. Applies Alembic migrations automatically when the `gid` schema is empty
7. Seeds default tenant/user when appropriate

Useful switches:

```powershell
.\deploy\scripts\Initialize-Dev.ps1 -InstallFrontends
.\deploy\scripts\Initialize-Dev.ps1 -ApplyMigrations
.\deploy\scripts\Initialize-Dev.ps1 -SkipDocker   # config only
```

**Never use `-Force` unless you intentionally rotate every secret** (can lock you out of an existing database volume).

---

## 4. Daily startup / shutdown

```powershell
# Backend + worker in Docker
.\deploy\scripts\Start-Dev.ps1

# Backend + Electron desktop
.\deploy\scripts\Start-Dev.ps1 -Desktop

# Backend + Electron + Next.js (port 3002)
.\deploy\scripts\Start-Dev.ps1 -Desktop -Web

# Status
.\deploy\scripts\Status-Dev.ps1

# Stop MediaForge only (volumes preserved; XpertPOS untouched)
.\deploy\scripts\Stop-Dev.ps1
```

Equivalent Compose (from `deploy/`):

```powershell
docker compose --project-name mediaforge --profile api --profile workers up -d --build
docker compose --project-name mediaforge --profile api --profile workers down
```

---

## 5. Isolation model

| Resource | MediaForge | Must not overlap |
|---|---|---|
| Compose project | `mediaforge` | `xpertpos` |
| Network | `mediaforge_net` | `xpertpos_default` |
| Volumes | `mediaforge_pgdata`, `mediaforge_redis_data`, `mediaforge_mailpit_data`, `mediaforge_pgadmin_data`, `mediaforge_api_data`, `mediaforge_api_downloads` | `xpertpos_*` |
| Container names | `mediaforge-<service>-1` (project-scoped) | Fixed global names like `postgres` / `redis` |

Internal DNS still uses Compose **service** names (`postgres`, `redis`, `mailpit`).

**Forbidden:** `docker compose down -v`, `docker volume prune`, `docker system prune` against shared Docker Desktop.

---

## 6. Database roles

| Role | Purpose |
|---|---|
| `postgres` | Superuser / init only |
| `gid_user` | Alembic DDL / schema owner |
| `gid_app` | FastAPI + worker DML only |

```powershell
.\deploy\scripts\Provision-Roles.ps1
python -m alembic upgrade head   # uses GID_MIGRATION_DATABASE_URL
.\deploy\scripts\Seed-Database.ps1
```

---

## 7. Local user / first login

Seed creates (idempotent):

- Tenant slug: `default`
- Email: `system@grabitdown.local`
- Role: owner (password unset until you set one)

```powershell
.\deploy\scripts\Set-UserPassword.ps1 -Email "system@grabitdown.local"
```

Passwords are passed via `--password-stdin` (never `--password` CLI args).

Authoritative super-admin bootstrap (alternative):

```powershell
python -m api.services.manage_user bootstrap-admin --email you@example.com --tenant default --password-stdin
```

---

## 8. Electron (native Windows)

Not containerized for daily development.

```powershell
cd D:\Dev\MediaForge\desktop
npm ci
npm run dev
```

- Vite: `http://localhost:5173` (`strictPort: true` — fails if busy)
- API: `MEDIAFORGE_API_URL` default `http://127.0.0.1:58000/api/v1`

---

## 9. Next.js (independent)

```powershell
cd D:\Dev\MediaForge\web
npm ci
npm run dev -- --port 3002
```

Uses `NEXT_PUBLIC_API_URL` / `API_INTERNAL_URL` → `http://127.0.0.1:58000/api/v1`.

---

## 10. Verification

```powershell
.\deploy\scripts\Verify-Dev.ps1
.\deploy\scripts\Verify-Dev.ps1 -IncludeApi
```

---

## 11. Backup / restore

```powershell
.\deploy\scripts\Backup-Postgres.ps1
.\deploy\scripts\Restore-Postgres.ps1 -BackupFile .\backups\<file>.dump -TargetDatabase grabitdown_restore_test
```

Authoritative overwrite requires explicit flags (see script help).

---

## 12. Troubleshooting

| Symptom | Action |
|---|---|
| Compose complains about `GID_*` missing | Run `Initialize-Dev.ps1` (reconciles `.env`) |
| Port excluded by Windows | `netsh interface ipv4 show excludedportrange protocol=tcp` then change the matching `*_PORT` |
| API readiness fails revision check | Run migrations with `gid_user` via `alembic upgrade head` |
| `gid_app` auth fails | `Provision-Roles.ps1` (syncs password from `.env`, does not drop data) |
| Vite port taken | Free 5173 or change `VITE_PORT` / `ELECTRON_DEV_URL` together |
| Accidental volume delete risk | Never pass `-v` to `compose down` |
