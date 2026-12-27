# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

Asobu Photos is a containerized web photo/video gallery: upload, download, share-link,
albums, and favorites. It runs as four Docker Compose services — a React SPA (nginx),
an Express REST API, PostgreSQL (metadata), and RustFS (S3-compatible blob storage).

RustFS replaced MinIO in Dec 2026 because `minio/minio` and `minio/mc` were removed from
Docker Hub. The backend still uses the `minio` npm client and the `MINIO_*` env var names.
Both work against any S3-compatible server, so "MinIO" in code and env names now means RustFS.

## Commands

Everything runs through Docker Compose; there is no top-level package.json.

```bash
docker compose up -d --build     # build & start the full stack
docker compose logs -f backend   # tail backend logs
docker compose down              # stop (add -v to wipe pgdata/rustfsdata volumes)
```

- App: http://localhost:8080 · Backend health: http://localhost:3000/api/health · RustFS console: http://localhost:9001 (log in with `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD`)
- Copy `.env.example` to `.env` and set `MINIO_ROOT_PASSWORD` (required; compose refuses to start without it). It also becomes RustFS's root secret key. Backend :3000 and RustFS :9000/:9001 are published on 127.0.0.1 only. If you change `FRONTEND_PORT`, also set `PUBLIC_BASE_URL` to match or share links break.
- The `rustfs` service is pinned to an explicit version (`rustfs/rustfs:1.0.7`); bump it deliberately. There is no bucket-init container: the backend's `ensureBucket()` creates the bucket on boot.
- Backup/restore: `scripts/{backup,restore,verify}.{ps1,sh}`, documented in `docs/backup-restore.md` (Indonesian). They run restic through the profile-gated `restic` compose service and need `RESTIC_PASSWORD` in `.env`. Keep the `.ps1` and `.sh` versions and that document in sync. `pgdata` and `rustfsdata` must always be backed up and restored as a pair.

Running a service outside its container (npm scripts exist only per-service):

```bash
cd backend  && npm install && npm run dev   # node --watch src/index.js
cd frontend && npm install && npm run dev   # vite dev server on :5173, proxies /api → localhost:3000
```

There is no test suite, linter, or formatter configured in this repo.

## Tooling

Use the **typescript-lsp** plugin's LSP tools when navigating or editing the JavaScript/JSX
sources (`backend/src`, `frontend/src`). Prefer them over plain text search for code intelligence:
go-to-definition, find-references, hover/type info, and diagnostics. Check LSP diagnostics on any
`.js`/`.jsx` file you edit before considering the change complete.

## Architecture

**Blobs never touch the browser directly.** The frontend only ever calls `/api/*`.
Original files and thumbnails live in RustFS (bucket `MINIO_BUCKET`, default `photos`) under keys
`originals/<uuid>` and `thumbs/<uuid>.webp`; PostgreSQL stores only metadata (the `object_key` /
`thumb_key` pointers). Every image/video byte is streamed *through* the backend, so storage
credentials stay server-side. In production nginx proxies `/api/` to `backend:3000`;
in Vite dev the same proxy is configured in `vite.config.js`.

**Backend** (`backend/src`, ESM, Node 20):
- `index.js` — Express app, mounts routers, central error handler. On startup calls `initSchema()` then `ensureBucket()`, both of which retry until Postgres/RustFS are reachable.
- `db/pool.js` — pg Pool + `query()` helper. `initSchema()` applies `db/schema.sql` idempotently (`CREATE TABLE IF NOT EXISTS …`) on every boot — this is the migration mechanism; edit `schema.sql` to change the schema.
- `lib/storage.js` — S3 client wrapper built on the `minio` npm package, pointed at RustFS via `MINIO_ENDPOINT=rustfs` (`putObject`, `getObjectStream`, `getPartialObjectStream`, `removeObject`).
- `routes/photos.js` — upload, list, favorites, and blob streaming. Uploads use multer 2 disk storage (temp files in `os.tmpdir()`, deleted after each request; 1 GB/file, 50 files/request, 2 concurrent uploads per user). Stored mime type comes from `detectMimeType()` (sharp-detected raster formats + a video allowlist; SVG rejected), and `sendPhotoBlob()` always sends `nosniff` + a sandbox CSP. `sharp` builds a 640px webp thumbnail; for videos, `extractVideoFrame()` shells out to **ffmpeg** to grab a poster frame (falling back to a neutral placeholder). `streamBlob()` honors HTTP `Range` requests on originals so videos can seek.
- `routes/albums.js` / `routes/share.js` — albums (many-to-many via `album_photos`) and share links (opaque `crypto.randomBytes` base64url tokens, kind = `photo`|`album`|`all`, optional expiry).

**Auth** (`lib/auth.js`, `routes/auth.js`, `routes/users.js`): session cookie `asobu_session`
(HttpOnly, SameSite=Lax; opaque token, only its SHA-256 is stored in `sessions`). Cookies rather than
Bearer headers because `<img>`/`<video>` must load blob URLs directly. Passwords use Node's built-in
scrypt. `loadSession` sets `req.user`; `requireAuth` guards `/api/photos|albums|favorites`,
`requireAdmin` guards `/api/users`. Roles: `admin` (also manages users) and `user`. On boot
`seedInitialAdmin()` creates the first admin from `ADMIN_USERNAME`/`ADMIN_PASSWORD` when `users` is
empty (random password logged if unset) and assigns any `owner_id IS NULL` rows to it.

**Authorization = ownership.** `photos`, `albums`, `share_links` have `owner_id`; every query in the
authenticated routes must filter by `owner_id = req.user.id`. Share recipients have no session, so
`/api/share/:token` serializes photos with `serializeSharedPhoto()` whose URLs point to
`/api/share/:token/photos/:id/(thumb|file|download)`; those endpoints check the photo is within the
link's scope before calling `sendPhotoBlob()`.

**Data model** (`db/schema.sql`): `users`, `sessions`, `photos`, `albums`, `album_photos` (join), `share_links`. Deleting a photo cascades to `album_photos`; album cover FK is `ON DELETE SET NULL`.

**Frontend** (`frontend/src`, React 18 + Vite):
- `api/client.js` — the single axios layer (`Photos`, `Albums`, `Share`); all components go through it, never raw fetch.
- Routing in `App.jsx`: `/share/:token` renders bare (no sidebar/layout) for public recipients; all other routes render inside `Layout`. Page transitions use framer-motion `AnimatePresence`.
- Pages under `pages/`, shared UI under `components/`, each with a co-located `*.css` file.

## Conventions

- **API serialization**: DB rows are never returned raw. `serializePhoto` (photos.js) and `serializeAlbum` (albums.js) convert snake_case columns to the camelCase shape the frontend expects and synthesize URL fields (`thumbUrl`, `fileUrl`, `downloadUrl`). These serializers are imported across route files — reuse them rather than hand-shaping rows.
- **Sorting is injection-safe by whitelist**: user `?sort`/`?order` params never reach SQL directly. `photoOrderClause()` maps them through `SORT_KEYS` to fixed column expressions. Add new sortable columns there, not via string interpolation.
- All SQL uses parameterized `$1` placeholders via the `query()` helper.
- Config is entirely env-var driven (see `.env.example` / `docker-compose.yml`); no config files. Backend env vars are injected by compose, not read from `.env` at the repo root.
