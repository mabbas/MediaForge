<#
.SYNOPSIS
    Stop MediaForge-owned local development resources only.
.DESCRIPTION
    Stops owned native frontend processes (tracked via deploy/.dev-pids) and
    MediaForge Compose services. Never removes volumes. Never touches XpertPOS.
.PARAMETER KeepInfra
    Stop API/worker/frontends but leave postgres/redis/mailpit/pgadmin running.
.PARAMETER FrontendsOnly
    Only stop tracked Electron/Next.js processes.
#>
[CmdletBinding()]
param(
    [switch]$KeepInfra,
    [switch]$FrontendsOnly
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

. "$PSScriptRoot\DevCommon.ps1"
$paths = Get-MediaForgePaths

Write-Host "=== MediaForge Stop-Dev ===" -ForegroundColor Cyan

$stoppedDesktop = Stop-OwnedProcess -PidDir $paths.PidDir -Name "desktop"
$stoppedWeb = Stop-OwnedProcess -PidDir $paths.PidDir -Name "web"
if ($stoppedDesktop) { Write-Host "Stopped owned desktop process." -ForegroundColor Green }
if ($stoppedWeb) { Write-Host "Stopped owned web process." -ForegroundColor Green }
if (-not $stoppedDesktop -and -not $stoppedWeb) {
    Write-Host "No owned frontend PIDs recorded." -ForegroundColor Yellow
}

if ($FrontendsOnly) {
    Write-Host "FrontendsOnly - Docker services left running."
    exit 0
}

docker info 1>$null 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Warning "Docker is not available; skipped Compose stop."
    exit 0
}

if ($KeepInfra) {
    Write-Host "Stopping API/worker profiles only..." -ForegroundColor Cyan
    Invoke-MediaForgeCompose -DeployDir $paths.DeployDir -ComposeArgs @("--profile", "api", "--profile", "workers", "stop", "api", "worker") | Out-Null
} else {
    Write-Host "Stopping MediaForge Compose project (volumes preserved)..." -ForegroundColor Cyan
    # `stop` keeps containers; prefer `down` without -v to remove containers but keep volumes/networks as configured.
    $code = Invoke-MediaForgeCompose -DeployDir $paths.DeployDir -ComposeArgs @("--profile", "api", "--profile", "workers", "down", "--remove-orphans")
    if ($code -ne 0) {
        throw "docker compose down failed for MediaForge project."
    }
}

Write-Host "MediaForge stopped. Persistent volumes were not deleted." -ForegroundColor Green
Write-Host "XpertPOS was not targeted by this script."
