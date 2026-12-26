#!/bin/sh
# Restore a backup made by backup.sh or backup.ps1 into empty volumes.
# Refuses to touch a volume that already holds data. Does not start the stack.
# Usage: scripts/restore.sh <backup-directory>
set -eu
[ $# -eq 1 ] || { echo "Usage: $0 <backup-directory>" >&2; exit 2; }
src=$(cd "$1" && pwd)
cd "$(dirname "$0")/.."

image=postgres:16-alpine
project=$(docker compose config | sed -n 's/^name: //p')
[ -n "$project" ] || { echo "Could not read the compose project name (is .env present?)" >&2; exit 1; }
for f in pgdata.tar rustfsdata.tar SHA256SUMS; do
  [ -f "$src/$f" ] || { echo "$src/$f not found" >&2; exit 1; }
done

for v in pgdata rustfsdata; do
  vol="${project}_$v"
  if docker volume inspect "$vol" >/dev/null 2>&1; then
    n=$(docker run --rm -v "$vol:/d:ro" "$image" sh -c 'ls -A /d | wc -l')
    [ "$n" -eq 0 ] || { echo "REFUSED: volume $vol already holds data" >&2; exit 1; }
  fi
done

echo "Checking checksums ..."
docker run --rm -v "$src:/b:ro" "$image" sh -c 'cd /b && sha256sum -c SHA256SUMS'

for v in pgdata rustfsdata; do
  vol="${project}_$v"
  owner=70:70
  [ "$v" = rustfsdata ] && owner=10001:10001
  echo "Restoring $vol ..."
  docker volume create --label "com.docker.compose.project=$project" \
    --label "com.docker.compose.volume=$v" "$vol" >/dev/null
  docker run --rm -v "$vol:/d" -v "$src:/b:ro" "$image" \
    sh -c "tar xf /b/$v.tar -C /d && chown -R $owner /d" ||
    { echo "Restore of $vol FAILED and left it incomplete. Remove it before retrying: docker volume rm $vol" >&2; exit 1; }
done
echo "Restored into project $project. Next: docker compose up -d --build db rustfs backend frontend, then scripts/verify.sh"
