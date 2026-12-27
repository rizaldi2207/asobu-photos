# Asobu Photos 📸

Galeri foto web berbasis container dengan fitur **upload**, **download**, dan **share link**.
Jelajahi **All Photos**, kelompokkan foto ke dalam **Albums** (lengkap dengan thumbnail), dan
kumpulkan **Favorites**, semuanya dalam UI glassmorphism gelap bergaya sinematik yang kaya animasi.

## Stack

| Lapisan   | Teknologi                              |
| --------- | -------------------------------------- |
| Frontend  | React + Vite, framer-motion, nginx     |
| Backend   | Node.js + Express                      |
| Blob      | RustFS (object storage kompatibel S3)  |
| Metadata  | PostgreSQL                             |
| Orkestrasi | Docker Compose                        |

Isi file gambar dialirkan melalui backend, sehingga kredensial storage tidak pernah sampai ke browser.

> **Kenapa RustFS?** Proyek ini awalnya memakai MinIO, tetapi `minio/minio` dan `minio/mc` sudah
> tidak tersedia di Docker Hub. RustFS adalah pengganti langsung yang kompatibel dengan S3. Backend
> masih memakai client npm `minio`, dan nama variabel env tetap `MINIO_*`.

## Mulai cepat

```bash
cp .env.example .env      # lalu isi MINIO_ROOT_PASSWORD (wajib)
docker compose up -d --build
```

Lalu buka:

- **Aplikasi:** http://localhost:8080
- **Health check backend:** http://localhost:3000/api/health
- **Konsol RustFS:** http://localhost:9001 (login dengan `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD`)

Buat password yang kuat untuk `MINIO_ROOT_PASSWORD` (misalnya `openssl rand -base64 24`). Nilai ini
menjadi root secret key RustFS. Port storage hanya dibuka di `127.0.0.1`.

### Port sudah dipakai?

Jika `8080`, `3000`, `9000`, atau `9001` sudah dipakai aplikasi lain, ganti lewat `.env`
(dan sesuaikan `PUBLIC_BASE_URL` dengan port frontend agar share link berfungsi):

```bash
FRONTEND_PORT=8090
BACKEND_PORT=3010
MINIO_API_PORT=9010        # API S3 RustFS
MINIO_CONSOLE_PORT=9011    # Konsol web RustFS
PUBLIC_BASE_URL=http://localhost:8090
```

## Fitur

- **Upload** — drag & drop banyak gambar sekaligus; thumbnail dibuat di server.
- **Download** — file asli dialirkan dengan nama file yang sesuai.
- **Share link** — buat URL `/share/<token>` yang tidak bisa ditebak untuk satu foto, satu album,
  atau seluruh galeri. Penerima mendapat tampilan read-only dan bisa mengunduh.
- **All Photos** — grid masonry beranimasi.
- **Albums** — buat album, tambahkan foto, dan jelajahi lewat thumbnail album.
- **Favorites** — beri tanda hati pada foto mana pun dan lihat koleksi pilihan Anda.

## Service

| Service        | Port  | Kegunaan                                 |
| -------------- | ----- | ---------------------------------------- |
| `frontend`     | 8080  | React SPA lewat nginx, proxy untuk `/api` |
| `backend`      | 3000  | REST API Express                         |
| `db`           | —     | PostgreSQL (metadata)                    |
| `rustfs`       | 9000/9001 | Object storage (API / konsol), `rustfs/rustfs:1.0.7` |

## Catatan pengembangan

- Skema dibuat secara idempoten saat backend dijalankan (`backend/src/db/schema.sql`).
- Bucket storage (`MINIO_BUCKET`, default `photos`) dibuat oleh backend saat dijalankan.
- Konfigurasi dilakukan lewat variabel environment (lihat `.env.example`).

## Backup dan restore

```powershell
.\scripts\backup.ps1      # Windows
```

```bash
scripts/backup.sh         # Linux / macOS
```

Backup bersifat incremental dan terenkripsi (memakai restic). Isi `RESTIC_PASSWORD` di `.env` lebih
dulu. Aplikasi offline selama backup dibuat, dan `.env` tidak ikut di-backup. Lihat
[docs/backup-restore.md](docs/backup-restore.md) untuk cara restore, verifikasi, dan menguji backup.

## Migrasi dari instalasi MinIO lama

Versi lama menyimpan blob di service `minio` dengan volume `miniodata`. RustFS tidak bisa membaca
volume itu secara langsung, jadi objeknya perlu disalin satu kali.

1. Hentikan upload: `docker compose stop backend frontend`.
2. Backup volume lama:
   ```bash
   docker run --rm -v asobuphotos_miniodata:/data:ro -v "$PWD:/backup" alpine \
     tar czf /backup/miniodata-backup.tgz -C /data .
   ```
3. Jalankan `rustfs` (`docker compose up -d rustfs`) dan, di sampingnya, MinIO sementara dengan
   volume lama. Langkah ini membutuhkan image `minio/minio` yang masih ada di cache lokal, atau
   fork seperti `pgsty/minio`:
   ```bash
   docker run -d --name minio-old --network asobuphotos_default --network-alias minio \
     --env-file .env -v asobuphotos_miniodata:/data minio/minio server /data
   ```
   Lalu salin isi bucket dengan client S3 (`mc` atau `rclone`), misalnya image `minio/mc` dari cache:
   ```bash
   docker run --rm --network asobuphotos_default --env-file .env --entrypoint sh minio/mc -c '
     U=${MINIO_ROOT_USER:-minioadmin}; B=${MINIO_BUCKET:-photos}
     mc alias set old http://minio:9000  $U $MINIO_ROOT_PASSWORD &&
     mc alias set new http://rustfs:9000 $U $MINIO_ROOT_PASSWORD &&
     mc mb --ignore-existing new/$B && mc mirror --preserve old/$B new/$B &&
     mc diff old/$B new/$B'
   ```
   Jika `mc diff` tidak menampilkan apa pun, isi kedua bucket sama. Setelah itu:
   `docker rm -f minio-old`.
4. Jalankan stack dengan `docker-compose.yml` terbaru, yang mengarahkan backend ke `rustfs`,
   menggunakan `docker compose up -d --remove-orphans`.
5. Setelah semuanya dipastikan beres, hapus volume lama: `docker volume rm asobuphotos_miniodata`.

`docker compose down -v` menghapus `pgdata` dan `rustfsdata`, tetapi tidak menghapus volume lama
`miniodata`.
