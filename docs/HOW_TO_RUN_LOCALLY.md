# How to run MediaForge locally

## Prerequisites (once)

1. **Docker Desktop** installed and running (WSL2 backend)
2. **Node.js 18+** and npm (for Desktop / Web)
3. First-time init (creates `deploy/.env`, starts DB, migrates, seeds):

```powershell
cd D:\Dev\MediaForge
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\deploy\scripts\Initialize-Dev.ps1 -InstallFrontends
.\deploy\scripts\Set-UserPassword.ps1 -Email system@grabitdown.local
```

Default login email: `system@grabitdown.local` (tenant `default`).

---

## Every day (recommended)

From the repo root:

```powershell
.\Start-MediaForge.ps1
```

That starts Docker (API + worker + Postgres + Redis + Mailpit + pgAdmin) and opens the **Electron desktop** app.

Optional web UI too:

```powershell
.\Start-MediaForge.ps1 -Web
```

Stop (keeps database/download volumes; does not touch XpertPOS):

```powershell
.\Stop-MediaForge.ps1
```

### Useful URLs

| Service | URL |
|---|---|
| Desktop (Vite) | http://localhost:5173 |
| Next.js web | http://localhost:3002 |
| API docs | http://127.0.0.1:58000/docs |
| API health | http://127.0.0.1:58000/api/v1/health |
| Mailpit | http://127.0.0.1:58025 |
| pgAdmin | http://127.0.0.1:58080 |

### Where downloaded videos live

Files are stored in the Docker volume `mediaforge_api_downloads`  
(path inside container: `/app/downloads/<tenant-id>/downloads/`).

Copy one out:

```powershell
docker compose --project-name mediaforge -f .\deploy\docker-compose.yml cp "api:/app/downloads/<tenant-id>/downloads/<file>.mp4" .\local-downloads\
```

---

## Packaged Desktop installer (Windows)

The installer is only the **desktop UI**. Docker backend must still be running (`.\Start-MediaForge.ps1` or at least `.\deploy\scripts\Start-Dev.ps1`).

Build:

```powershell
cd D:\Dev\MediaForge\desktop
.\scripts\Build-Installer.ps1
```

Output (typical):

- `desktop\release\MediaForge Setup 0.1.0.exe` — NSIS installer  
- Desktop / Start Menu shortcuts after install  

Installed app talks to `http://127.0.0.1:58000/api/v1` by default (changeable in Settings).

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| Docker errors | Start Docker Desktop, wait until it is healthy |
| Port busy | `.\deploy\scripts\Status-Dev.ps1` then stop conflicting apps |
| Forgot password | `.\deploy\scripts\Set-UserPassword.ps1 -Email system@grabitdown.local` |
| API Offline in app | `.\deploy\scripts\Start-Dev.ps1 -SkipBuild` then refresh |
