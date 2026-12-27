#!/bin/sh
# Back up the pgdata and rustfsdata volumes into one restic snapshot.
# Only new data is stored, but every snapshot restores as a full copy.
# The stack is stopped while the volumes are read, then started again.
# Usage: scripts/backup.sh [--prune] [repository]   (default: ~/backup/asobu-photos-restic)
#   --prune also deletes old snapshots: keeps 7 daily, 4 weekly and 6 monthly.
set -eu
prune=
[ "${1:-}" = "--prune" ] && { prune=1; shift; }
case "${1:-}" in -*) echo "Usage: $0 [--prune] [repository]" >&2; exit 2 ;; esac
repo="${1:-$HOME/backup/asobu-photos-restic}"
mkdir -p "$repo"
repo=$(cd "$repo" && pwd)
cd "$(dirname "$0")/.."

config=$(docker compose --profile backup config)
project=$(echo "$config" | sed -n 's/^name: //p')
if echo "$config" | grep -q 'RESTIC_PASSWORD: ""'; then
  echo "RESTIC_PASSWORD is not set in .env" >&2; exit 1
fi
for v in pgdata rustfsdata; do
  docker volume inspect "${project}_$v" >/dev/null 2>&1 ||
    { echo "Volume ${project}_$v does not exist" >&2; exit 1; }
done
restic() { docker compose run --rm -T -v "$repo:/repo" restic "$@"; }

# Before stopping anything: create the repository, or prove the password opens it.
if [ -f "$repo/config" ]; then
  restic cat config >/dev/null
elif [ -n "$(ls -A "$repo")" ]; then
  echo "$repo is not empty and not a restic repository" >&2; exit 1
else
  echo "Creating a new repository in $repo ..."
  restic init
  # Docker may resolve the path elsewhere (Git Bash, a remote Docker host).
  [ -f "$repo/config" ] || { echo "Docker did not write to $repo on this machine" >&2; exit 1; }
fi

running=$(docker compose ps --services --status running)
restart() {
  if [ -n "$running" ]; then
    echo "Starting: $(echo $running)"
    # shellcheck disable=SC2086
    docker compose start $running
    running=
  fi
}
trap restart EXIT
trap 'exit 130' INT TERM

echo "Stopping $project ..."
docker compose stop
for v in pgdata rustfsdata; do
  [ -z "$(docker ps -q --filter "volume=${project}_$v")" ] ||
    { echo "Volume ${project}_$v is still used by a running container" >&2; exit 1; }
done
restic backup --host "$project" /data/pgdata /data/rustfsdata
restart

if [ -n "$prune" ]; then
  echo "Deleting old snapshots ..."
  restic forget --host "$project" --keep-daily 7 --keep-weekly 4 --keep-monthly 6 --prune
fi
echo "Checking the repository ..."
restic check
# The container writes as root; hand the files to the user so they can be copied.
docker compose run --rm -T -v "$repo:/repo" --entrypoint chown restic -R "$(id -u):$(id -g)" /repo
restic snapshots
echo "Backup finished: $repo"
echo "NOT included: .env. Keep a copy of it, above all RESTIC_PASSWORD, in a safe place, e.g. a password manager."
