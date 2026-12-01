<#
.SYNOPSIS
    Explicitly seeds the MediaForge database with default tenant and system user.
.DESCRIPTION
    Runs the idempotent database seeding routine using the configured runtime account.
    Never run automatically during API startup.
.EXAMPLE
    .\Seed-Database.ps1
#>
[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

. "$PSScriptRoot\DevCommon.ps1"
$paths = Get-MediaForgePaths
Import-MediaForgeEnv -EnvPath $paths.EnvPath -RequireExists | Out-Null

Write-Host "=== MediaForge Explicit Database Seeding Utility ===" -ForegroundColor Cyan

Push-Location $paths.RepoRoot
try {
    python -m api.services.seed
    if ($LASTEXITCODE -ne 0) {
        throw "Database seeding failed with exit code $LASTEXITCODE."
    }
    Write-Host "SUCCESS: Database seeding executed successfully." -ForegroundColor Green
    Write-Host "Default account (if created): system@grabitdown.local / tenant slug 'default'"
    Write-Host "Set a password with: .\deploy\scripts\Set-UserPassword.ps1 -Email system@grabitdown.local"
} finally {
    Pop-Location
}
