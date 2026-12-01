<#
.SYNOPSIS
    One-click local start for MediaForge (Docker backend + Desktop app).

.EXAMPLE
    .\Start-MediaForge.ps1
    .\Start-MediaForge.ps1 -Web
    .\Start-MediaForge.ps1 -SkipBuild
#>
[CmdletBinding()]
param(
    [switch]$Web,
    [switch]$SkipBuild,
    [switch]$InfraOnly
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
$root = $PSScriptRoot
$start = Join-Path $root "deploy\scripts\Start-Dev.ps1"

if (-not (Test-Path $start)) {
    throw "Missing $start — run this from the MediaForge repo root."
}

Write-Host ""
Write-Host "MediaForge local start" -ForegroundColor Cyan
Write-Host "  1) Ensure Docker Desktop is running"
Write-Host "  2) Backend starts in Docker (API :58000)"
Write-Host "  3) Electron desktop opens (Vite :5173)"
if ($Web) { Write-Host "  4) Next.js web also starts (:3002)" }
Write-Host ""

# Hashtable splat required so -Desktop/-Web are real switches (array splat
# would pass the literal string "-Desktop" as a positional arg and fail).
$splat = @{
    Desktop = -not $InfraOnly
}
if ($Web) { $splat.Web = $true }
if ($SkipBuild) { $splat.SkipBuild = $true }
if ($InfraOnly) {
    $splat = @{ InfraOnly = $true }
}

& $start @splat

Write-Host ""
Write-Host "Login (after first password set):" -ForegroundColor Cyan
Write-Host "  Email:  system@grabitdown.local"
Write-Host "  Tenant: default"
Write-Host "  Set/reset password: .\deploy\scripts\Set-UserPassword.ps1 -Email system@grabitdown.local"
Write-Host ""
Write-Host "Stop later with: .\Stop-MediaForge.ps1" -ForegroundColor Yellow
