# Restore a backup made by backup.ps1 or backup.sh into empty volumes.
# Refuses to touch a volume that already holds data. Does not start the stack.
# Usage: .\scripts\restore.ps1 D:\Backup\asobu-photos\<date>
param([Parameter(Mandatory = $true)][string]$BackupDir)
$ErrorActionPreference = 'Stop'
$image = 'postgres:16-alpine'
$owners = [ordered]@{ pgdata = '70:70'; rustfsdata = '10001:10001' }
function Assert-Ok($what) { if ($LASTEXITCODE -ne 0) { throw "$what failed (exit $LASTEXITCODE)" } }

$src = (Resolve-Path $BackupDir).ProviderPath
Push-Location (Split-Path $PSScriptRoot -Parent)
try {
    $config = docker compose config
    Assert-Ok 'docker compose config (is .env present?)'
    $project = ($config | Where-Object { $_ -match '^name: ' }) -replace '^name: ', ''
    foreach ($f in 'pgdata.tar', 'rustfsdata.tar', 'SHA256SUMS') {
        if (-not (Test-Path (Join-Path $src $f))) { throw "$f not found in $src" }
    }

    $volumes = @(docker volume ls -q)
    Assert-Ok 'docker volume ls'
    foreach ($v in $owners.Keys) {
        $vol = "${project}_$v"
        if ($volumes -contains $vol) {
            $n = docker run --rm -v "${vol}:/d:ro" $image sh -c 'ls -A /d | wc -l'
            Assert-Ok "Inspecting $vol"
            if ([int]$n -ne 0) { throw "REFUSED: volume $vol already holds data" }
        }
    }

    Write-Host 'Checking checksums ...'
    docker run --rm -v "${src}:/b:ro" $image sh -c 'cd /b && sha256sum -c SHA256SUMS'
    Assert-Ok 'Checksum'

    foreach ($v in $owners.Keys) {
        $vol = "${project}_$v"
        Write-Host "Restoring $vol ..."
        docker volume create --label "com.docker.compose.project=$project" --label "com.docker.compose.volume=$v" $vol | Out-Null
        Assert-Ok "Creating $vol"
        docker run --rm -v "${vol}:/d" -v "${src}:/b:ro" $image sh -c "tar xf /b/$v.tar -C /d && chown -R $($owners[$v]) /d"
        if ($LASTEXITCODE -ne 0) {
            throw "Restore of $vol FAILED and left it incomplete. Remove it before retrying: docker volume rm $vol"
        }
    }
    Write-Host "Restored into project $project. Next: docker compose up -d --build db rustfs backend frontend, then .\scripts\verify.ps1"
} finally { Pop-Location }
