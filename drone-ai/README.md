# Pemproses pemeriksaan Revotech

Fungsi manual beroperasi tanpa GPU. Worker menghantar ID tugasan ke Queue apabila DRONE_AI_TOKEN ditetapkan. Pengguna Queue mengaktifkan tugasan dalam D1. Pemproses GPU mengambil satu tugasan dengan pajakan 15 minit, membaca media melalui Worker dan melapor kemajuan. Tiga kegagalan membawa kepada cubaan semula melalui menu Pemeriksaan AI.

## Latihan dan penerimaan

Pasang Python 3.11 atau 3.12, PyTorch untuk GPU hos, FFmpeg dan ffprobe. Jalankan arahan dari direktori ini dalam persekitaran Python berasingan.

```sh
python -m pip install -r requirements.txt
python processor.py train /models/base.pt /data/inspection.yaml
python processor.py validate /models/best.pt /data/inspection.yaml
```

Gunakan set pengesanan objek YOLO dengan train, val dan test berasingan mengikut lokasi dan penerbangan. Tetapkan names dalam YAML kepada senarai berikut mengikut turutan ID bermula daripada sifar.

```yaml
names: [TIANG_CONDONG, TIANG_REPUT, TIANG_PATAH, LAMPU_PADAM, LAMPU_LANTERN, LAMPU_KABEL, PENGALIR_MIDSPAN, PENGALIR_KAWASAN, SUHU]
```

Sertakan contoh positif beranotasi dan negatif tanpa kotak yang disahkan pegawai bagi setiap kelas. Gunakan bingkai video pada 6 fps, foto terorientasi EXIF dan TIFF Float32 satu saluran dengan tag ImageDescription tepat unit=Celsius. Eksport data radiometrik menggunakan perisian kamera yang ditentukur. Untuk latihan terma, tukarkan setiap matriks suhu kepada imej kelabu melalui normalisasi min–maks seperti fungsi frames. Simpan fail asal bagi semakan bacaan. Kelas SUHU mengesan pola haba relatif. Semak bacaan maksimum pada aset sebenar. Kelas LAMPU_PADAM merangkumi bingkai lampu gelap pada waktu malam. Sahkan kelipan melalui video asal.

Semak kategori.json dan matriks kekeliruan dalam direktori validasi. Nilai precision, recall, mAP50 serta positif dan negatif palsu mengikut kelas. Uji juga ketepatan padanan aset, kelipan pada klip lengkap dan bacaan terma menggunakan peralatan sebenar. Rekod masa GPU, saiz storan dan kos per misi. Dapatkan kelulusan operasi untuk versi model dan kos berdasarkan hasil ini.

## Operasi

Gunakan hos terasing dengan storan sementara yang cukup untuk satu rakaman (sehingga 20 GB). Tetapkan REVOTECH_URL kepada asal HTTPS sistem, DEVICE kepada indeks GPU, APPROVED_MODEL_SHA256 kepada SHA-256 fail pemberat yang diluluskan. Tetapkan DRONE_AI_TOKEN rawak sekurang-kurangnya 32 aksara pada hos dan melalui wrangler secret put DRONE_AI_TOKEN pada Worker. Jangan simpan rahsia dalam Git.

```sh
python processor.py serve /models/best.pt
```

Semak muat naik ujian dan keputusan dalam Pemeriksaan AI. Bagi fail lama gunakan Jalankan analisis. Semak tugasan yang lama berstatus Menunggu pemproses pada hos GPU. Untuk menghentikan analisis baharu, nyahaktifkan rahsia Worker dan hentikan pemproses. Rakaman, penemuan dan sejarah yang sudah disimpan kekal dalam R2 dan D1.
