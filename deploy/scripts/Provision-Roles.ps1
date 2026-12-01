<#
.SYNOPSIS
    Provisions or reconciles database roles for MediaForge (GrabItDown).
.DESCRIPTION
    Reconciles the migration role (gid_user) and runtime role (gid_app).
    Enforces least-privilege permissions:
      - gid_user: Schema owner with full DDL permissions for Alembic migrations.
      - gid_app:  Runtime application user with SELECT, INSERT, UPDATE, DELETE only.
                  Zero DDL privileges (cannot CREATE, ALTER, or DROP tables).
.EXAMPLE
    .\Provision-Roles.ps1
#>
[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

. "$PSScriptRoot\DevCommon.ps1"
$paths = Get-MediaForgePaths
Import-MediaForgeEnv -EnvPath $paths.EnvPath -RequireExists | Out-Null

Write-Host "=== MediaForge Role Provisioning Utility ===" -ForegroundColor Cyan

$DbName = Get-EnvMapValue (@{}) "POSTGRES_DB" "grabitdown"
if ($env:POSTGRES_DB) { $DbName = $env:POSTGRES_DB }

$SuperUser = if ($env:POSTGRES_USER) { $env:POSTGRES_USER } else { "postgres" }
$MigratorUser = if ($env:GID_DB_USER) { $env:GID_DB_USER } else { "gid_user" }
$AppUser = if ($env:GID_APP_USER) { $env:GID_APP_USER } else { "gid_app" }
$AppPass = $env:GID_APP_PASSWORD
$MigratorPass = $env:GID_DB_PASSWORD
$Schema = if ($env:GID_DB_SCHEMA) { $env:GID_DB_SCHEMA } else { "gid" }

if ([string]::IsNullOrWhiteSpace($AppPass)) {
    throw "GID_APP_PASSWORD is not set in $($paths.EnvPath)"
}
if ([string]::IsNullOrWhiteSpace($MigratorPass)) {
    throw "GID_DB_PASSWORD is not set in $($paths.EnvPath)"
}

Write-Host "Target Database:    $DbName"
Write-Host "Migration Role:     $MigratorUser (DDL / Owner)"
Write-Host "Runtime Role:       $AppUser (DML Only)"
Write-Host "Application Schema: $Schema"

# Escape single quotes for SQL literal
$AppPassSql = $AppPass.Replace("'", "''")
$MigPassSql = $MigratorPass.Replace("'", "''")

$Sql = @"
DO `$do`$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = '$MigratorUser') THEN
        CREATE ROLE "$MigratorUser" WITH LOGIN PASSWORD '$MigPassSql' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
    ELSE
        ALTER ROLE "$MigratorUser" WITH PASSWORD '$MigPassSql' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
    END IF;

    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = '$AppUser') THEN
        CREATE ROLE "$AppUser" WITH LOGIN PASSWORD '$AppPassSql' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
    ELSE
        ALTER ROLE "$AppUser" WITH PASSWORD '$AppPassSql' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
    END IF;
END
`$do`$;

GRANT CONNECT, TEMPORARY ON DATABASE "$DbName" TO "$MigratorUser";
CREATE SCHEMA IF NOT EXISTS "$Schema" AUTHORIZATION "$MigratorUser";
GRANT USAGE, CREATE ON SCHEMA "$Schema" TO "$MigratorUser";
ALTER ROLE "$MigratorUser" SET search_path TO "$Schema", public;

REVOKE ALL ON DATABASE "$DbName" FROM "$AppUser";
GRANT CONNECT, TEMPORARY ON DATABASE "$DbName" TO "$AppUser";

REVOKE ALL ON SCHEMA public FROM "$AppUser";
GRANT USAGE ON SCHEMA "$Schema" TO "$AppUser";
REVOKE CREATE ON SCHEMA "$Schema" FROM "$AppUser";

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "$Schema" TO "$AppUser";
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA "$Schema" TO "$AppUser";

ALTER DEFAULT PRIVILEGES FOR ROLE "$MigratorUser" IN SCHEMA "$Schema"
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO "$AppUser";
ALTER DEFAULT PRIVILEGES FOR ROLE "$MigratorUser" IN SCHEMA "$Schema"
    GRANT USAGE, SELECT ON SEQUENCES TO "$AppUser";

ALTER ROLE "$AppUser" SET search_path TO "$Schema", public;
"@

$Sql | docker compose --project-name mediaforge -f $paths.ComposeFile exec -T postgres psql -U $SuperUser -d $DbName
if ($LASTEXITCODE -ne 0) {
    throw "Failed to provision roles in PostgreSQL."
}

Write-Host "SUCCESS: Roles successfully provisioned and reconciled." -ForegroundColor Green
