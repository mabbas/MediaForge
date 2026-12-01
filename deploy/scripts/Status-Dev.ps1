<#
.SYNOPSIS
    Consolidated MediaForge local development status report (no secrets).
#>
[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = "Continue"

. "$PSScriptRoot\DevCommon.ps1"
$paths = Get-MediaForgePaths

Write-Host "=== MediaForge Status-Dev ===" -ForegroundColor Cyan

$envExists = Test-Path $paths.EnvPath
Write-Host ("deploy/.env: {0}" -f ($(if ($envExists) { "present" } else { "MISSING" })))

$envMap = @{}
if ($envExists) {
    $envMap = Import-MediaForgeEnv -EnvPath $paths.EnvPath
}
$ports = Get-MediaForgePreferredPorts -EnvMap $envMap

docker info 1>$null 2>$null
$dockerOk = ($LASTEXITCODE -eq 0)
Write-Host ("Docker Desktop: {0}" -f ($(if ($dockerOk) { "available" } else { "UNAVAILABLE" })))

if ($dockerOk) {
    Write-Host "`nCompose project 'mediaforge':" -ForegroundColor Cyan
    docker compose --project-name mediaforge -f $paths.ComposeFile ps -a

    Write-Host "`nMediaForge volumes:" -ForegroundColor Cyan
    docker volume ls --filter name=mediaforge

    Write-Host "`nMediaForge networks:" -ForegroundColor Cyan
    docker network ls --filter name=mediaforge
}

Write-Host "`nConfigured ports / URLs:" -ForegroundColor Cyan
Write-Host "  API:      http://127.0.0.1:$($ports.API_PORT)/docs"
Write-Host "  Health:   http://127.0.0.1:$($ports.API_PORT)/api/v1/health"
Write-Host "  Ready:    http://127.0.0.1:$($ports.API_PORT)/api/v1/health/ready"
Write-Host "  Postgres: 127.0.0.1:$($ports.POSTGRES_PORT)"
Write-Host "  Redis:    127.0.0.1:$($ports.REDIS_PORT)"
Write-Host "  Mailpit:  http://127.0.0.1:$($ports.MAILPIT_WEB_PORT)"
Write-Host "  pgAdmin:  http://127.0.0.1:$($ports.PGADMIN_PORT)"
Write-Host "  Vite:     http://localhost:$($ports.VITE_PORT)"
Write-Host "  Next.js:  http://127.0.0.1:$($ports.WEB_PORT)"

Write-Host "`nPort conflict scan:" -ForegroundColor Cyan
$issues = @(Test-MediaForgePortAvailability -EnvMap $envMap)
if (@($issues).Count -eq 0) {
    Write-Host "  No conflicts detected against preferred MediaForge ports." -ForegroundColor Green
} else {
    $issues | ForEach-Object { Write-Host "  [$($_.Kind)] $($_.Detail)" -ForegroundColor Yellow }
}

if ($dockerOk) {
    try {
        $health = Invoke-RestMethod -Uri "http://127.0.0.1:$($ports.API_PORT)/api/v1/health" -TimeoutSec 3
        Write-Host ("API liveness: OK ({0})" -f ($health | ConvertTo-Json -Compress)) -ForegroundColor Green
    } catch {
        Write-Host "API liveness: not reachable" -ForegroundColor Yellow
    }
    try {
        $ready = Invoke-RestMethod -Uri "http://127.0.0.1:$($ports.API_PORT)/api/v1/health/ready" -TimeoutSec 5
        Write-Host ("API readiness: {0}" -f ($ready | ConvertTo-Json -Compress)) -ForegroundColor Green
    } catch {
        Write-Host "API readiness: not reachable / not ready" -ForegroundColor Yellow
    }
}

Write-Host "`nOwned frontend PIDs:" -ForegroundColor Cyan
foreach ($name in @("desktop", "web")) {
    $pidFile = Join-Path $paths.PidDir "$name.pid"
    if (Test-Path $pidFile) {
        $procId = Get-Content $pidFile | Select-Object -First 1
        $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
        if ($proc) {
            Write-Host "  $name PID $procId ($($proc.ProcessName)) running"
        } else {
            Write-Host "  $name PID file stale ($procId)"
        }
    } else {
        Write-Host "  ${name}: not tracked"
    }
}
