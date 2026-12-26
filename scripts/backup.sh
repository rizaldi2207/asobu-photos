#!/bin/sh
# Back up the pgdata and rustfsdata volumes as one consistent pair.
# The stack is stopped while the archives are written, then started again.
# Usage: scripts/backup.sh [destination]   (default: ~/backup/asobu-photos)
set -eu
dest="${1:-$HOME/backup/asobu-photos}"
mkdir -p "$dest"
dest=$(cd "$dest" && pwd)
cd "$(dirname "$0")/.."

image=postgres:16-alpine
project=$(docker compose config | sed -n 's/^name: //p')
[ -n "$project" ] || { echo "Could not read the compose project name (is .env present?)" >&2; exit 1; }
for v in pgdata rustfsdata; do
  docker volume inspect "${project}_$v" >/dev/null 2>&1 ||
    { echo "Volume ${project}_$v does not exist" >&2; exit 1; }
done

final="$dest/$(date +%Y%m%d-%H%M%S)"
tmp="$final.partial"
mkdir "$tmp"
chmod 700 "$tmp"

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

for v in pgdata rustfsdata; do
  echo "Archiving ${project}_$v ..."
  docker run --rm -v "${project}_$v:/d:ro" -v "$tmp:/b" "$image" \
    tar cf "/b/$v.tar" -C /d .
done
restart

echo "Writing checksums ..."
docker run --rm -v "$tmp:/b" "$image" sh -c \
  "cd /b && sha256sum pgdata.tar rustfsdata.tar > SHA256SUMS && chmod 600 * && chown $(id -u):$(id -g) *"
cp docker-compose.yml "$tmp/"
mv "$tmp" "$final"
echo "Backup finished: $final"
echo "NOT included: .env (it holds secrets). Keep a copy of it in a safe place, e.g. a password manager."
