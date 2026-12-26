#!/bin/sh
# Check that every photo in the database exists in RustFS.
# Usage: scripts/verify.sh [--deep]     (--deep also reads every object)
set -eu
cd "$(dirname "$0")/.."
deep=0
[ "${1:-}" = "--deep" ] && deep=1
docker compose exec -T -e "DEEP=$deep" backend node --input-type=module - < scripts/verify.mjs
