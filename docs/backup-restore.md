# Backup dan restore

Semua data pengguna tersimpan di dua volume Docker:

| Volume                   | Isi                                                         |
| ------------------------ | ----------------------------------------------------------- |
| `asobuphotos_pgdata`     | PostgreSQL: pengguna, album, favorit, share link, data foto |
| `asobuphotos_rustfsdata` | RustFS: file asli dan thumbnail                             |

Keduanya saling membutuhkan: database hanya menyimpan penunjuk ke file. Skrip di `scripts/` selalu
menyimpan dan mengembalikan keduanya sebagai satu pasang.

Backup memakai [restic](https://restic.net), yang dijalankan lewat Docker sehingga tidak perlu
dipasang. Semua backup berada di satu folder yang disebut **repositori**, dan setiap backup menjadi
satu **snapshot** di dalamnya:

- **Incremental:** hanya data baru yang disimpan. Backup pertama menyalin semuanya.
- **Setiap snapshot bisa di-restore utuh,** tanpa perlu merangkai beberapa backup.
- **Terenkripsi** dengan `RESTIC_PASSWORD`.

| Tugas      | Windows (PowerShell)           | Linux / macOS                |
| ---------- | ------------------------------ | ---------------------------- |
| Backup     | `.\scripts\backup.ps1`         | `scripts/backup.sh`          |
| Restore    | `.\scripts\restore.ps1`        | `scripts/restore.sh`         |
| Verifikasi | `.\scripts\verify.ps1 [-Deep]` | `scripts/verify.sh [--deep]` |

Di Windows, gunakan skrip `.ps1`, bukan skrip `.sh` lewat Git Bash. Repositori dari salah satu versi
bisa dipakai oleh versi lainnya. Semua skrip membutuhkan Docker yang sedang berjalan dan `.env`
yang valid.

## Persiapan (sekali saja)

1. Buat password acak yang hanya berisi huruf dan angka:
   ```powershell
   [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
   ```
   ```bash
   openssl rand -hex 32
   ```
2. Tambahkan ke `.env`:
   ```bash
   RESTIC_PASSWORD=<password>
   ```
3. **Simpan salinan `.env` di luar mesin ini,** misalnya di password manager. File ini tidak ikut
   di-backup. Jika `RESTIC_PASSWORD` hilang, semua backup tidak bisa dibuka lagi.

## Backup

```powershell
.\scripts\backup.ps1                                       # ke D:\Backup\asobu-photos-restic
.\scripts\backup.ps1 -Repository E:\asobu-photos-restic    # ke lokasi lain
```

```bash
scripts/backup.sh                           # ke ~/backup/asobu-photos-restic
scripts/backup.sh /mnt/usb/asobu-restic     # ke lokasi lain
```

**Aplikasi offline selama data dibaca.** Skrip menghentikan stack, membuat snapshot, lalu
menjalankan kembali service yang sebelumnya aktif. Backup pertama membaca semua data, jadi bisa lama.
Backup berikutnya melewati file yang tidak berubah. Setelah aplikasi aktif kembali, skrip memeriksa
struktur repositori dan menampilkan daftar snapshot.

Jika folder tujuan masih kosong, skrip membuat repositori baru di sana. Repositori baru berarti
backup penuh lagi, jadi pakai lokasi yang sama setiap kali.

### Menghapus snapshot lama

Snapshot tidak dihapus kecuali diminta:

```powershell
.\scripts\backup.ps1 -Prune
```

```bash
scripts/backup.sh --prune
```

Setelah backup berhasil, opsi ini menyisakan 7 snapshot harian, 4 mingguan, dan 6 bulanan. Snapshot
lain dihapus permanen, dan ruang yang tidak dipakai lagi dibebaskan.

### Salinan kedua

Semua snapshot berbagi data yang sama, jadi satu kerusakan bisa memengaruhi beberapa snapshot. Salin
seluruh folder repositori ke disk atau mesin lain saat tidak ada backup yang berjalan.

## Melihat dan memeriksa repositori

Perintah restic lain bisa dijalankan lewat Compose. Contoh untuk PowerShell, bash, dan zsh (di Linux /
macOS, ganti path repositorinya):

```bash
docker compose run --rm -v "D:\Backup\asobu-photos-restic:/repo" restic snapshots
docker compose run --rm -v "D:\Backup\asobu-photos-restic:/repo" restic check --read-data
```

`check --read-data` membaca seluruh isi repositori untuk memastikan tidak ada yang rusak. Prosesnya
lama, tetapi aplikasi tetap bisa berjalan. Jalankan sesekali, dan selalu sebelum menghapus data asli.

## Restore ke mesin baru

1. Pasang Docker, clone repositori kode ini, lalu taruh `.env` yang Anda simpan di folder utamanya.
   Gunakan `RESTIC_PASSWORD`, kredensial `POSTGRES_*` dan `MINIO_*`, serta nama bucket yang sama.
   PostgreSQL mengabaikan perubahan `POSTGRES_PASSWORD` jika volumenya sudah berisi data, sehingga
   backend tidak akan bisa login. Sesuaikan `PUBLIC_BASE_URL` dan port jika berbeda.
2. Jangan jalankan stack dulu, karena volume akan terisi database baru yang kosong. Restore lebih
   dulu:
   ```powershell
   .\scripts\restore.ps1                                            # snapshot terbaru
   .\scripts\restore.ps1 -Snapshot <id>                             # snapshot tertentu
   .\scripts\restore.ps1 -Repository E:\asobu-photos-restic         # repositori lain
   ```
   ```bash
   scripts/restore.sh                                  # snapshot terbaru
   scripts/restore.sh <id>                             # snapshot tertentu
   scripts/restore.sh latest /mnt/usb/asobu-restic     # repositori lain
   ```
   Skrip membuat volume, mengembalikan data, lalu mencocokkan isinya dengan snapshot.
3. Jalankan aplikasi, lalu lakukan [verifikasi](#verifikasi):
   ```bash
   docker compose up -d --build db rustfs backend frontend
   ```
   `ngrok` sengaja tidak disertakan. Jalankan dengan `docker compose up -d ngrok` hanya setelah
   data terbukti lengkap dan tunnel di mesin lama dihentikan, karena keduanya memakai URL yang sama.

Snapshot berisi salinan mentah volume, bukan dump SQL. Restore dengan versi mayor PostgreSQL (16) dan
arsitektur CPU yang sama.

## Restore dengan menimpa data yang ada

Skrip restore menolak menulis ke volume yang sudah berisi data, jadi volume saat ini harus dihapus
dulu. **Semua yang ditambahkan setelah snapshot itu dibuat akan hilang permanen.**

1. Buat backup baru dari kondisi saat ini, jika datanya masih bisa dibaca. Catat ID snapshot yang
   ingin di-restore, karena `latest` sekarang menunjuk ke backup baru ini.
2. Sebelum menghapus apa pun, jalankan `check --read-data` seperti di
   [Melihat dan memeriksa repositori](#melihat-dan-memeriksa-repositori). Hasilnya harus
   `no errors were found`.
3. Hapus container, lalu kedua volume:
   ```bash
   docker compose down
   docker volume rm asobuphotos_pgdata asobuphotos_rustfsdata
   ```
4. Lanjutkan dari langkah 2 di [Restore ke mesin baru](#restore-ke-mesin-baru), dengan ID tadi.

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

.\scripts\restore.ps1
docker compose up -d --build db rustfs backend
.\scripts\verify.ps1 -Deep

# Bersihkan. Jangan hilangkan "-p asobutest": tanpanya, "down -v" bisa menghapus volume asli.
docker compose -p asobutest down -v --rmi local
Remove-Item Env:COMPOSE_PROJECT_NAME, Env:BACKEND_PORT, Env:MINIO_API_PORT, Env:MINIO_CONSOLE_PORT
```

Di Linux / macOS, `export` variabel yang sama, gunakan skrip `.sh`, lalu `unset` setelah selesai.

## Backup lama berformat tar

Backup sebelum memakai restic berupa folder `<yyyyMMdd-HHmmss>` berisi `pgdata.tar`,
`rustfsdata.tar`, dan `SHA256SUMS`. Skrip restore yang sekarang tidak membacanya. Simpan folder itu
sampai restore dari restic terbukti berhasil. Untuk me-restore-nya, ambil skrip restore versi lama
dari Git, lalu ikuti langkah yang sama:

```bash
git show f4797e1:scripts/restore.ps1 > scripts/restore-tar.ps1    # Windows
git show f4797e1:scripts/restore.sh > scripts/restore-tar.sh      # Linux / macOS
```

```powershell
.\scripts\restore-tar.ps1 D:\Backup\asobu-photos\<tanggal>
```

```bash
sh scripts/restore-tar.sh ~/backup/asobu-photos/<tanggal>
```

## Pemecahan masalah

| Pesan atau gejala                             | Solusi                                                                                    |
| --------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `running scripts is disabled` (Windows)       | `powershell -ExecutionPolicy Bypass -File .\scripts\backup.ps1`                           |
| `is .env present?`                            | Buat `.env` dan isi `MINIO_ROOT_PASSWORD`                                                 |
| `RESTIC_PASSWORD is not set in .env`          | Lihat [Persiapan](#persiapan-sekali-saja)                                                 |
| `wrong password or no key found`              | `RESTIC_PASSWORD` berbeda dari saat repositori dibuat. Kembalikan ke nilai lama           |
| `is not empty and not a restic repository`    | Folder tujuan berisi file lain. Pilih folder kosong atau repositori yang benar            |
| `Docker did not write to ...`                 | Docker menulis ke tempat lain. Di Windows gunakan skrip `.ps1`                            |
| `repository is already locked`                | Pastikan tidak ada backup yang berjalan, lalu jalankan `restic unlock` lewat Compose      |
| `Volume ... is still used by a running container` | Volume dipakai container lain. Cari dengan `docker ps --filter volume=<volume>`, lalu hentikan |
| Backup gagal di tengah jalan                  | Snapshot yang tersimpan sebelumnya tetap aman. Atasi penyebabnya, lalu jalankan lagi      |
| `Could not start the stack again`             | `docker compose start`                                                                    |
| `REFUSED: volume ... already holds data`      | Lihat [Restore dengan menimpa data yang ada](#restore-dengan-menimpa-data-yang-ada)       |
| `Restore FAILED`                              | Atasi penyebabnya (sering kali disk penuh), hapus **kedua** volume hasil restore, lalu ulangi |
| Log backend: `password authentication failed` | `POSTGRES_*` di `.env` berbeda dari saat data dibuat. Kembalikan ke nilai lama            |
| `The photos table is empty`                   | Stack berjalan dengan volume baru yang kosong. Cek `docker volume ls` dan nama project    |
