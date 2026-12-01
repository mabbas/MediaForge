<#
.SYNOPSIS
    Safely provisions or updates a password for an existing authorized local test user.

.DESCRIPTION
    Uses Argon2id password hashing via python -m api.services.manage_user.
    Passwords are passed via --password-stdin (never via --password CLI args).
    Never exposes passwords in logs. Operates using the configured runtime role.

.PARAMETER Email
    Email of the authorized test user (e.g. system@grabitdown.local).

.PARAMETER Tenant
    Tenant slug (default: default).

.EXAMPLE
    .\deploy\scripts\Set-UserPassword.ps1 -Email "system@grabitdown.local"
#>

[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$Email,

    [Parameter(Mandatory = $false)]
    [string]$Tenant = "default"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

. "$PSScriptRoot\DevCommon.ps1"
$paths = Get-MediaForgePaths
Import-MediaForgeEnv -EnvPath $paths.EnvPath -RequireExists | Out-Null

$RepoRoot = $paths.RepoRoot
Push-Location $RepoRoot

try {
    $SecurePass = Read-Host -Prompt "Enter password for $Email" -AsSecureString
    $BSTR = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($SecurePass)
    $Password = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($BSTR)
    [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($BSTR)

    $SecureConfirm = Read-Host -Prompt "Confirm password" -AsSecureString
    $BSTR2 = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($SecureConfirm)
    $Confirm = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($BSTR2)
    [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($BSTR2)

    if ($Password -ne $Confirm) {
        throw "Passwords do not match."
    }

    # Prefer stdin so the password never appears in process command-line arguments.
    $Password | python -m api.services.manage_user set-password --email $Email --tenant $Tenant --password-stdin
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to update password for $Email"
    }
    Write-Host "Password updated for $Email (tenant=$Tenant)." -ForegroundColor Green
}
finally {
    $Password = $null
    $Confirm = $null
    Pop-Location
}
