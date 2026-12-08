---
title: "DOODLEDRIVE — lemari file bergaya gambar anak SD"
summary: "Panduan lengkap DOODLEDRIVE: web lemari file Next-less (HTML + Vercel Serverless Functions) dengan storage Vercel Blob publik. Semua orang bisa lihat dan download; hanya admin (env ADMIN_USER/ADMIN_PASSWORD) yang bisa upload dan hapus. Batas 4.5 MB per file karena limit body Vercel Functions (~4.4 MB efektif karena overhead multipart), dengan catatan cara upgrade ke client upload. Berisi setup Blob store, daftar env var + peringatan ganti password, cara deploy, dan tabel struktur folder."
---

# 🖍️ DOODLEDRIVE

Lemari file yang kelihatan kayak gambar anak SD yang ditempel di kulkas.
Semua orang boleh **lihat** dan **download**. Yang boleh **upload** dan **hapus** cuma admin.

Dibikin tanpa framework: satu `index.html` (HTML + CSS + vanilla JS), backend-nya Vercel
Serverless Functions di folder `api/`, dan file-nya disimpen di **Vercel Blob** (akses publik).

- 🎨 Gaya doodle krayon: border goyang, tombol stiker, selotip di tiap kartu, font tulisan tangan.
- 🔓 Publik: lihat daftar file, lihat nama uploader + tanggal upload, download pakai link langsung.
- 🔐 Admin: tombol upload muncul, bisa hapus file apa pun, file-nya dapat badge kuning `✨ upload Ryu`.
- 📦 Upload maksimal **4.5 MB** per file (batas body Vercel Functions).

---

## 1. Yang kamu butuhkan dulu

- Akun [Vercel](https://vercel.com) (gratis cukup).
- Node.js 18 atau lebih baru kalau mau tes di komputer sendiri.
- Vercel CLI (`npm i -g vercel`) — opsional, buat deploy dari terminal.

---

## 2. Bikin Blob store (wajib, biar file punya tempat)

1. Buka dashboard Vercel → project kamu → tab **Storage**.
2. Klik **Create Database** → pilih **Blob**.
3. Kasih nama bebas (misal `doodledrive-blob`), pilih region terdekat (misal Singapore), lalu **Create**.
4. Setelah jadi, klik **Connect Project** dan pilih project DOODLEDRIVE kamu.
   Vercel otomatis menyuntik `BLOB_STORE_ID` ke project. Di Vercel, SDK `@vercel/blob`
   memakai kredensial default lewat OIDC (`VERCEL_OIDC_TOKEN`), jadi `BLOB_READ_WRITE_TOKEN`
   tidak wajib ada.
5. Kalau mau tes di lokal: buka tab Blob store itu → **Quickstart / .env.local** → copy baris
   `BLOB_READ_WRITE_TOKEN=vercel_blob_rw_...` ke file `.env.local` di komputer kamu
   (di lokal tidak ada OIDC, jadi token ini memang dipakai).

> Store yang dibuat lewat dashboard Vercel sudah **publik** untuk dibaca, jadi `access: 'public'`
> di `api/upload.js` langsung jalan tanpa setelan tambahan.

---

## 3. Environment variables

Semua rahasia **hanya** hidup di server (env var). Tidak ada satu pun password yang ditulis di
file JavaScript atau di HTML.

| Nama | Wajib? | Isinya |
| --- | --- | --- |
| `ADMIN_USER` | tidak (default `Ryu`) | Nama admin yang boleh login. |
| `ADMIN_PASSWORD` | **wajib** | Password admin. Kalau kosong, login otomatis gagal (500). |
| `SESSION_SECRET` | disarankan | Kunci tanda tangan cookie sesi. Kalau kosong, dipakai `ADMIN_PASSWORD`. |
| `BLOB_READ_WRITE_TOKEN` | tidak (opsional) | Token Vercel Blob. Hanya perlu kalau kamu mau memaksa token manual, mis. saat tes lokal; di Vercel kredensial default (OIDC via `BLOB_STORE_ID`) sudah cukup. |

> ⚠️ **WAJIB GANTI PASSWORD SEBELUM DEPLOY.**
> Jangan pernah pakai password contoh, jangan taruh password asli di file yang di-commit,
> dan jangan commit `.env` / `.env.local` (sudah masuk `.gitignore`).
> Bikin password baru yang panjang, lalu pasang di **Vercel → Project → Settings →
> Environment Variables** (Production + Preview + Development).
> Kalau mau ganti nama admin dari `Ryu`, tinggal ubah `ADMIN_USER`.

Contoh `.env.local` untuk tes di komputer:

```bash
ADMIN_USER=Ryu
ADMIN_PASSWORD=password-baru-yang-panjang
SESSION_SECRET=hasil-dari-openssl-rand-hex-32
BLOB_READ_WRITE_TOKEN=vercel_blob_rw_xxxxxxxx   # opsional, cuma perlu untuk tes lokal
```

---

## 4. Jalanin di komputer (opsional)

```bash
npm install
vercel dev          # buka http://localhost:3000
```

`api/*.js` cuma jalan sebagai Vercel Function, jadi pakai `vercel dev`, bukan
`python -m http.server` atau `npx serve`.

---

## 5. Deploy ke Vercel

Cara paling gampang (tanpa config tambahan):

1. Push semua file ini ke repo GitHub kamu (root repo = isi folder ini).
2. Buka [vercel.com/new](https://vercel.com/new) → **Import Git Repository** → pilih repo tadi.
3. Framework preset: **Other**. Build command: kosong. Output directory: kosong.
4. Sebelum klik Deploy, buka **Environment Variables** dan isi `ADMIN_USER`,
   `ADMIN_PASSWORD`, `SESSION_SECRET` (tiga-tiganya untuk Production, Preview, Development).
5. Pastikan Blob store sudah dihubungkan ke project (langkah 2) supaya `BLOB_STORE_ID` ikut terisi.
6. Klik **Deploy**. Selesai — situsnya langsung jalan tanpa build step.

Dari terminal juga bisa:

```bash
vercel          # preview
vercel --prod   # production
```

Setelah deploy, tes: buka halamannya (harusnya daftar file tampil + state kosong yang lucu),
klik **🔐 Login**, masuk sebagai admin, upload satu gambar kecil, lalu klik download.
Coba juga login 6 kali dengan password salah — harusnya kena balasan "kebanyakan coba login".

---

## 6. Struktur folder

| Path | Isinya |
| --- | --- |
| `index.html` | Halaman utama: HTML + CSS + vanilla JS satu file (gaya krayon, daftar file, modal login, modal upload, modal konfirmasi hapus, toast). |
| `package.json` | Manifest Node ESM (`"type": "module"`), satu-satunya dependency: `@vercel/blob`. |
| `vercel.json` | `maxDuration: 30` untuk `api/*.js` + header `Cache-Control: no-store` untuk semua endpoint `/api/*`. |
| `api/login.js` | `POST /api/login` — cek env var, bikin token sesi bertanda tangan HMAC, set cookie `dd_session` (httpOnly, SameSite=Lax, Secure kalau https). Batas 5 percobaan / menit / IP. |
| `api/logout.js` | `POST /api/logout` — hapus cookie sesi (Max-Age=0 + Expires tahun 1970). |
| `api/me.js` | `GET /api/me` — balas `{ loggedIn, user }` dari cookie yang diverifikasi di server. |
| `api/upload.js` | `POST /api/upload` — khusus admin, maks 4.5 MB, nama file disanitasi, disimpan sebagai `<uploader>__<filename>`. |
| `api/files.js` | `GET /api/files` — daftar semua blob, uploader & nama file diparse dari pathname, diurutkan terbaru dulu. |
| `api/delete.js` | `POST /api/delete` — hapus blob, wajib sesi admin dan URL harus domain `*.blob.vercel-storage.com`. |
| `.env.example` | Contoh nama env var (tanpa nilai asli). |
| `.gitignore` | `node_modules/`, `.env`, `.env.local`, `.vercel`, `*.log`. |
| `README.md` | File yang sedang kamu baca ini. |

Semua file disimpan di akar repo (bukan di dalam `public/`) supaya `index.html` disajikan di
`/` dan endpoint-nya di `/api/...`.

---

## 7. Catatan limit 4.5 MB (dan cara upgrade)

Vercel Serverless Functions cuma menerima body request sampai **4.5 MB**. Karena file dikirim
lewat `multipart/form-data`, ada tambahan beberapa KB untuk header, jadi file yang benar-benar
aman sekitar **4.4 MB**. File di atas itu akan ditolak:

- di browser: peringatan langsung sebelum dikirim (maks 4.5 MB);
- di server: balasan `413` dengan pesan "Filenya kegedean. Maksimal 4.5 MB per file ya."

`api/upload.js` mengecek dua kali: ukuran total request dan ukuran file aslinya.

### Cara naikin limit (client upload)

Kalau mau upload file gede (video, zip ratusan MB), jangan lewat Function. Pakai **client
upload** `@vercel/blob` yang mengirim file langsung dari browser ke Blob:

1. Tambah satu endpoint, misal `api/upload-token.js`, yang wajib sesi admin dan memanggil
   `handleUpload()` dari `@vercel/blob/client`.
2. Di `index.html`, ganti `XMLHttpRequest`/`FormData` di fungsi `submitUpload()` dengan
   `upload()` dari `@vercel/blob/client` (paket yang sama, sudah terpasang) dan set
   `access: 'public'`, `addRandomSuffix: false`, serta `handleUploadUrl: '/api/upload-token'`.
3. Karena pathname harus tetap `"<uploader>__<filename>"`, nama file tetap disanitasi di
   endpoint token, bukan di browser.
4. Setelah itu batas 4.5 MB hilang (praktis terbatas kuota Blob: 5 GB gratis per bulan pada
   paket Hobby).

---

## 8. Detail perilaku yang perlu kamu tahu

- **Cookie sesi**: umur 7 hari, nama `dd_session`, `httpOnly` (tidak bisa dibaca JS),
  `SameSite=Lax`, dan `Secure` otomatis kalau situs diakses lewat HTTPS.
- **Token sesi**: payload base64url + tanda tangan HMAC-SHA256 dari `SESSION_SECRET`.
  Kalau server tidak menemukan tanda tangan yang cocok atau token kedaluwarsa, dianggap belum login.
- **Password**: dibandingkan memakai perbandingan waktu-konstan, dan password atau token tidak
  pernah dikirim balik ke browser.
- **Rate limit login**: 5 percobaan / menit / IP (per instance Function). Penghitungnya disimpan
  di memori, jadi di serverless ini sifatnya "kira-kira" — cukup buat menahan iseng, bukan
  pengganti proteksi serius. Untuk serius, pindahkan hitungannya ke Vercel KV / Redis.
- **Nama file**: disanitasi di server (buang path, karakter aneh, panjang maksimal 120 karakter),
  lalu disimpan sebagai `<uploader>__<filename>`.
- **Upload dengan nama sama** akan menimpa file lama (pathname dibuat deterministik, tanpa
  suffix acak), jadi kalau tidak mau ketimpa, ganti nama filenya dulu.
- **Hapus file**: butuh sesi admin, dan URL yang dihapus harus beralamat
  `*.blob.vercel-storage.com` — jadi tidak bisa dipakai buat menghapus URL di luar Blob kamu.
- **`maxDuration: 30`** di `vercel.json` aman untuk paket Hobby saat ini. Kalau paketmu menolak,
  turunkan angkanya (misal `10`).
- **Cache**: semua respons `/api/*` dikirim dengan `Cache-Control: no-store`, jadi daftar file
  selalu segar dan cookie tidak ikut ke-cache.
- Publik **tidak punya** tombol atau form upload sama sekali; tombol ➕ Upload dan 🗑️ Hapus
  hanya dirender di browser kalau `/api/me` bilang kamu sudah login sebagai admin. Server tetap
  memeriksa ulang setiap request, jadi modal di browser bukan satu-satunya penjaga.

---

## 9. Kalau ada yang error

| Gejala | Penyebab paling sering |
| --- | --- |
| Error dari `@vercel/blob` ("store not found", "forbidden", dsb.) | Blob store belum dihubungkan ke project ini; hubungkan lewat tab Storage → **Connect Project**, lalu redeploy. |
| "Server belum diatur: env ADMIN_PASSWORD kosong" | `ADMIN_PASSWORD` belum diisi di Environment Variables. |
| Daftar file kosong padahal sudah upload | Lihat Network tab: `/api/files` balas error? Cek isi pesan error-nya. |
| Upload kena 413 | Filenya lebih dari ~4.4 MB. Perkecil, atau pindah ke client upload (bagian 7). |
| Login sukses tapi tombol upload tidak muncul | Refresh halaman; kalau masih tidak muncul, cek `/api/me`. |

Selamat nempelin gambar di kulkas 🖍️
