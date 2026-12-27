# Back up the pgdata and rustfsdata volumes into one restic snapshot.
# Only new data is stored, but every snapshot restores as a full copy.
# The stack is stopped while the volumes are read, then started again.
# Usage: .\scripts\backup.ps1 [-Repository D:\Backup\asobu-photos-restic] [-Prune]
#   -Prune also deletes old snapshots: keeps 7 daily, 4 weekly and 6 monthly.
param(
    [string]$Repository = 'D:\Backup\asobu-photos-restic',
    [switch]$Prune
)
$ErrorActionPreference = 'Stop'
function Assert-Ok($what) { if ($LASTEXITCODE -ne 0) { throw "$what failed (exit $LASTEXITCODE)" } }

New-Item -ItemType Directory -Force $Repository | Out-Null
$Repository = (Resolve-Path $Repository).ProviderPath
$restic = 'compose', 'run', '--rm', '-T', '-v', "${Repository}:/repo", 'restic'
Push-Location (Split-Path $PSScriptRoot -Parent)
try {
    $config = docker compose --profile backup config
    Assert-Ok 'docker compose config (is .env present?)'
    $project = ($config | Where-Object { $_ -match '^name: ' }) -replace '^name: ', ''
    if ($config -match 'RESTIC_PASSWORD: ""') { throw 'RESTIC_PASSWORD is not set in .env' }
    $volumes = @(docker volume ls -q)
    foreach ($v in 'pgdata', 'rustfsdata') {
        if ($volumes -notcontains "${project}_$v") { throw "Volume ${project}_$v does not exist" }
    }

    # Before stopping anything: create the repository, or prove the password opens it.
    if (Test-Path (Join-Path $Repository 'config')) {
        docker @restic cat config | Out-Null
        Assert-Ok 'Opening the repository'
    } elseif (Get-ChildItem -Force $Repository) {
        throw "$Repository is not empty and not a restic repository"
    } else {
        Write-Host "Creating a new repository in $Repository ..."
        docker @restic init
        Assert-Ok 'restic init'
        if (-not (Test-Path (Join-Path $Repository 'config'))) { throw "Docker did not write to $Repository on this machine" }
    }

    $running = @(docker compose ps --services --status running)
    Assert-Ok 'docker compose ps'
    try {
        Write-Host "Stopping $project ..."
        docker compose stop
        Assert-Ok 'docker compose stop'
        foreach ($v in 'pgdata', 'rustfsdata') {
            if (docker ps -q --filter "volume=${project}_$v") {
                throw "Volume ${project}_$v is still used by a running container"
            }
        }
        docker @restic backup --host $project /data/pgdata /data/rustfsdata
        Assert-Ok 'restic backup'
    } finally {
        if ($running.Count -gt 0) {
            Write-Host "Starting: $running"
            docker compose start @running
            if ($LASTEXITCODE -ne 0) { Write-Warning 'Could not start the stack again; run: docker compose start' }
        }
    }

    if ($Prune) {
        Write-Host 'Deleting old snapshots ...'
        docker @restic forget --host $project --keep-daily 7 --keep-weekly 4 --keep-monthly 6 --prune
        Assert-Ok 'restic forget'
    }
    Write-Host 'Checking the repository ...'
    docker @restic check
    Assert-Ok 'restic check'
    docker @restic snapshots
    Write-Host "Backup finished: $Repository"
    Write-Host 'NOT included: .env. Keep a copy of it, above all RESTIC_PASSWORD, in a safe place, e.g. a password manager.'
} finally { Pop-Location }
