# Check that every photo in the database exists in RustFS.
# Usage: .\scripts\verify.ps1 [-Deep]     (-Deep also reads every object)
param([switch]$Deep)
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path $PSScriptRoot -Parent)
try {
    $d = if ($Deep) { '1' } else { '0' }
    Get-Content -Raw scripts/verify.mjs |
        docker compose exec -T -e "DEEP=$d" backend node --input-type=module -
    $code = $LASTEXITCODE
} finally { Pop-Location }
exit $code
