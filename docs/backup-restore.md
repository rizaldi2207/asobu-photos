# Backup dan restore

Semua data pengguna tersimpan di dua volume Docker:

| Volume                   | Isi                                                               |
| ------------------------ | ----------------------------------------------------------------- |
| `asobuphotos_pgdata`     | PostgreSQL: pengguna, album, favorit, share link, data foto       |
| `asobuphotos_rustfsdata` | RustFS: file asli dan thumbnail                                   |

Keduanya saling membutuhkan: database hanya menyimpan penunjuk ke file. Selalu backup dan restore
keduanya sebagai satu pasang. Skrip di `scripts/` sudah melakukannya.

| Tugas      | Windows (PowerShell)                    | Linux / macOS                        |
| ---------- | --------------------------------------- | ------------------------------------ |
| Backup     | `.\scripts\backup.ps1`                  | `scripts/backup.sh`                  |
| Restore    | `.\scripts\restore.ps1 <folder-backup>` | `scripts/restore.sh <folder-backup>` |
| Verifikasi | `.\scripts\verify.ps1 [-Deep]`          | `scripts/verify.sh [--deep]`         |

Di Windows, gunakan skrip `.ps1`, bukan skrip `.sh` lewat Git Bash. Backup dari salah satu versi
bisa di-restore dengan versi lainnya. Semua skrip membutuhkan Docker yang sedang berjalan dan
`.env` yang valid.

## Backup

```powershell
.\scripts\backup.ps1                              # ke D:\Backup\asobu-photos
.\scripts\backup.ps1 -Destination E:\asobu-photos # ke lokasi lain
```

```bash
scripts/backup.sh                    # ke ~/backup/asobu-photos
scripts/backup.sh /mnt/usb/asobu     # ke lokasi lain
```

**Aplikasi offline selama arsip ditulis.** Skrip menghentikan stack, mengarsipkan kedua volume,
lalu menjalankan kembali service yang sebelumnya aktif. Sebagai gambaran, data sekitar 14 GB butuh
kurang lebih 15 menit, ditambah beberapa menit untuk checksum setelah aplikasi aktif kembali.

Setiap backup membuat folder `<yyyyMMdd-HHmmss>` yang berisi:

| File                 | Kegunaan                                           |
| -------------------- | -------------------------------------------------- |
| `pgdata.tar`         | Volume database                                    |
| `rustfsdata.tar`     | Volume object storage                              |
| `SHA256SUMS`         | Checksum, dicek lagi saat restore                  |
| `docker-compose.yml` | Catatan versi image yang dipakai saat data dibuat  |

Yang perlu diketahui:

- **`.env` tidak ikut di-backup** karena berisi rahasia. Simpan salinannya di tempat aman, misalnya
  password manager. File ini dibutuhkan saat restore.
- **Backup tidak dienkripsi.** Isinya mencakup semua foto, hash password, dan token share link.
- **Setiap backup adalah salinan penuh tanpa kompresi**, dan backup lama tidak pernah dihapus
  otomatis. Cek ruang kosong lebih dulu dan hapus folder lama secara manual.
- **Folder berakhiran `.partial` adalah backup yang gagal atau belum selesai.** Jangan di-restore;
  hapus jika tidak ada backup yang sedang berjalan.
- Salin backup ke disk atau mesin lain. Backup di disk yang sama ikut hilang jika disk itu rusak.

## Restore ke mesin baru

1. Pasang Docker, clone repositori ini, lalu taruh `.env` yang Anda simpan di folder utamanya.
   Gunakan kredensial `POSTGRES_*` dan `MINIO_*` serta nama bucket yang sama. PostgreSQL
   mengabaikan perubahan `POSTGRES_PASSWORD` jika volumenya sudah berisi data, sehingga backend
   tidak akan bisa login. Sesuaikan `PUBLIC_BASE_URL` dan port jika berbeda.
2. Jangan jalankan stack dulu, karena volume akan terisi database baru yang kosong. Restore lebih
   dulu:
   ```powershell
   .\scripts\restore.ps1 D:\Backup\asobu-photos\<tanggal>
   ```
   ```bash
   scripts/restore.sh ~/backup/asobu-photos/<tanggal>
   ```
   Skrip mengecek checksum, membuat volume, lalu mengekstrak arsip.
3. Jalankan aplikasi, lalu lakukan [verifikasi](#verifikasi):
   ```bash
   docker compose up -d --build db rustfs backend frontend
   ```
   `ngrok` sengaja tidak disertakan. Jalankan dengan `docker compose up -d ngrok` hanya setelah
   data terbukti lengkap dan tunnel di mesin lama dihentikan, karena keduanya memakai URL yang sama.

Arsip ini adalah salinan mentah volume, bukan dump SQL. Restore dengan versi mayor PostgreSQL (16)
dan arsitektur CPU yang sama. Jika ragu, bandingkan dengan `docker-compose.yml` di folder backup.

## Restore dengan menimpa data yang ada

Skrip restore menolak menulis ke volume yang sudah berisi data, jadi volume saat ini harus dihapus
dulu. **Semua yang ditambahkan setelah backup itu dibuat akan hilang permanen.**

1. Buat backup baru dari kondisi saat ini, jika datanya masih bisa dibaca.
2. Cek backup yang akan di-restore sebelum menghapus apa pun. Setiap baris harus menampilkan `OK`:
   ```bash
   docker run --rm -v "<folder-backup>:/b:ro" postgres:16-alpine sh -c "cd /b && sha256sum -c SHA256SUMS"
   ```
3. Hapus container, lalu kedua volume:
   ```bash
   docker compose down
   docker volume rm asobuphotos_pgdata asobuphotos_rustfsdata
   ```
4. Lanjutkan dari langkah 2 di [Restore ke mesin baru](#restore-ke-mesin-baru).

## Verifikasi

Saat stack berjalan:

```powershell
.\scripts\verify.ps1          # setiap foto di database ada di storage dengan ukuran yang benar
.\scripts\verify.ps1 -Deep    # juga membaca seluruh isi setiap objek (lama untuk galeri besar)
```

```bash
scripts/verify.sh
scripts/verify.sh --deep
```

Skrip ini hanya membaca data. Baris terakhirnya `OK` atau `FAILED`, dengan exit code 0 atau 1.
"Objects without a photo row" adalah sisa file yang tidak berbahaya. Setelah restore, gunakan
pengecekan `-Deep` / `--deep`, lalu login dan buka beberapa foto serta satu video.

## Menguji backup tanpa menyentuh data asli

Restore ke project Compose terpisah. Cara ini butuh ruang kosong untuk satu salinan penuh data lagi
**di disk tempat Docker menyimpan volumenya**. Di Windows (Docker Desktop) biasanya `C:`.

```powershell
$env:COMPOSE_PROJECT_NAME = 'asobutest'
$env:BACKEND_PORT = '3999'; $env:MINIO_API_PORT = '9998'; $env:MINIO_CONSOLE_PORT = '9999'

.\scripts\restore.ps1 D:\Backup\asobu-photos\<tanggal>
docker compose up -d --build db rustfs backend
.\scripts\verify.ps1 -Deep

# Bersihkan. Jangan hilangkan "-p asobutest": tanpanya, "down -v" bisa menghapus volume asli.
docker compose -p asobutest down -v --rmi local
Remove-Item Env:COMPOSE_PROJECT_NAME, Env:BACKEND_PORT, Env:MINIO_API_PORT, Env:MINIO_CONSOLE_PORT
```

Di Linux / macOS, `export` variabel yang sama, gunakan skrip `.sh`, lalu `unset` setelah selesai.

## Pemecahan masalah

| Pesan atau gejala                        | Solusi                                                                                       |
| ---------------------------------------- | -------------------------------------------------------------------------------------------- |
| `running scripts is disabled` (Windows)  | `powershell -ExecutionPolicy Bypass -File .\scripts\backup.ps1`                              |
| `is .env present?`                       | Buat `.env` dan isi `MINIO_ROOT_PASSWORD`                                                    |
| `Volume ... is still used by a running container` | Volume dipakai container lain. Cari dengan `docker ps --filter volume=<volume>`, lalu hentikan |
| `Could not start the stack again`        | `docker compose start`                                                                       |
| `REFUSED: volume ... already holds data` | Lihat [Restore dengan menimpa data yang ada](#restore-dengan-menimpa-data-yang-ada)          |
| Checksum menampilkan `FAILED`            | Arsip rusak. Gunakan backup lain atau salin ulang                                            |
| `Restore of ... FAILED`                  | Atasi penyebabnya (sering kali disk penuh), hapus **kedua** volume hasil restore, lalu ulangi |
| Log backend: `password authentication failed` | `POSTGRES_*` di `.env` berbeda dari saat data dibuat. Kembalikan ke nilai lama          |
| `The photos table is empty`              | Stack berjalan dengan volume baru yang kosong. Cek `docker volume ls` dan nama project       |
