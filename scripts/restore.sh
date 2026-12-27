#!/bin/sh
# Restore a restic snapshot made by backup.sh or backup.ps1 into empty volumes.
# Refuses to touch a volume that already holds data. Does not start the stack.
# Usage: scripts/restore.sh [snapshot] [repository]
#   (default: latest, ~/backup/asobu-photos-restic)
set -eu
snapshot="${1:-latest}"
case "$snapshot" in -*) echo "Usage: $0 [snapshot] [repository]" >&2; exit 2 ;; esac
repo=$(cd "${2:-$HOME/backup/asobu-photos-restic}" && pwd)
cd "$(dirname "$0")/.."

[ -f "$repo/config" ] || { echo "$repo is not a restic repository" >&2; exit 1; }
config=$(docker compose --profile backup config)
project=$(echo "$config" | sed -n 's/^name: //p')
if echo "$config" | grep -q 'RESTIC_PASSWORD: ""'; then
  echo "RESTIC_PASSWORD is not set in .env" >&2; exit 1
fi
restic() { docker compose run --rm -T -v "$repo:/repo" restic "$@"; }

# Compose creates the volumes here if they do not exist yet.
for v in pgdata rustfsdata; do
  n=$(docker compose run --rm -T --entrypoint sh restic -c "ls -A /data/$v | wc -l")
  [ "$n" -eq 0 ] || { echo "REFUSED: volume ${project}_$v already holds data" >&2; exit 1; }
done

restic snapshots "$snapshot"
echo "Restoring into project $project ..."
restic restore "$snapshot:/data" --target /data --verify || {
  echo "Restore FAILED. If the volumes were partly filled, remove them before retrying:" >&2
  echo "  docker volume rm ${project}_pgdata ${project}_rustfsdata" >&2
  exit 1
}
echo "Restored into project $project. Next: docker compose up -d --build db rustfs backend frontend, then scripts/verify.sh"
