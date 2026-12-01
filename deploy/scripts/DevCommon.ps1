<#
.SYNOPSIS
    Shared helpers for MediaForge local development lifecycle scripts.
.NOTES
    Dot-source only. Never prints secret values.
#>

Set-StrictMode -Version Latest

function Get-MediaForgePaths {
    $scriptDir = $PSScriptRoot
    $deployDir = Split-Path -Parent $scriptDir
    $repoRoot = Split-Path -Parent $deployDir
    [PSCustomObject]@{
        ScriptDir = $scriptDir
        DeployDir = $deployDir
        RepoRoot  = $repoRoot
        EnvPath   = Join-Path $deployDir ".env"
        EnvExamplePath = Join-Path $deployDir ".env.example"
        ComposeFile = Join-Path $deployDir "docker-compose.yml"
        PidDir = Join-Path $deployDir ".dev-pids"
    }
}

function Import-MediaForgeEnv {
    param(
        [Parameter(Mandatory = $true)][string]$EnvPath,
        [switch]$RequireExists
    )
    if (-not (Test-Path $EnvPath)) {
        if ($RequireExists) {
            throw "Missing environment file: $EnvPath. Run Initialize-Dev.ps1 first."
        }
        return @{}
    }

    $map = @{}
    Get-Content -LiteralPath $EnvPath | ForEach-Object {
        $line = $_.Trim()
        if (-not $line -or $line.StartsWith("#") -or -not $line.Contains("=")) {
            return
        }
        $parts = $line.Split("=", 2)
        $key = $parts[0].Trim()
        $value = if ($parts.Count -gt 1) { $parts[1].Trim() } else { "" }
        $map[$key] = $value
        [System.Environment]::SetEnvironmentVariable($key, $value, "Process")
    }
    return $map
}

function Get-EnvMapValue {
    param(
        [hashtable]$Map,
        [string]$Key,
        [string]$Default = ""
    )
    if ($Map.ContainsKey($Key) -and -not [string]::IsNullOrWhiteSpace($Map[$Key])) {
        return $Map[$Key]
    }
    return $Default
}

function Test-PlaceholderSecret {
    param([string]$Value)
    if ([string]::IsNullOrWhiteSpace($Value)) { return $true }
    $lower = $Value.ToLowerInvariant()
    return (
        $lower -match 'your_secure_' -or
        $lower -match 'change.?me' -or
        $lower -match 'placeholder' -or
        $lower -match 'example' -or
        $Value -eq 'password' -or
        $Value -eq 'secret'
    )
}

function New-MediaForgeSecureSecret {
    param([int]$Length = 48)
    # URL/Compose-safe alphabet (no $ ` " ' \ & | ; spaces)
    $chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_.~"
    $bytes = New-Object byte[] $Length
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $rng.GetBytes($bytes)
    } finally {
        $rng.Dispose()
    }
    $result = New-Object char[] $Length
    for ($i = 0; $i -lt $Length; $i++) {
        $result[$i] = $chars[$bytes[$i] % $chars.Length]
    }
    return -join $result
}

function ConvertTo-UrlEncodedCredential {
    param([Parameter(Mandatory = $true)][string]$Value)
    return [System.Uri]::EscapeDataString($Value)
}

function Get-MediaForgePreferredPorts {
    param([hashtable]$EnvMap)
    return [ordered]@{
        API_PORT          = [int](Get-EnvMapValue $EnvMap "API_PORT" "58000")
        POSTGRES_PORT     = [int](Get-EnvMapValue $EnvMap "POSTGRES_PORT" "55432")
        REDIS_PORT        = [int](Get-EnvMapValue $EnvMap "REDIS_PORT" "26379")
        MAILPIT_SMTP_PORT = [int](Get-EnvMapValue $EnvMap "MAILPIT_SMTP_PORT" "51025")
        MAILPIT_WEB_PORT  = [int](Get-EnvMapValue $EnvMap "MAILPIT_WEB_PORT" (Get-EnvMapValue $EnvMap "MAILPIT_UI_PORT" "58025"))
        PGADMIN_PORT      = [int](Get-EnvMapValue $EnvMap "PGADMIN_PORT" "58080")
        WEB_PORT          = [int](Get-EnvMapValue $EnvMap "WEB_PORT" "3002")
        VITE_PORT         = [int](Get-EnvMapValue $EnvMap "VITE_PORT" "5173")
    }
}

function Get-WindowsExcludedTcpRanges {
    $ranges = @()
    $output = netsh interface ipv4 show excludedportrange protocol=tcp 2>$null
    foreach ($line in $output) {
        if ($line -match '^\s*(\d+)\s+(\d+)') {
            $ranges += [PSCustomObject]@{
                Start = [int]$matches[1]
                End   = [int]$matches[2]
            }
        }
    }
    return $ranges
}

function Test-PortInExcludedRange {
    param([int]$Port, $Ranges)
    foreach ($r in $Ranges) {
        if ($Port -ge $r.Start -and $Port -le $r.End) {
            return $r
        }
    }
    return $null
}

function Get-PortListener {
    param([int]$Port)
    try {
        return Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue |
            Select-Object -First 1 LocalAddress, LocalPort, OwningProcess
    } catch {
        return $null
    }
}

function Get-DockerPublishedPorts {
    $ports = @{}
    $lines = docker ps --format "{{.Names}}|{{.Ports}}" 2>$null
    foreach ($line in $lines) {
        if (-not $line) { continue }
        $parts = $line.Split("|", 2)
        $name = $parts[0]
        $mapping = if ($parts.Count -gt 1) { $parts[1] } else { "" }
        [regex]::Matches($mapping, '(?:127\.0\.0\.1|0\.0\.0\.0|\[::\]):(\d+)->') | ForEach-Object {
            $p = [int]$_.Groups[1].Value
            if (-not $ports.ContainsKey($p)) {
                $ports[$p] = New-Object System.Collections.Generic.List[string]
            }
            $ports[$p].Add($name) | Out-Null
        }
    }
    return $ports
}

function Test-MediaForgePortAvailability {
    param(
        [hashtable]$EnvMap,
        [string[]]$OwnedContainerNameHints = @("mediaforge-", "postgres", "redis", "mailpit", "pgadmin")
    )

    $preferred = Get-MediaForgePreferredPorts -EnvMap $EnvMap
    $excluded = Get-WindowsExcludedTcpRanges
    $dockerPorts = Get-DockerPublishedPorts
    $issues = New-Object System.Collections.Generic.List[object]

    foreach ($entry in $preferred.GetEnumerator()) {
        $name = $entry.Key
        $port = [int]$entry.Value
        $ex = Test-PortInExcludedRange -Port $port -Ranges $excluded
        if ($ex) {
            $issues.Add([PSCustomObject]@{
                Port = $port
                Variable = $name
                Kind = "WindowsExcludedRange"
                Detail = "Port $port falls in Windows excluded range $($ex.Start)-$($ex.End). Set $name to a free port outside that range."
            }) | Out-Null
            continue
        }

        if ($dockerPorts.ContainsKey($port)) {
            $owners = @($dockerPorts[$port])
            $foreign = @($owners | Where-Object {
                $owner = $_
                -not (@($OwnedContainerNameHints) | Where-Object { $owner -like "$_*" -or $owner -eq $_ })
            })
            if (@($foreign).Count -gt 0) {
                $issues.Add([PSCustomObject]@{
                    Port = $port
                    Variable = $name
                    Kind = "DockerConflict"
                    Detail = "Port $port is published by non-MediaForge container(s): $($foreign -join ', '). Change $name in deploy/.env."
                }) | Out-Null
            }
        }

        $listener = Get-PortListener -Port $port
        if ($listener -and $dockerPorts.ContainsKey($port) -eq $false) {
            $procName = $null
            try { $procName = (Get-Process -Id $listener.OwningProcess -ErrorAction SilentlyContinue).ProcessName } catch {}
            $issues.Add([PSCustomObject]@{
                Port = $port
                Variable = $name
                Kind = "HostListener"
                Detail = "Port $port is listened by PID $($listener.OwningProcess) ($procName) at $($listener.LocalAddress). Free the port or change $name."
            }) | Out-Null
        }
    }

    return $issues
}

function Invoke-MediaForgeCompose {
    param(
        [Parameter(Mandatory = $true)][string]$DeployDir,
        [Parameter(Mandatory = $true)][string[]]$ComposeArgs,
        [switch]$Quiet
    )
    Push-Location $DeployDir
    $prevEap = $ErrorActionPreference
    try {
        # Docker Compose writes informational warnings to stderr. With
        # ErrorActionPreference=Stop, native stderr becomes terminating.
        $ErrorActionPreference = "Continue"
        if ($Quiet) {
            & docker compose --project-name mediaforge @ComposeArgs 1>$null 2>$null
        } else {
            $output = & docker compose --project-name mediaforge @ComposeArgs 2>&1
            foreach ($line in @($output)) {
                Write-Host "$line"
            }
        }
        return [int]$LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevEap
        Pop-Location
    }
}

function Wait-HttpOk {
    param(
        [Parameter(Mandatory = $true)][string]$Url,
        [int]$TimeoutSeconds = 90,
        [int]$IntervalSeconds = 3
    )
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    $lastError = $null
    while ((Get-Date) -lt $deadline) {
        try {
            $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 5 -ErrorAction Stop
            if ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 300) {
                return $true
            }
            $lastError = "HTTP $($resp.StatusCode)"
        } catch {
            $lastError = $_.Exception.Message
        }
        Start-Sleep -Seconds $IntervalSeconds
    }
    throw "Timed out waiting for $Url. Last error: $lastError"
}

function Ensure-PidDirectory {
    param([string]$PidDir)
    if (-not (Test-Path $PidDir)) {
        New-Item -ItemType Directory -Path $PidDir -Force | Out-Null
    }
}

function Save-OwnedProcess {
    param(
        [string]$PidDir,
        [string]$Name,
        [int]$ProcessId
    )
    Ensure-PidDirectory -PidDir $PidDir
    $path = Join-Path $PidDir "$Name.pid"
    Set-Content -LiteralPath $path -Value $ProcessId -Encoding ascii
}

function Stop-OwnedProcess {
    param(
        [string]$PidDir,
        [string]$Name
    )
    $path = Join-Path $PidDir "$Name.pid"
    if (-not (Test-Path $path)) {
        return $false
    }
    $raw = (Get-Content -LiteralPath $path -ErrorAction SilentlyContinue | Select-Object -First 1)
    Remove-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue
    $procId = 0
    if (-not [int]::TryParse("$raw", [ref]$procId) -or $procId -le 0) {
        return $false
    }
    $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
    if (-not $proc) {
        return $false
    }
    # Only stop if this looks like a Node/Electron child we started.
    if ($proc.ProcessName -notmatch '^(node|electron|cmd|powershell|pwsh)$') {
        Write-Warning "Refusing to stop PID $procId ($($proc.ProcessName)); ownership unclear."
        return $false
    }
    try {
        Stop-Process -Id $procId -Force -ErrorAction Stop
        return $true
    } catch {
        Write-Warning "Failed to stop owned process $Name (PID $procId): $_"
        return $false
    }
}

function Write-SanitizedEnvSummary {
    param([hashtable]$Map)
    $keys = @(
        "COMPOSE_PROJECT_NAME", "POSTGRES_PORT", "POSTGRES_DB", "POSTGRES_USER",
        "GID_DB_USER", "GID_DB_SCHEMA", "GID_APP_USER",
        "REDIS_PORT", "MAILPIT_SMTP_PORT", "MAILPIT_WEB_PORT",
        "PGADMIN_PORT", "PGADMIN_DEFAULT_EMAIL", "API_PORT", "WEB_PORT", "VITE_PORT"
    )
    foreach ($k in $keys) {
        if ($Map.ContainsKey($k) -and -not [string]::IsNullOrWhiteSpace($Map[$k])) {
            Write-Host ("  {0}={1}" -f $k, $Map[$k])
        }
    }
    $secretKeys = @(
        "POSTGRES_PASSWORD", "GID_DB_PASSWORD", "GID_APP_PASSWORD",
        "PGADMIN_DEFAULT_PASSWORD", "GID_JWT_SECRET_KEY"
    )
    foreach ($k in $secretKeys) {
        if ($Map.ContainsKey($k) -and -not [string]::IsNullOrWhiteSpace($Map[$k])) {
            Write-Host ("  {0}=<set length={1}>" -f $k, $Map[$k].Length)
        } else {
            Write-Host ("  {0}=<missing>" -f $k) -ForegroundColor Yellow
        }
    }
}
