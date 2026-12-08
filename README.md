# Asobu Photos 📸

A containerized web photo gallery with **upload**, **download**, and **share-link** features.
Browse **All Photos**, organize into **Albums** (with thumbnails), and curate **Favorites** —
all wrapped in a dark, cinematic, glassmorphism UI with rich animation.

## Stack

| Layer     | Tech                                   |
| --------- | -------------------------------------- |
| Frontend  | React + Vite, framer-motion, nginx     |
| Backend   | Node.js + Express                      |
| Blobs     | RustFS (S3-compatible object storage)  |
| Metadata  | PostgreSQL                             |
| Orchestration | Docker Compose                     |

Image bytes are streamed through the backend, so storage credentials never reach the browser.

> **Why RustFS?** The project originally used MinIO, but `minio/minio` and `minio/mc` are no
> longer published on Docker Hub. RustFS is a drop-in S3-compatible replacement. The backend
> still uses the `minio` npm client, and the env vars keep their `MINIO_*` names.

## Quick start

```bash
cp .env.example .env      # then set MINIO_ROOT_PASSWORD (required)
docker compose up -d --build
```

Then open:

- **App:** http://localhost:8080
- **Backend health:** http://localhost:3000/api/health
- **RustFS console:** http://localhost:9001 (login with `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD`)

Generate a strong password for `MINIO_ROOT_PASSWORD` (e.g. `openssl rand -base64 24`). It becomes
the RustFS root secret key. Storage ports are bound to `127.0.0.1` only.

### Port already in use?

If `8080`, `3000`, `9000`, or `9001` are taken by another app, override them in `.env`
(and set `PUBLIC_BASE_URL` to match the frontend port so share links work):

```bash
FRONTEND_PORT=8090
BACKEND_PORT=3010
MINIO_API_PORT=9010        # RustFS S3 API
MINIO_CONSOLE_PORT=9011    # RustFS web console
PUBLIC_BASE_URL=http://localhost:8090
```

## Features

- **Upload** — drag & drop multiple images; thumbnails generated server-side.
- **Download** — original file streamed with a proper filename.
- **Share links** — generate an unguessable `/share/<token>` URL for a single photo,
  an album, or the whole gallery. Recipients get a read-only view and can download.
- **All Photos** — animated masonry grid.
- **Albums** — create albums, add photos, browse by album thumbnail.
- **Favorites** — heart any photo; view your curated set.

## Services

| Service        | Port  | Purpose                                  |
| -------------- | ----- | ---------------------------------------- |
| `frontend`     | 8080  | React SPA via nginx, proxies `/api`      |
| `backend`      | 3000  | Express REST API                         |
| `db`           | —     | PostgreSQL (metadata)                    |
| `rustfs`       | 9000/9001 | Object storage (API / console), `rustfs/rustfs:1.0.7` |

## Development notes

- Schema is created idempotently on backend startup (`backend/src/db/schema.sql`).
- The storage bucket (`MINIO_BUCKET`, default `photos`) is created by the backend on startup.
- Configuration is via environment variables (see `.env.example`).

## Migrating from an existing MinIO install

Older checkouts stored blobs in a `minio` service with a `miniodata` volume. RustFS cannot read
that volume directly, so copy the objects over once.

1. Stop uploads: `docker compose stop backend frontend`.
2. Back up the old volume:
   ```bash
   docker run --rm -v asobuphotos_miniodata:/data:ro -v "$PWD:/backup" alpine \
     tar czf /backup/miniodata-backup.tgz -C /data .
   ```
3. Start `rustfs` (`docker compose up -d rustfs`) and, next to it, a temporary MinIO on the old
   volume. This needs a `minio/minio` image you still have cached locally, or a fork such as
   `pgsty/minio`:
   ```bash
   docker run -d --name minio-old --network asobuphotos_default --network-alias minio \
     --env-file .env -v asobuphotos_miniodata:/data minio/minio server /data
   ```
   Then mirror the bucket with an S3 client (`mc` or `rclone`), e.g. a cached `minio/mc` image:
   ```bash
   docker run --rm --network asobuphotos_default --env-file .env --entrypoint sh minio/mc -c '
     U=${MINIO_ROOT_USER:-minioadmin}; B=${MINIO_BUCKET:-photos}
     mc alias set old http://minio:9000  $U $MINIO_ROOT_PASSWORD &&
     mc alias set new http://rustfs:9000 $U $MINIO_ROOT_PASSWORD &&
     mc mb --ignore-existing new/$B && mc mirror --preserve old/$B new/$B &&
     mc diff old/$B new/$B'
   ```
   An empty `mc diff` means both buckets match. Afterwards: `docker rm -f minio-old`.
4. Bring the stack up with the current `docker-compose.yml`, which points the backend at
   `rustfs`, using `docker compose up -d --remove-orphans`.
5. Once everything checks out, remove the old volume: `docker volume rm asobuphotos_miniodata`.

`docker compose down -v` deletes `pgdata` and `rustfsdata` but not the old `miniodata` volume.
