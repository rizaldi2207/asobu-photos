# Back up the pgdata and rustfsdata volumes as one consistent pair.
# The stack is stopped while the archives are written, then started again.
# Usage: .\scripts\backup.ps1 [-Destination D:\Backup\asobu-photos]
param([string]$Destination = 'D:\Backup\asobu-photos')
$ErrorActionPreference = 'Stop'
$image = 'postgres:16-alpine'
function Assert-Ok($what) { if ($LASTEXITCODE -ne 0) { throw "$what failed (exit $LASTEXITCODE)" } }

New-Item -ItemType Directory -Force $Destination | Out-Null
$Destination = (Resolve-Path $Destination).ProviderPath
Push-Location (Split-Path $PSScriptRoot -Parent)
try {
    $config = docker compose config
    Assert-Ok 'docker compose config (is .env present?)'
    $project = ($config | Where-Object { $_ -match '^name: ' }) -replace '^name: ', ''
    $volumes = @(docker volume ls -q)
    foreach ($v in 'pgdata', 'rustfsdata') {
        if ($volumes -notcontains "${project}_$v") { throw "Volume ${project}_$v does not exist" }
    }

    $final = Join-Path $Destination (Get-Date -Format 'yyyyMMdd-HHmmss')
    $tmp = "$final.partial"
    New-Item -ItemType Directory $tmp | Out-Null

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
        foreach ($v in 'pgdata', 'rustfsdata') {
            Write-Host "Archiving ${project}_$v ..."
            docker run --rm -v "${project}_${v}:/d:ro" -v "${tmp}:/b" $image tar cf "/b/$v.tar" -C /d .
            Assert-Ok "Archiving $v"
        }
    } finally {
        if ($running.Count -gt 0) {
            Write-Host "Starting: $running"
            docker compose start @running
            if ($LASTEXITCODE -ne 0) { Write-Warning 'Could not start the stack again; run: docker compose start' }
        }
    }

    Write-Host 'Writing checksums ...'
    docker run --rm -v "${tmp}:/b" $image sh -c 'cd /b && sha256sum pgdata.tar rustfsdata.tar > SHA256SUMS'
    Assert-Ok 'Checksum'
    Copy-Item docker-compose.yml $tmp
    Rename-Item $tmp $final
    Write-Host "Backup finished: $final"
    Write-Host 'NOT included: .env (it holds secrets). Keep a copy of it in a safe place, e.g. a password manager.'
} finally { Pop-Location }
