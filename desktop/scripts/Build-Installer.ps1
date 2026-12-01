<#
.SYNOPSIS
    Build MediaForge Windows NSIS installer (electron-builder).

.DESCRIPTION
    Compiles Electron main + Vite renderer, then produces:
      desktop\release\MediaForge Setup <version>.exe

    The installer is the desktop client only. Docker API must still be running
    for downloads and login (default http://127.0.0.1:58000/api/v1).
#>
[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$desktopRoot = Split-Path -Parent $PSScriptRoot
Set-Location $desktopRoot

Write-Host "=== MediaForge Desktop installer build ===" -ForegroundColor Cyan
Write-Host "Working directory: $desktopRoot"

if (-not (Test-Path (Join-Path $desktopRoot "node_modules"))) {
    Write-Host "Installing npm dependencies..." -ForegroundColor Yellow
    npm ci
    if ($LASTEXITCODE -ne 0) { throw "npm ci failed" }
}

Write-Host "Building Electron main + renderer..." -ForegroundColor Cyan
npm run build
if ($LASTEXITCODE -ne 0) { throw "npm run build failed" }

Write-Host "Packaging NSIS installer (electron-builder)..." -ForegroundColor Cyan
npm run dist
if ($LASTEXITCODE -ne 0) { throw "electron-builder failed" }

$releaseDir = Join-Path $desktopRoot "release"
Write-Host ""
Write-Host "Build complete. Artifacts:" -ForegroundColor Green
Get-ChildItem $releaseDir -File | ForEach-Object {
    Write-Host ("  {0}  ({1:N1} MB)" -f $_.FullName, ($_.Length / 1MB))
}
Write-Host ""
Write-Host "Install the Setup .exe, then start Docker backend with:" -ForegroundColor Yellow
Write-Host "  cd D:\Dev\MediaForge"
Write-Host "  .\Start-MediaForge.ps1   # or Start-Dev.ps1 without -Desktop if using installed app"
