<#
.SYNOPSIS
    Stop MediaForge desktop/web processes and Docker services (volumes kept).
#>
[CmdletBinding()]
param(
    [switch]$KeepInfra,
    [switch]$FrontendsOnly
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
$stop = Join-Path $PSScriptRoot "deploy\scripts\Stop-Dev.ps1"
if (-not (Test-Path $stop)) {
    throw "Missing $stop"
}

$params = @{}
if ($KeepInfra) { $params.KeepInfra = $true }
if ($FrontendsOnly) { $params.FrontendsOnly = $true }
& $stop @params
