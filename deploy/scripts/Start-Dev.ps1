<#
.SYNOPSIS
    Start MediaForge local development stack (Docker + optional native frontends).
.PARAMETER Desktop
    Start Electron/Vite desktop development.
.PARAMETER Web
    Start Next.js on WEB_PORT (default 3002).
.PARAMETER Api
    Build/start API and worker profiles (default: on).
.PARAMETER InfraOnly
    Start only postgres/redis/mailpit/pgadmin.
.PARAMETER SkipBuild
    Do not rebuild the API image.
#>
[CmdletBinding()]
param(
    [switch]$Desktop,
    [switch]$Web,
    [switch]$InfraOnly,
    [switch]$SkipBuild,
    [switch]$NoApi
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

. "$PSScriptRoot\DevCommon.ps1"
$paths = Get-MediaForgePaths
$envMap = Import-MediaForgeEnv -EnvPath $paths.EnvPath -RequireExists
$ports = Get-MediaForgePreferredPorts -EnvMap $envMap

Write-Host "=== MediaForge Start-Dev ===" -ForegroundColor Cyan

docker info 1>$null 2>$null
if ($LASTEXITCODE -ne 0) { throw "Docker Desktop is not running." }

$hard = @(Test-MediaForgePortAvailability -EnvMap $envMap | Where-Object { $_.Kind -in @("WindowsExcludedRange", "DockerConflict") })
if (@($hard).Count -gt 0) {
    $hard | ForEach-Object { Write-Host $_.Detail -ForegroundColor Red }
    throw "Port conflicts must be resolved before startup."
}

$configExit = Invoke-MediaForgeCompose -DeployDir $paths.DeployDir -ComposeArgs @("config", "--quiet")
if ($configExit -ne 0) { throw "Compose configuration invalid." }

Write-Host "Starting infrastructure..." -ForegroundColor Cyan
$upInfra = Invoke-MediaForgeCompose -DeployDir $paths.DeployDir -ComposeArgs @("up", "-d", "postgres", "redis", "mailpit", "pgadmin")
if ($upInfra -ne 0) { throw "Failed to start infrastructure." }

# Wait postgres
for ($i = 0; $i -lt 40; $i++) {
    $ping = Invoke-MediaForgeCompose -DeployDir $paths.DeployDir -ComposeArgs @("exec", "-T", "postgres", "pg_isready", "-U", (Get-EnvMapValue $envMap "POSTGRES_USER" "postgres"), "-d", (Get-EnvMapValue $envMap "POSTGRES_DB" "grabitdown"))
    if ($ping -eq 0) { break }
    Start-Sleep -Seconds 2
    if ($i -eq 39) { throw "PostgreSQL not ready." }
}

if (-not $InfraOnly -and -not $NoApi) {
    $buildArgs = @("--profile", "api", "--profile", "workers", "up", "-d")
    if (-not $SkipBuild) {
        $buildArgs = @("--profile", "api", "--profile", "workers", "up", "-d", "--build")
    }
    Write-Host "Starting API + worker..." -ForegroundColor Cyan
    $upApi = Invoke-MediaForgeCompose -DeployDir $paths.DeployDir -ComposeArgs $buildArgs
    if ($upApi -ne 0) { throw "Failed to start API/worker." }

    $healthUrl = "http://127.0.0.1:$($ports.API_PORT)/api/v1/health"
    Write-Host "Waiting for API liveness at $healthUrl ..."
    Wait-HttpOk -Url $healthUrl -TimeoutSeconds 120 | Out-Null
    Write-Host "API is live." -ForegroundColor Green
}

if ($Desktop) {
    $desktopDir = Join-Path $paths.RepoRoot "desktop"
    if (-not (Test-Path (Join-Path $desktopDir "node_modules"))) {
        Write-Host "desktop/node_modules missing - run Initialize-Dev.ps1 -InstallFrontends or npm ci in desktop/." -ForegroundColor Yellow
    }
    Ensure-PidDirectory -PidDir $paths.PidDir
    Write-Host "Starting Electron desktop (Vite strictPort=$($ports.VITE_PORT))..." -ForegroundColor Cyan
    $env:MEDIAFORGE_API_URL = Get-EnvMapValue $envMap "MEDIAFORGE_API_URL" "http://127.0.0.1:$($ports.API_PORT)/api/v1"
    $env:ELECTRON_DEV_URL = Get-EnvMapValue $envMap "ELECTRON_DEV_URL" "http://localhost:$($ports.VITE_PORT)"
    # On Windows, Start-Process cannot launch npm.ps1; use cmd.exe + npm.cmd.
    $proc = Start-Process -FilePath "cmd.exe" -ArgumentList @("/c", "npm run dev") -WorkingDirectory $desktopDir -PassThru -WindowStyle Normal
    Save-OwnedProcess -PidDir $paths.PidDir -Name "desktop" -ProcessId $proc.Id
    Write-Host "Desktop process started (PID $($proc.Id))." -ForegroundColor Green
}

if ($Web) {
    $webDir = Join-Path $paths.RepoRoot "web"
    if (-not (Test-Path (Join-Path $webDir "node_modules"))) {
        Write-Host "web/node_modules missing - run Initialize-Dev.ps1 -InstallFrontends or npm ci in web/." -ForegroundColor Yellow
    }
    Ensure-PidDirectory -PidDir $paths.PidDir
    $webPort = $ports.WEB_PORT
    Write-Host "Starting Next.js on port $webPort..." -ForegroundColor Cyan
    $env:NEXT_PUBLIC_API_URL = Get-EnvMapValue $envMap "NEXT_PUBLIC_API_URL" "http://127.0.0.1:$($ports.API_PORT)/api/v1"
    $env:API_INTERNAL_URL = Get-EnvMapValue $envMap "API_INTERNAL_URL" $env:NEXT_PUBLIC_API_URL
    $proc = Start-Process -FilePath "cmd.exe" -ArgumentList @("/c", "npm run dev -- --port $webPort") -WorkingDirectory $webDir -PassThru -WindowStyle Normal
    Save-OwnedProcess -PidDir $paths.PidDir -Name "web" -ProcessId $proc.Id
    Write-Host "Web process started (PID $($proc.Id))." -ForegroundColor Green
}

Write-Host "`nAccess URLs:" -ForegroundColor Cyan
Write-Host "  API docs:     http://127.0.0.1:$($ports.API_PORT)/docs"
Write-Host "  API health:   http://127.0.0.1:$($ports.API_PORT)/api/v1/health"
Write-Host "  Mailpit UI:   http://127.0.0.1:$($ports.MAILPIT_WEB_PORT)"
Write-Host "  pgAdmin:      http://127.0.0.1:$($ports.PGADMIN_PORT)"
if ($Desktop) { Write-Host "  Electron Vite: http://localhost:$($ports.VITE_PORT)" }
if ($Web) { Write-Host "  Next.js:      http://127.0.0.1:$($ports.WEB_PORT)" }
Write-Host "`nStatus: .\deploy\scripts\Status-Dev.ps1"
