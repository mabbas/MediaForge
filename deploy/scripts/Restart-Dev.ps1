<#
.SYNOPSIS
    Restart selected MediaForge local development resources.
.PARAMETER Target
    One of: All, Api, Worker, Desktop, Web, Infra
#>
[CmdletBinding()]
param(
    [ValidateSet("All", "Api", "Worker", "Desktop", "Web", "Infra")]
    [string]$Target = "All",
    [switch]$SkipBuild
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

. "$PSScriptRoot\DevCommon.ps1"
$paths = Get-MediaForgePaths
$envMap = Import-MediaForgeEnv -EnvPath $paths.EnvPath -RequireExists

Write-Host "=== MediaForge Restart-Dev ($Target) ===" -ForegroundColor Cyan

switch ($Target) {
    "All" {
        & "$PSScriptRoot\Stop-Dev.ps1"
        $argsList = @()
        if ($SkipBuild) { $argsList += "-SkipBuild" }
        & "$PSScriptRoot\Start-Dev.ps1" @argsList
    }
    "Infra" {
        Invoke-MediaForgeCompose -DeployDir $paths.DeployDir -ComposeArgs @("restart", "postgres", "redis", "mailpit", "pgadmin") | Out-Null
    }
    "Api" {
        $args = @("--profile", "api", "up", "-d")
        if (-not $SkipBuild) { $args += "--build" }
        $args += "api"
        Invoke-MediaForgeCompose -DeployDir $paths.DeployDir -ComposeArgs $args | Out-Null
    }
    "Worker" {
        Invoke-MediaForgeCompose -DeployDir $paths.DeployDir -ComposeArgs @("--profile", "workers", "up", "-d", "worker") | Out-Null
    }
    "Desktop" {
        Stop-OwnedProcess -PidDir $paths.PidDir -Name "desktop" | Out-Null
        & "$PSScriptRoot\Start-Dev.ps1" -Desktop -NoApi -SkipBuild
    }
    "Web" {
        Stop-OwnedProcess -PidDir $paths.PidDir -Name "web" | Out-Null
        & "$PSScriptRoot\Start-Dev.ps1" -Web -NoApi -SkipBuild
    }
}

Write-Host "Restart complete for target: $Target" -ForegroundColor Green
