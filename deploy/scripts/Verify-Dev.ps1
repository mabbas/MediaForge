<#
.SYNOPSIS
    Automated verification suite for MediaForge Docker development infrastructure.
.DESCRIPTION
    Validates Docker daemon, Compose specification, network, volumes, ports,
    runtime service health, and optional API/worker readiness.
.OUTPUTS
    Summary table with PASS, FAIL, and NOT RUN counters and exit code.
#>
[CmdletBinding()]
param(
    [switch]$SkipRuntimeTests,
    [switch]$IncludeApi
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Continue"

. "$PSScriptRoot\DevCommon.ps1"
$paths = Get-MediaForgePaths
$envMap = @{}
if (Test-Path $paths.EnvPath) {
    $envMap = Import-MediaForgeEnv -EnvPath $paths.EnvPath
}
$ports = Get-MediaForgePreferredPorts -EnvMap $envMap

$results = [System.Collections.Generic.List[PSCustomObject]]::new()

function Record-Check([string]$category, [string]$testName, [string]$status, [string]$details) {
    $results.Add([PSCustomObject]@{
        Category = $category
        Check    = $testName
        Status   = $status
        Details  = $details
    }) | Out-Null
    $color = switch ($status) {
        "PASS" { "Green" }
        "FAIL" { "Red" }
        "NOT RUN" { "Yellow" }
        default { "White" }
    }
    Write-Host "[$status] $category :: $testName - $details" -ForegroundColor $color
}

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host " MediaForge Development Infrastructure Verification Suite   " -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan

if (Test-Path $paths.EnvPath) {
    Record-Check "Config" ".env file exists" "PASS" "Found at $($paths.EnvPath)"
} else {
    Record-Check "Config" ".env file exists" "FAIL" "Missing deploy/.env. Run Initialize-Dev.ps1 first."
}

$required = @("GID_DB_PASSWORD", "GID_APP_PASSWORD", "GID_JWT_SECRET_KEY", "GID_APP_DOCKER_DATABASE_URL", "GID_API_DATABASE_URL")
foreach ($k in $required) {
    $v = Get-EnvMapValue $envMap $k
    if ($v -and -not (Test-PlaceholderSecret $v)) {
        Record-Check "Config" "$k set" "PASS" "present (value redacted)"
    } else {
        Record-Check "Config" "$k set" "FAIL" "missing or placeholder"
    }
}

$dockerInfo = docker info 2>&1
if ($LASTEXITCODE -eq 0) {
    Record-Check "Docker" "Docker daemon connection" "PASS" "Docker engine is operational"
} else {
    Record-Check "Docker" "Docker daemon connection" "FAIL" "Docker daemon not responding"
}

$composeQuiet = Invoke-MediaForgeCompose -DeployDir $paths.DeployDir -ComposeArgs @("config", "--quiet")
if ($composeQuiet -eq 0) {
    Record-Check "Compose" "Compose YAML & interpolation" "PASS" "docker compose config --quiet OK"
} else {
    Record-Check "Compose" "Compose YAML & interpolation" "FAIL" "Compose validation failed"
}

$projectName = docker compose --project-name mediaforge -f $paths.ComposeFile config --format json 2>$null | ConvertFrom-Json | Select-Object -ExpandProperty name -ErrorAction SilentlyContinue
if ($projectName -eq "mediaforge") {
    Record-Check "Compose" "Project name mediaforge" "PASS" "name=mediaforge"
} else {
    Record-Check "Compose" "Project name mediaforge" "FAIL" "Resolved name='$projectName'"
}

$volumesExpected = @(
    "mediaforge_pgdata", "mediaforge_redis_data", "mediaforge_mailpit_data",
    "mediaforge_pgadmin_data", "mediaforge_api_data", "mediaforge_api_downloads"
)
$existingVolumes = @(docker volume ls --format "{{.Name}}" 2>$null)
foreach ($vol in $volumesExpected) {
    if ($existingVolumes -contains $vol) {
        Record-Check "Storage" "Volume $vol" "PASS" "exists"
    } else {
        Record-Check "Storage" "Volume $vol" "NOT RUN" "not created yet"
    }
}

$existingNetworks = @(docker network ls --format "{{.Name}}" 2>$null)
if ($existingNetworks -contains "mediaforge_net") {
    Record-Check "Network" "Network mediaforge_net" "PASS" "exists"
} else {
    Record-Check "Network" "Network mediaforge_net" "FAIL" "missing"
}

# Ensure no MediaForge service uses generic global names that collide
$badNames = @("postgres", "redis", "mailpit", "pgadmin")
$runningNames = @(docker ps --format "{{.Names}}" 2>$null)
foreach ($n in $badNames) {
    if ($runningNames -contains $n) {
        $labels = docker inspect $n --format '{{index .Config.Labels "com.docker.compose.project"}}' 2>$null
        if ("$labels".Trim() -eq "mediaforge") {
            Record-Check "Naming" "Legacy global name '$n'" "FAIL" "MediaForge still using global container_name '$n'"
        } else {
            Record-Check "Naming" "Global name '$n'" "PASS" "Present but not MediaForge project (foreign stack)"
        }
    } else {
        Record-Check "Naming" "No MediaForge global '$n'" "PASS" "not present"
    }
}

$mfContainers = @(docker ps -a --filter label=com.docker.compose.project=mediaforge --format "{{.Names}}|{{.Status}}")
$serviceOk = @{ postgres = $false; redis = $false; mailpit = $false; pgadmin = $false; api = $false; worker = $false }
foreach ($line in $mfContainers) {
    $name = ($line -split "\|")[0]
    $status = ($line -split "\|")[1]
    foreach ($svc in @("postgres", "redis", "mailpit", "pgadmin", "api", "worker")) {
        if ($name -like "mediaforge-$svc-*") {
            if ($status -like "Up*") { $serviceOk[$svc] = $true }
            Record-Check "Container" "$name" ($(if ($status -like "Up*") { "PASS" } else { "FAIL" })) $status
        }
    }
}

$portIssues = @(Test-MediaForgePortAvailability -EnvMap $envMap | Where-Object { $_.Kind -in @("WindowsExcludedRange", "DockerConflict") })
if (@($portIssues).Count -eq 0) {
    Record-Check "Ports" "Preferred MediaForge ports" "PASS" "no excluded-range/foreign-docker conflicts"
} else {
    foreach ($i in $portIssues) {
        Record-Check "Ports" "Port $($i.Port)" "FAIL" $i.Detail
    }
}

# XpertPOS non-interference snapshot presence
$xpertRunning = @(docker ps --filter name=xpertpos --format "{{.Names}}")
Record-Check "Isolation" "XpertPOS containers visible" "PASS" ("count={0}" -f $xpertRunning.Count)

if (-not $SkipRuntimeTests) {
    if ($serviceOk.postgres) {
        $pgVersion = docker compose --project-name mediaforge -f $paths.ComposeFile exec -T postgres psql -U postgres -d grabitdown -tAc "SELECT version();" 2>&1
        if ($LASTEXITCODE -eq 0 -and "$pgVersion" -like "*PostgreSQL 16*") {
            Record-Check "PostgreSQL" "Version" "PASS" (($pgVersion.ToString().Trim() -split "`n")[0])
        } else {
            Record-Check "PostgreSQL" "Version" "FAIL" "$pgVersion"
        }
        $roles = docker compose --project-name mediaforge -f $paths.ComposeFile exec -T postgres psql -U postgres -d grabitdown -tAc "SELECT rolname FROM pg_roles WHERE rolname IN ('gid_user','gid_app') ORDER BY 1;" 2>&1
        if ("$roles" -match "gid_user" -and "$roles" -match "gid_app") {
            Record-Check "PostgreSQL" "Roles gid_user+gid_app" "PASS" "both present"
        } else {
            Record-Check "PostgreSQL" "Roles gid_user+gid_app" "FAIL" "$roles"
        }
        $rev = docker compose --project-name mediaforge -f $paths.ComposeFile exec -T postgres psql -U postgres -d grabitdown -tAc "SELECT version_num FROM gid.alembic_version;" 2>&1
        if ($LASTEXITCODE -eq 0 -and "$rev".Trim() -match '^[0-9a-f]+$') {
            Record-Check "PostgreSQL" "Alembic revision" "PASS" ($rev.ToString().Trim())
        } else {
            Record-Check "PostgreSQL" "Alembic revision" "FAIL" "$rev"
        }
    } else {
        Record-Check "PostgreSQL" "Runtime checks" "NOT RUN" "postgres not running"
    }

    if ($serviceOk.redis) {
        $redisPing = docker compose --project-name mediaforge -f $paths.ComposeFile exec -T redis redis-cli ping 2>&1
        if ("$redisPing".Trim() -eq "PONG") {
            Record-Check "Redis" "PING" "PASS" "PONG"
        } else {
            Record-Check "Redis" "PING" "FAIL" "$redisPing"
        }
    }

    try {
        $resp = Invoke-RestMethod -Uri "http://127.0.0.1:$($ports.MAILPIT_WEB_PORT)/api/v1/info" -TimeoutSec 5
        Record-Check "Mailpit" "Web API" "PASS" "reachable"
    } catch {
        Record-Check "Mailpit" "Web API" "FAIL" "$_"
    }

    try {
        $resp = Invoke-WebRequest -Uri "http://127.0.0.1:$($ports.PGADMIN_PORT)/misc/ping" -UseBasicParsing -TimeoutSec 5
        if ($resp.StatusCode -eq 200) {
            Record-Check "pgAdmin" "HTTP Ping" "PASS" "HTTP 200"
        } else {
            Record-Check "pgAdmin" "HTTP Ping" "FAIL" "HTTP $($resp.StatusCode)"
        }
    } catch {
        Record-Check "pgAdmin" "HTTP Ping" "FAIL" "$_"
    }

    if ($IncludeApi -or $serviceOk.api) {
        try {
            $h = Invoke-RestMethod -Uri "http://127.0.0.1:$($ports.API_PORT)/api/v1/health" -TimeoutSec 5
            Record-Check "FastAPI" "Liveness" "PASS" "ok"
        } catch {
            Record-Check "FastAPI" "Liveness" "FAIL" "$_"
        }
        try {
            $r = Invoke-RestMethod -Uri "http://127.0.0.1:$($ports.API_PORT)/api/v1/health/ready" -TimeoutSec 8
            Record-Check "FastAPI" "Readiness" "PASS" (($r | ConvertTo-Json -Compress))
        } catch {
            Record-Check "FastAPI" "Readiness" "FAIL" "$_"
        }
    }
}

Write-Host "`n============================================================" -ForegroundColor Cyan
$passCount = @($results | Where-Object { $_.Status -eq "PASS" }).Count
$failCount = @($results | Where-Object { $_.Status -eq "FAIL" }).Count
$notRunCount = @($results | Where-Object { $_.Status -eq "NOT RUN" }).Count
Write-Host "PASS: $passCount  FAIL: $failCount  NOT RUN: $notRunCount  TOTAL: $($results.Count)"
if ($failCount -gt 0) { exit 1 }
exit 0
