<#
.SYNOPSIS
    First-time and idempotent MediaForge local development initialization.
.DESCRIPTION
    - Detects existing deploy/.env and preserves valid secrets
    - Maps legacy keys (APP_DB_*, MAILPIT_UI_PORT) to current names
    - Generates only missing credentials
    - Validates ports and Compose configuration
    - Optionally starts infrastructure, reconciles roles, migrates empty DBs, seeds
.PARAMETER Force
    Regenerate ALL secrets (destructive to credential continuity). Requires confirmation.
.PARAMETER SkipDocker
    Only reconcile configuration; do not start containers or migrate.
.PARAMETER ApplyMigrations
    Apply Alembic migrations when the MediaForge database is empty or already migrated.
.PARAMETER Seed
    Run idempotent seed after migrations.
.PARAMETER InstallFrontends
    Run npm ci in desktop/ and web/.
#>
[CmdletBinding()]
param(
    [switch]$Force,
    [switch]$SkipDocker,
    [switch]$ApplyMigrations,
    [switch]$Seed,
    [switch]$InstallFrontends
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

. "$PSScriptRoot\DevCommon.ps1"
$paths = Get-MediaForgePaths

Write-Host "=== MediaForge Local Environment Initializer ===" -ForegroundColor Cyan
Write-Host "Repo: $($paths.RepoRoot)"
Write-Host "Deploy: $($paths.DeployDir)"

if (-not (Test-Path $paths.EnvExamplePath)) {
    throw "Missing template: $($paths.EnvExamplePath)"
}

# --- Load existing map (if any) ---
$existing = @{}
if (Test-Path $paths.EnvPath) {
    $existing = Import-MediaForgeEnv -EnvPath $paths.EnvPath
    Write-Host "Found existing deploy/.env - preserving valid secrets." -ForegroundColor Yellow
    if ($Force) {
        $confirm = Read-Host "WARNING: -Force regenerates ALL secrets and can lock you out of the existing database. Type REGENERATE to continue"
        if ($confirm -ne "REGENERATE") {
            throw "Aborted. Existing credentials preserved."
        }
        $existing = @{}
    }
}

function Resolve-Secret {
    param(
        [hashtable]$Map,
        [string[]]$Keys,
        [int]$Length = 48,
        [switch]$AllowGenerate
    )
    foreach ($k in $Keys) {
        $v = Get-EnvMapValue $Map $k
        if ($v -and -not (Test-PlaceholderSecret $v)) {
            return @{ Value = $v; Source = $k; Generated = $false }
        }
    }
    if ($AllowGenerate) {
        return @{ Value = (New-MediaForgeSecureSecret -Length $Length); Source = "generated"; Generated = $true }
    }
    return @{ Value = ""; Source = "missing"; Generated = $false }
}

$final = @{}

# Compose / project
$final["COMPOSE_PROJECT_NAME"] = Get-EnvMapValue $existing "COMPOSE_PROJECT_NAME" "mediaforge"

# Postgres admin
$final["POSTGRES_PORT"] = Get-EnvMapValue $existing "POSTGRES_PORT" "55432"
$final["POSTGRES_DB"] = Get-EnvMapValue $existing "POSTGRES_DB" "grabitdown"
$final["POSTGRES_USER"] = Get-EnvMapValue $existing "POSTGRES_USER" "postgres"
$pgPass = Resolve-Secret -Map $existing -Keys @("POSTGRES_PASSWORD") -AllowGenerate:(-not $Force -or $Force) 
# Always allow generate if missing
if (-not $pgPass.Value) { $pgPass = Resolve-Secret -Map @{} -Keys @() -AllowGenerate }
$final["POSTGRES_PASSWORD"] = $pgPass.Value
if ($pgPass.Generated) { Write-Host "Generated POSTGRES_PASSWORD (new)." -ForegroundColor Green }

# Migration role
$final["GID_DB_USER"] = Get-EnvMapValue $existing "GID_DB_USER" (Get-EnvMapValue $existing "APP_DB_USER" "gid_user")
$final["GID_DB_SCHEMA"] = Get-EnvMapValue $existing "GID_DB_SCHEMA" "gid"
$migPass = Resolve-Secret -Map $existing -Keys @("GID_DB_PASSWORD", "APP_DB_PASSWORD") -AllowGenerate
$final["GID_DB_PASSWORD"] = $migPass.Value
if ($migPass.Generated) {
    Write-Host "Generated GID_DB_PASSWORD (new)." -ForegroundColor Green
    if ((Test-Path $paths.EnvPath) -and -not $Force) {
        Write-Warning "GID_DB_PASSWORD was missing. If the database volume already exists, the live gid_user password may differ. Use Provision-Roles.ps1 / ALTER ROLE after verifying ownership."
    }
} elseif ($migPass.Source -eq "APP_DB_PASSWORD") {
    Write-Host "Mapped legacy APP_DB_PASSWORD -> GID_DB_PASSWORD." -ForegroundColor Green
}

# Runtime role
$final["GID_APP_USER"] = Get-EnvMapValue $existing "GID_APP_USER" "gid_app"
$appPass = Resolve-Secret -Map $existing -Keys @("GID_APP_PASSWORD") -AllowGenerate
$final["GID_APP_PASSWORD"] = $appPass.Value
if ($appPass.Generated) { Write-Host "Generated GID_APP_PASSWORD (new)." -ForegroundColor Green }

# Redis / mail / pgadmin / api / frontends
$final["REDIS_PORT"] = Get-EnvMapValue $existing "REDIS_PORT" "26379"
$final["MAILPIT_SMTP_PORT"] = Get-EnvMapValue $existing "MAILPIT_SMTP_PORT" "51025"
$mailWeb = Get-EnvMapValue $existing "MAILPIT_WEB_PORT"
if (-not $mailWeb) { $mailWeb = Get-EnvMapValue $existing "MAILPIT_UI_PORT" "58025" }
$final["MAILPIT_WEB_PORT"] = $mailWeb
if ((Get-EnvMapValue $existing "MAILPIT_UI_PORT") -and -not (Get-EnvMapValue $existing "MAILPIT_WEB_PORT")) {
    Write-Host "Mapped legacy MAILPIT_UI_PORT -> MAILPIT_WEB_PORT." -ForegroundColor Green
}

$final["PGADMIN_PORT"] = Get-EnvMapValue $existing "PGADMIN_PORT" "58080"
$final["PGADMIN_DEFAULT_EMAIL"] = Get-EnvMapValue $existing "PGADMIN_DEFAULT_EMAIL" "admin@mediaforge.com"
$pgAdminPass = Resolve-Secret -Map $existing -Keys @("PGADMIN_DEFAULT_PASSWORD") -AllowGenerate
$final["PGADMIN_DEFAULT_PASSWORD"] = $pgAdminPass.Value
if ($pgAdminPass.Generated) { Write-Host "Generated PGADMIN_DEFAULT_PASSWORD (new)." -ForegroundColor Green }

$final["API_PORT"] = Get-EnvMapValue $existing "API_PORT" "58000"
$final["WEB_PORT"] = Get-EnvMapValue $existing "WEB_PORT" "3002"
$final["VITE_PORT"] = Get-EnvMapValue $existing "VITE_PORT" "5173"
$final["NEXT_PUBLIC_API_URL"] = Get-EnvMapValue $existing "NEXT_PUBLIC_API_URL" "http://127.0.0.1:$($final['API_PORT'])/api/v1"
$final["API_INTERNAL_URL"] = Get-EnvMapValue $existing "API_INTERNAL_URL" $final["NEXT_PUBLIC_API_URL"]
$final["MEDIAFORGE_API_URL"] = Get-EnvMapValue $existing "MEDIAFORGE_API_URL" "http://127.0.0.1:$($final['API_PORT'])/api/v1"
$final["ELECTRON_DEV_URL"] = Get-EnvMapValue $existing "ELECTRON_DEV_URL" "http://localhost:$($final['VITE_PORT'])"

$jwt = Resolve-Secret -Map $existing -Keys @("GID_JWT_SECRET_KEY") -Length 64 -AllowGenerate
$final["GID_JWT_SECRET_KEY"] = $jwt.Value
if ($jwt.Generated) { Write-Host "Generated GID_JWT_SECRET_KEY (new)." -ForegroundColor Green }

# Connection URLs (always rebuild from authoritative credentials so they stay synchronized)
$encApp = ConvertTo-UrlEncodedCredential $final["GID_APP_PASSWORD"]
$encMig = ConvertTo-UrlEncodedCredential $final["GID_DB_PASSWORD"]
$db = $final["POSTGRES_DB"]
$hostPort = $final["POSTGRES_PORT"]
$appUser = $final["GID_APP_USER"]
$migUser = $final["GID_DB_USER"]

$final["GID_API_DATABASE_URL"] = "postgresql+asyncpg://${appUser}:${encApp}@127.0.0.1:${hostPort}/${db}"
$final["GID_APP_DOCKER_DATABASE_URL"] = "postgresql+asyncpg://${appUser}:${encApp}@postgres:5432/${db}"
$final["GID_MIGRATION_DATABASE_URL"] = "postgresql+asyncpg://${migUser}:${encMig}@127.0.0.1:${hostPort}/${db}"
$final["DATABASE_URL"] = "postgresql://${appUser}:${encApp}@127.0.0.1:${hostPort}/${db}"

# Validate required
$required = @(
    "COMPOSE_PROJECT_NAME", "POSTGRES_PASSWORD", "GID_DB_PASSWORD", "GID_APP_PASSWORD",
    "GID_JWT_SECRET_KEY", "PGADMIN_DEFAULT_PASSWORD", "GID_API_DATABASE_URL",
    "GID_APP_DOCKER_DATABASE_URL", "GID_MIGRATION_DATABASE_URL"
)
foreach ($k in $required) {
    if ([string]::IsNullOrWhiteSpace($final[$k]) -or (Test-PlaceholderSecret $final[$k])) {
        throw "Required configuration '$k' is missing or still a placeholder."
    }
}
if ($final["GID_JWT_SECRET_KEY"].Length -lt 32) {
    throw "GID_JWT_SECRET_KEY must be at least 32 characters."
}

# Port preflight
$portIssues = @(Test-MediaForgePortAvailability -EnvMap $final)
# Host listeners on API/WEB/VITE are OK if those apps are not started yet - only fail if Docker foreign conflict or excluded range
$hard = @($portIssues | Where-Object { $_.Kind -in @("WindowsExcludedRange", "DockerConflict") })
if (@($hard).Count -gt 0) {
    Write-Host "Port conflicts detected:" -ForegroundColor Red
    $hard | ForEach-Object { Write-Host "  [$($_.Kind)] $($_.Detail)" -ForegroundColor Red }
    throw "Resolve port conflicts before continuing."
}
if (@($portIssues).Count -gt 0) {
    Write-Host "Port advisories (non-blocking for init):" -ForegroundColor Yellow
    $portIssues | ForEach-Object { Write-Host "  $($_.Detail)" -ForegroundColor Yellow }
}

# Write .env atomically
$sb = New-Object System.Text.StringBuilder
[void]$sb.AppendLine("# ==============================================================================")
[void]$sb.AppendLine("# MediaForge / GrabItDown - Local Development Environment Configuration (.env)")
[void]$sb.AppendLine("# Updated: $((Get-Date).ToUniversalTime().ToString('yyyy-MM-dd HH:mm:ss')) UTC")
[void]$sb.AppendLine("# Managed locally - NEVER commit to version control.")
[void]$sb.AppendLine("# ==============================================================================")
[void]$sb.AppendLine("")
[void]$sb.AppendLine("COMPOSE_PROJECT_NAME=$($final['COMPOSE_PROJECT_NAME'])")
[void]$sb.AppendLine("")
[void]$sb.AppendLine("# --- PostgreSQL 16 Superuser ---")
[void]$sb.AppendLine("POSTGRES_PORT=$($final['POSTGRES_PORT'])")
[void]$sb.AppendLine("POSTGRES_DB=$($final['POSTGRES_DB'])")
[void]$sb.AppendLine("POSTGRES_USER=$($final['POSTGRES_USER'])")
[void]$sb.AppendLine("POSTGRES_PASSWORD=$($final['POSTGRES_PASSWORD'])")
[void]$sb.AppendLine("")
[void]$sb.AppendLine("# --- Migration Role (Schema Owner / DDL) ---")
[void]$sb.AppendLine("GID_DB_USER=$($final['GID_DB_USER'])")
[void]$sb.AppendLine("GID_DB_PASSWORD=$($final['GID_DB_PASSWORD'])")
[void]$sb.AppendLine("GID_DB_SCHEMA=$($final['GID_DB_SCHEMA'])")
[void]$sb.AppendLine("")
[void]$sb.AppendLine("# --- Runtime Role (Least-Privilege DML) ---")
[void]$sb.AppendLine("GID_APP_USER=$($final['GID_APP_USER'])")
[void]$sb.AppendLine("GID_APP_PASSWORD=$($final['GID_APP_PASSWORD'])")
[void]$sb.AppendLine("")
[void]$sb.AppendLine("# --- Redis / Mailpit / pgAdmin / API ---")
[void]$sb.AppendLine("REDIS_PORT=$($final['REDIS_PORT'])")
[void]$sb.AppendLine("MAILPIT_SMTP_PORT=$($final['MAILPIT_SMTP_PORT'])")
[void]$sb.AppendLine("MAILPIT_WEB_PORT=$($final['MAILPIT_WEB_PORT'])")
[void]$sb.AppendLine("PGADMIN_PORT=$($final['PGADMIN_PORT'])")
[void]$sb.AppendLine("PGADMIN_DEFAULT_EMAIL=$($final['PGADMIN_DEFAULT_EMAIL'])")
[void]$sb.AppendLine("PGADMIN_DEFAULT_PASSWORD=$($final['PGADMIN_DEFAULT_PASSWORD'])")
[void]$sb.AppendLine("API_PORT=$($final['API_PORT'])")
[void]$sb.AppendLine("WEB_PORT=$($final['WEB_PORT'])")
[void]$sb.AppendLine("VITE_PORT=$($final['VITE_PORT'])")
[void]$sb.AppendLine("")
[void]$sb.AppendLine("# --- Database URLs ---")
[void]$sb.AppendLine("GID_API_DATABASE_URL=$($final['GID_API_DATABASE_URL'])")
[void]$sb.AppendLine("GID_APP_DOCKER_DATABASE_URL=$($final['GID_APP_DOCKER_DATABASE_URL'])")
[void]$sb.AppendLine("GID_MIGRATION_DATABASE_URL=$($final['GID_MIGRATION_DATABASE_URL'])")
[void]$sb.AppendLine("DATABASE_URL=$($final['DATABASE_URL'])")
[void]$sb.AppendLine("")
[void]$sb.AppendLine("# --- JWT ---")
[void]$sb.AppendLine("GID_JWT_SECRET_KEY=$($final['GID_JWT_SECRET_KEY'])")
[void]$sb.AppendLine("")
[void]$sb.AppendLine("# --- Frontend ---")
[void]$sb.AppendLine("NEXT_PUBLIC_API_URL=$($final['NEXT_PUBLIC_API_URL'])")
[void]$sb.AppendLine("API_INTERNAL_URL=$($final['API_INTERNAL_URL'])")
[void]$sb.AppendLine("MEDIAFORGE_API_URL=$($final['MEDIAFORGE_API_URL'])")
[void]$sb.AppendLine("ELECTRON_DEV_URL=$($final['ELECTRON_DEV_URL'])")

$tmp = "$($paths.EnvPath).tmp"
[System.IO.File]::WriteAllText($tmp, $sb.ToString(), [System.Text.UTF8Encoding]::new($false))
Move-Item -LiteralPath $tmp -Destination $paths.EnvPath -Force
Write-Host "Wrote $($paths.EnvPath)" -ForegroundColor Green

Write-Host "`nSanitized configuration summary:" -ForegroundColor Cyan
Write-SanitizedEnvSummary -Map $final

# Reload into process
Import-MediaForgeEnv -EnvPath $paths.EnvPath | Out-Null

if ($SkipDocker) {
    Write-Host "SkipDocker set - configuration only." -ForegroundColor Yellow
    exit 0
}

# Docker prerequisite
docker info 1>$null 2>$null
if ($LASTEXITCODE -ne 0) {
    throw "Docker Desktop is not running or not reachable."
}

# Validate compose quietly (no secret dump)
$configExit = Invoke-MediaForgeCompose -DeployDir $paths.DeployDir -ComposeArgs @("config", "--quiet")
if ($configExit -ne 0) {
    throw "docker compose config --quiet failed. Fix deploy/.env / docker-compose.yml."
}
Write-Host "Compose configuration validated." -ForegroundColor Green

# Ensure named external volumes/network exist (idempotent; never deletes data)
Write-Host "Ensuring MediaForge named volumes and network exist..." -ForegroundColor Cyan
$volumeNames = @(
    "mediaforge_pgdata",
    "mediaforge_redis_data",
    "mediaforge_mailpit_data",
    "mediaforge_pgadmin_data",
    "mediaforge_api_data",
    "mediaforge_api_downloads"
)
$prevEap = $ErrorActionPreference
$ErrorActionPreference = "Continue"
foreach ($volName in $volumeNames) {
    docker volume create $volName 1>$null 2>$null | Out-Null
}
docker network inspect mediaforge_net 1>$null 2>$null
if ($LASTEXITCODE -ne 0) {
    docker network create mediaforge_net 1>$null 2>$null | Out-Null
}
$ErrorActionPreference = $prevEap

# Recreate MediaForge infra containers without removing volumes (needed when container_name removed)
Write-Host "Starting MediaForge infrastructure (volumes preserved)..." -ForegroundColor Cyan
$upExit = Invoke-MediaForgeCompose -DeployDir $paths.DeployDir -ComposeArgs @("up", "-d", "postgres", "redis", "mailpit", "pgadmin")
if ($upExit -ne 0) {
    throw "Failed to start MediaForge infrastructure services."
}

# Wait for postgres healthy
Write-Host "Waiting for PostgreSQL readiness..."
$ready = $false
for ($i = 0; $i -lt 40; $i++) {
    $ping = Invoke-MediaForgeCompose -DeployDir $paths.DeployDir -ComposeArgs @("exec", "-T", "postgres", "pg_isready", "-U", $final["POSTGRES_USER"], "-d", $final["POSTGRES_DB"])
    if ($ping -eq 0) { $ready = $true; break }
    Start-Sleep -Seconds 2
}
if (-not $ready) { throw "PostgreSQL did not become ready in time." }

# Identify MediaForge database
$dbCheck = docker compose --project-name mediaforge -f $paths.ComposeFile exec -T postgres `
    psql -U $final["POSTGRES_USER"] -d $final["POSTGRES_DB"] -tAc "SELECT current_database();" 2>&1
if ("$dbCheck".Trim() -ne $final["POSTGRES_DB"]) {
    throw "Refusing to proceed: connected database identity mismatch ('$dbCheck')."
}
Write-Host "Confirmed MediaForge database: $($final['POSTGRES_DB'])" -ForegroundColor Green

# Reconcile roles (non-destructive)
Write-Host "Reconciling database roles..." -ForegroundColor Cyan
& "$($paths.ScriptDir)\Provision-Roles.ps1"
if ($LASTEXITCODE -ne 0) { throw "Provision-Roles.ps1 failed." }

# Inspect schema emptiness / revision (missing alembic_version is expected on empty DBs)
$prevEapInspect = $ErrorActionPreference
$ErrorActionPreference = "Continue"
$tableCountRaw = docker compose --project-name mediaforge -f $paths.ComposeFile exec -T postgres `
    psql -U $final["POSTGRES_USER"] -d $final["POSTGRES_DB"] -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='$($final['GID_DB_SCHEMA'])';" 2>&1
$tableCount = 0
[int]::TryParse(("$tableCountRaw".Trim()), [ref]$tableCount) | Out-Null

$revisionRaw = docker compose --project-name mediaforge -f $paths.ComposeFile exec -T postgres `
    psql -U $final["POSTGRES_USER"] -d $final["POSTGRES_DB"] -tAc "SELECT version_num FROM $($final['GID_DB_SCHEMA']).alembic_version LIMIT 1;" 2>&1
$hasRevision = ($LASTEXITCODE -eq 0) -and ("$revisionRaw".Trim() -match '^[0-9a-f]+$')
$ErrorActionPreference = $prevEapInspect

Write-Host "gid table count: $tableCount"
if ($hasRevision) {
    Write-Host "Current Alembic revision: $($revisionRaw.Trim())"
} else {
    Write-Host "No Alembic revision table/row yet."
}

$shouldMigrate = $ApplyMigrations
if (-not $shouldMigrate -and $tableCount -eq 0 -and -not $hasRevision) {
    Write-Host "Empty MediaForge schema detected - applying baseline migrations." -ForegroundColor Yellow
    $shouldMigrate = $true
} elseif (-not $ApplyMigrations -and $tableCount -gt 0 -and -not $hasRevision) {
    Write-Warning "Database has tables but no alembic_version. Refusing automatic migration. Backup and approve with -ApplyMigrations after review."
} elseif (-not $ApplyMigrations -and $hasRevision) {
    Write-Host "Existing revision present. Skipping migrations (pass -ApplyMigrations to upgrade)." -ForegroundColor Yellow
}

if ($shouldMigrate) {
    Write-Host "Building API image for one-shot Alembic migration..." -ForegroundColor Cyan
    $buildExit = Invoke-MediaForgeCompose -DeployDir $paths.DeployDir -ComposeArgs @("--profile", "api", "build", "api")
    if ($buildExit -ne 0) { throw "API image build failed." }

    # Prefer in-network migrator URL so the one-shot container reaches postgres by service DNS.
    $encMig = ConvertTo-UrlEncodedCredential $final["GID_DB_PASSWORD"]
    $migDockerUrl = "postgresql+asyncpg://$($final['GID_DB_USER']):${encMig}@postgres:5432/$($final['POSTGRES_DB'])"
    Write-Host "Running alembic upgrade head inside mediaforge-api image..." -ForegroundColor Cyan
    $migExit = Invoke-MediaForgeCompose -DeployDir $paths.DeployDir -ComposeArgs @(
        "--profile", "api", "run", "--rm", "--no-deps",
        "-e", "GID_API_DATABASE_URL=$migDockerUrl",
        "-e", "GID_MIGRATION_DATABASE_URL=$migDockerUrl",
        "api", "python", "-m", "alembic", "upgrade", "head"
    )
    if ($migExit -ne 0) { throw "alembic upgrade head failed with exit $migExit" }
    Write-Host "Migrations applied." -ForegroundColor Green
}

if ($Seed -or ($shouldMigrate -and $tableCount -eq 0)) {
    Write-Host "Running idempotent seed..." -ForegroundColor Cyan
    & "$($paths.ScriptDir)\Seed-Database.ps1"
    if ($LASTEXITCODE -ne 0) { throw "Seed-Database.ps1 failed." }
}

if ($InstallFrontends) {
    Write-Host "Installing desktop dependencies (npm ci)..." -ForegroundColor Cyan
    Push-Location (Join-Path $paths.RepoRoot "desktop")
    try { npm ci; if ($LASTEXITCODE -ne 0) { throw "desktop npm ci failed" } } finally { Pop-Location }
    Write-Host "Installing web dependencies (npm ci)..." -ForegroundColor Cyan
    Push-Location (Join-Path $paths.RepoRoot "web")
    try { npm ci; if ($LASTEXITCODE -ne 0) { throw "web npm ci failed" } } finally { Pop-Location }
}

Write-Host "`n=== Initialization complete ===" -ForegroundColor Green
Write-Host "Next: .\deploy\scripts\Start-Dev.ps1 -Desktop"
Write-Host "First login: seed creates system@grabitdown.local (no password until Set-UserPassword.ps1)."
Write-Host 'Or bootstrap a super admin: python -m api.services.manage_user bootstrap-admin --email you@example.com --tenant default --password-stdin'
