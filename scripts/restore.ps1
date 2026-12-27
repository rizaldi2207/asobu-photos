# Restore a restic snapshot made by backup.ps1 or backup.sh into empty volumes.
# Refuses to touch a volume that already holds data. Does not start the stack.
# Usage: .\scripts\restore.ps1 [-Snapshot latest] [-Repository D:\Backup\asobu-photos-restic]
param(
    [string]$Snapshot = 'latest',
    [string]$Repository = 'D:\Backup\asobu-photos-restic'
)
$ErrorActionPreference = 'Stop'
function Assert-Ok($what) { if ($LASTEXITCODE -ne 0) { throw "$what failed (exit $LASTEXITCODE)" } }

$Repository = (Resolve-Path $Repository).ProviderPath
if (-not (Test-Path (Join-Path $Repository 'config'))) { throw "$Repository is not a restic repository" }
$restic = 'compose', 'run', '--rm', '-T', '-v', "${Repository}:/repo", 'restic'
Push-Location (Split-Path $PSScriptRoot -Parent)
try {
    $config = docker compose --profile backup config
    Assert-Ok 'docker compose config (is .env present?)'
    $project = ($config | Where-Object { $_ -match '^name: ' }) -replace '^name: ', ''
    if ($config -match 'RESTIC_PASSWORD: ""') { throw 'RESTIC_PASSWORD is not set in .env' }

    # Compose creates the volumes here if they do not exist yet.
    foreach ($v in 'pgdata', 'rustfsdata') {
        $n = docker compose run --rm -T --entrypoint sh restic -c "ls -A /data/$v | wc -l"
        Assert-Ok "Inspecting ${project}_$v"
        if ([int]$n -ne 0) { throw "REFUSED: volume ${project}_$v already holds data" }
    }

    docker @restic snapshots $Snapshot
    Assert-Ok "Finding snapshot $Snapshot"
    Write-Host "Restoring into project $project ..."
    docker @restic restore "${Snapshot}:/data" --target /data --verify
    if ($LASTEXITCODE -ne 0) {
        throw "Restore FAILED. If the volumes were partly filled, remove them before retrying: docker volume rm ${project}_pgdata ${project}_rustfsdata"
    }
    Write-Host "Restored into project $project. Next: docker compose up -d --build db rustfs backend frontend, then .\scripts\verify.ps1"
} finally { Pop-Location }
