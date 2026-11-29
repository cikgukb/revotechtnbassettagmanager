# Revotech Asset Tag Manager

Sistem pengurusan aset tiang dan lampu jalan serta respons defect: peta 3D, profil setiap aset,
timeline stage, tugasan senggaraan dan kawalan akses ikut role.

## Ciri utama

- **Peta 3D** (MapLibre): imej satelit, bangunan 3D, tiang 3D berwarna ikut status. Tiang bermasalah
  ditanda dengan tiang cahaya dan denyutan, jadi nampak dari jauh. Kluster pada zum jauh, carian, tapisan.
- **Profil tiang**: klik tiang untuk buka biodata, stages (timeline kitar hayat), defect, gambar dan tag QR.
- **Stages**: Daftar/Tag → Rondaan → Defect dilapor → Sedang disenggara → Selesai → Disahkan.
  Setiap peristiwa direkod dengan masa, pelaku dan gambar.
- **Tugasan (DRS)**: papan Belum / Sedang / Selesai / Disahkan ikut jenis tugasan (T1, T2, Rentis, Cat Tiang).
- **Lakaran PE**: lukisan rangkaian tiang satu pencawang gaya pelan TNB (A3 landskap): tiang ikut GPS,
  talian ke tiang sebelum, nombor tiang, warna ikut tinggi atau status, tanda defect, kotak PE + GPS,
  contoh penomboran dan blok tajuk (kontraktor, feeder, kod pencawang). Cetak → PDF atau muat turun SVG.
- **Pembelian part** untuk defect: Mohon → Lulus → Dibeli → Diterima. Katalog part ikut zon (kod, unit, harga),
  pembekal & no PO, lampiran sebut harga / PO / resit (PDF atau gambar), kos dalam profil tiang, laporan kos di
  Dashboard dan eksport CSV. Defect tidak boleh ditanda siap selagi part yang dimohon belum diterima atau dibatalkan.
- **Dashboard** boleh dicetak sebagai laporan (Cetak → Simpan sebagai PDF).
- **Lampu jalan** sebagai aset tersendiri (tag QR, profil, defect, stages dan gambar sendiri). Lihat bahagian di bawah.
- **Import / eksport** CSV dan Excel dalam format lajur SENARAI TIANG SAVR dan SENARAI LAMPU JALAN.
- **Audit log** untuk setiap tindakan penting.

## Lampu jalan

- **Model data**: lampu disimpan dalam jadual aset `poles` dengan `asset_kind = 'lampu'` (migrasi `0002_lampu_jalan.sql`),
  jadi tag QR, profil, stages, gambar, skop zon, kebenaran role dan audit berfungsi sama seperti tiang.
- **Atribut**: jenis lampu & watt, pemilik & no akaun/meter, jenis & panjang lengan, tinggi pemasangan,
  sumber bekalan (pencawang + feeder pillar) dan kawalan (photocell/timer/smart controller).
- **Tiang hos**: lampu boleh dipautkan ke tiang TNB yang menampungnya (butang "Pasang lampu" di profil tiang,
  atau lajur `No TIANG HOS` semasa import), atau berdiri sendiri (tiang lampu PBT). Padam tiang hos tidak memadam lampu.
- **Defect lampu**: Padam / Berkelip, Menyala Siang, Lantern / Lengan Rosak, Kabel / Pendawaian (serta Condong,
  Reput, Iklan Haram, Lain-lain). Semua kerja lampu masuk jenis tugasan **Lampu Jalan** di papan tugasan.
- **Peta**: layer Tiang dan Lampu jalan boleh dihidup/matikan berasingan. Lampu ditanda ikon berlian (warna ikut status),
  lampu 3D (lengan + lantern) pada zum dekat, dan **kesan cahaya malam**: bulatan cahaya untuk lampu menyala,
  tompok gelap untuk lampu padam (defect "Padam" yang belum siap). Lebih jelas pada peta Gelap. Togol dengan butang mentol.
- **Senarai, dashboard, eksport**: tab Lampu jalan di Senarai (tapisan "Padam sahaja"), seksyen Lampu Jalan di dashboard,
  dan `GET /api/export.csv?kind=lampu`.
- **Had**: no lampu dan no tiang berkongsi ruang nombor dalam satu pencawang (cth. lampu tidak boleh bernombor "N 1"
  jika tiang "N 1" sudah wujud di pencawang yang sama). Guna awalan seperti `LJ`.

## Alat ganti & stok

- **Katalog ikut zon** (halaman Alat Ganti, `/stok`): SKU, harga seunit, stok, stok minimum (amaran stok rendah), pembekal,
  dan kategori defect yang sesuai. Digunakan untuk defect tiang dan lampu jalan.
- **Mohon bahan dari defect**: di kad defect, team yang mengerjakan tugasan itu tekan "Mohon bahan". Produk yang sesuai
  dengan kategori defect dicadangkan dahulu (cth. Lampu Padam → lantern LED, driver, photocell).
- **Kelulusan**: Admin luluskan atau tolak (wajib beri sebab). Pemohon tidak boleh meluluskan permohonan sendiri
  (kecuali Super Admin). Semasa lulus, stok ditolak dan harga seunit dibekukan dalam satu transaksi. Jika stok tidak cukup,
  permohonan ditolak (409) tanpa sebarang perubahan.
- **Lejar stok** (append-only): terima (pembelian, dengan no PO/invois), keluar (permohonan lulus), laras (kiraan stok, wajib sebab).
  Stok tidak boleh diubah terus dan tidak boleh negatif.
- **Kos**: kos bahan setiap defect dipapar di profil aset; dashboard menunjukkan kos 30 hari, permohonan menunggu dan stok rendah.
- Migrasi: `0003_alat_ganti.sql` (jadual baharu sahaja).

## Role

| Role | Boleh buat |
|---|---|
| Super Admin | Semua, termasuk urus pengguna, role, zon dan audit log |
| Admin | Urus data zon sendiri, agih tugasan, sahkan atau tolak kerja siap, import/eksport, katalog part, lulus dan rekod pembelian |
| Operator | Kerja di site untuk team sendiri: daftar tiang, rondaan, lapor defect, mula dan siapkan senggaraan, mohon dan terima part |
| Viewer | Lihat sahaja: peta, dashboard, profil, eksport |

Peraturan tambahan yang dikuatkuasakan di pelayan:

- Admin, Operator dan Viewer hanya nampak data zon sendiri. Data zon lain dilayan seperti tidak wujud (404).
- Operator hanya boleh ubah tiang dan tugasan team sendiri.
- Orang yang tanda kerja siap tidak boleh sahkan kerja itu sendiri (kecuali Super Admin).
- Pemohon part tidak boleh lulus permohonan sendiri (kecuali Super Admin). Harga diambil dari katalog pelayan, bukan dari klien.
- Mesti sentiasa ada sekurang-kurangnya seorang Super Admin aktif.
- Akaun baharu dan kata laluan yang diset semula wajib ditukar pada log masuk pertama.

Matriks penuh ada dalam aplikasi: Pengguna & Tetapan → Kebenaran role (`shared/types.ts`, `PERMS`).

## Seni bina

- **Satu Cloudflare Worker** (`worker/`): API Hono di `/api/*`, dan SPA React dihidang sebagai aset statik.
- **D1** (SQLite) untuk data, **R2** untuk gambar. Gambar dihidang melalui laluan yang menyemak sesi dan zon.
- **Sesi**: token rawak dalam kuki `HttpOnly`; hanya hash SHA-256 disimpan. Kata laluan: PBKDF2-SHA256, 100,000 iterasi.
- **Tiada kunci API**: tile peta dari OpenFreeMap (vektor) dan Esri World Imagery (satelit).

```
migrations/   skema D1
shared/       jenis, kebenaran, mesin stage, format SAVR, penjana data contoh (dikongsi API + UI)
worker/       API: auth, poles, defects, photos, purchases (part & pembelian), data (statistik/import/eksport), admin
src/          SPA: peta (src/map), halaman, komponen
tests/        unit (Vitest) dan hujung-ke-hujung (Playwright)
```

## Jalankan di komputer sendiri

Perlu Node 22.12 atau lebih baharu.

```bash
npm install
npm run build
npm run db:local
npm run seed:dev
npm run dev:api
```

Buka http://localhost:8787. `seed:dev` mencipta akaun ujian (kata laluan dicetak di terminal):
`superadmin`, `admin.sa`, `admin2.sa`, `op.alpha`, `op.bravo`, `viewer.sa`. Akaun ini untuk tempatan sahaja.

Log masuk sebagai `superadmin`, kemudian Pengguna & Tetapan → Data contoh → Jana data contoh.

Untuk ubah UI dengan muat semula pantas, jalankan `npm run dev` di terminal kedua dan buka http://localhost:5173.

## Ujian

```bash
npm run typecheck
npm test
npm run e2e
```

`npm run e2e` membina aplikasi, menyediakan pangkalan data D1 tempatan yang baharu dan menjalankan
ujian pelayar. Tile peta luar disekat semasa ujian, jadi ia tidak bergantung pada internet.

## Deploy ke Cloudflare

Sumber berikut sudah dicipta dalam akaun Cloudflare dan dirujuk dalam `wrangler.jsonc`:

- D1 `revotech-asset-tag-db` (skema `migrations/0001_init.sql` sudah dipasang, dengan satu akaun Super Admin).
  Migrasi baharu (cth. `0003_alat_ganti.sql`) dipasang dengan `npm run db:remote` sebelum deploy versi yang memerlukannya.
- R2 `revotech-asset-tag-photos`

Yang tinggal ialah deploy Worker `revotech-asset-tag`. Cara paling mudah ialah **Workers Builds**
(deploy automatik setiap kali push):

1. Dashboard Cloudflare → Workers & Pages → Create → Import a repository → pilih repo ini.
2. Nama projek mesti `revotech-asset-tag`. Build command: `npm run build`. Deploy command: `npx wrangler deploy`.
3. Pilih branch yang hendak di-deploy, kemudian Deploy.

Selepas siap, Cloudflare memaparkan alamat `https://revotech-asset-tag.<subdomain>.workers.dev`.

Alternatif dari komputer sendiri (selepas `npx wrangler login`):

```bash
npm run deploy
```

Jika skema berubah kemudian, tambah fail baharu dalam `migrations/` dan jalankan `npm run db:remote`.

Untuk cipta Super Admin tambahan secara manual (cth. jika terkunci di luar):

```bash
npm run hash -- "KataLaluanSementara123"
```

Masukkan hash itu ke jadual `users` dengan `role = 'super_admin'` dan `must_change_password = 1`.

## Data contoh

Kira-kira 1,500 tiang dan 530 lampu jalan (≈390 pada tiang TNB, ≈140 tiang lampu PBT) di sepanjang jalan sebenar Seksyen 25, Shah Alam. Geometri jalan dari
OpenStreetMap (© OpenStreetMap contributors, ODbL). Nama pencawang, nombor tiang dan defect adalah rekaan.
Padam di Pengguna & Tetapan → Data contoh bila data sebenar sudah masuk.

## Perkara yang perlu tahu

- **Imej satelit**: Esri World Imagery digunakan tanpa kunci API. Syarat penggunaan komersialnya perlu
  disemak sebelum sistem dijual kepada klien. Untuk tukar pembekal, ubah `SATELLITE` dalam `src/map/style.ts`
  dan senarai hos dalam `public/_headers`.
- **OpenFreeMap** percuma tetapi tiada jaminan perkhidmatan (SLA).
- **Pelan percuma Cloudflare** ada had: 10 ms CPU setiap permintaan (login PBKDF2 mungkin melebihi), dan
  100,000 baris ditulis sehari pada D1. Untuk kegunaan sebenar, pelan Workers Paid disyorkan.
- **Tiada mod offline**: operator perlukan talian internet di site.
- **Lupa kata laluan**: diset semula oleh Super Admin (tiada e-mel).
- Kemas kini "masa nyata" dibuat dengan semakan ringan setiap 20 saat, bukan WebSocket.
