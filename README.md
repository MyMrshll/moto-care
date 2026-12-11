<div align="center">

<img src="assets/motocare-logo.png" alt="MotoCare Logo" width="120" height="120" />

# MotoCare

Pengingat ganti oli motor berdasarkan kilometer dan tanggal servis.

[![Expo](https://img.shields.io/badge/Expo-54-000020?logo=expo&logoColor=white)](https://expo.dev)
[![React Native](https://img.shields.io/badge/React%20Native-0.81.5-61DAFB?logo=react&logoColor=white)](https://reactnative.dev)
[![License](https://img.shields.io/badge/License-GPL--3.0--or--later-blue.svg)](LICENSE)

**v1.1.1-rc.1** · Kandidat uji Android · `com.motocare.app`

</div>

## Cara kerja

MotoCare bersifat **local-first**: kendaraan, riwayat oli, kendaraan aktif, dan pengaturan disimpan di perangkat melalui Zustand + AsyncStorage. Tidak ada akun, backend, atau sinkronisasi cloud. Pencatatan dan perhitungan status dapat digunakan offline; reset data atau menghapus data aplikasi dapat menghilangkan catatan. Ekspor/backup belum tersedia.

- Kelola beberapa motor, odometer, dan riwayat servis masing-masing.
- Batas bawaan: **2.500 km / 60 hari**; batas khusus kendaraan mengungguli pengaturan global.
- KM diperbarui **manual**, bukan dari GPS atau sensor kendaraan.
- Pengingat memakai notifikasi lokal perangkat, bukan push dari server.

### Tanggal dan validasi

Isi **tanggal servis sebenarnya** dalam format `YYYY-MM-DD`, termasuk saat mendaftarkan motor dengan servis lama. Tanggal harus valid dan tidak di masa depan. Catatan terbaru ditentukan dari hari kalender lokal, bukan waktu input atau jam pada timestamp lama; pada hari yang sama, KM tertinggi dipilih.

KM harus bilangan bulat non-negatif yang aman, tanpa desimal; batas KM/hari harus bilangan bulat positif yang aman. KM servis awal tidak boleh melebihi odometer saat ini. Odometer hanya boleh naik atau tetap. Riwayat antar-tanggal harus konsisten: servis lebih lama tidak boleh ber-KM lebih tinggi daripada servis yang lebih baru. Menambahkan riwayat lama tidak menurunkan odometer; catatan dengan KM lebih tinggi dapat menaikkannya.

### Status oli

KM terpakai dihitung dari odometer dikurangi KM servis terakhir; usia oli memakai selisih hari kalender.

| Status | Kondisi |
| --- | --- |
| **Aman** | KM terpakai **<80%** batas KM **dan** usia oli **<75%** batas hari. |
| **Peringatan** | Belum Segera Ganti, tetapi KM terpakai **≥80%** batas KM **atau** usia oli **≥75%** batas hari. |
| **Segera Ganti** | KM terpakai **≥** batas KM **atau** usia oli **≥** batas hari. Tanpa catatan servis yang valid, status juga Segera Ganti. |

### Kebijakan pengingat

- Jatuh tempo = tanggal servis terakhir + batas hari efektif. Fase peringatan dijadwalkan **H-3**, lalu fase jatuh tempo pada **tanggal absolut** tersebut, dengan acuan awal hari lokal; membuka ulang aplikasi tidak menggeser jadwal menjadi beberapa hari dari sekarang.
- Jika tersisa ≤3 hari atau KM terpakai mencapai ≥80% batas KM, peringatan dapat dijadwalkan segera. Jika batas KM/hari sudah tercapai, atau belum ada catatan servis valid, hanya fase jatuh tempo yang dijadwalkan segera. Ambang warna status 75% hari tidak sama dengan jadwal notifikasi H-3.
- Jadwal diselaraskan setelah data lokal selesai dimuat, perubahan data/pengaturan, dan saat aplikasi aktif kembali. Fase yang sudah tercatat untuk siklus servis yang sama tidak diputar ulang setiap kali aplikasi dibuka. Mengganti servis/batas, menghapus kendaraan/riwayat, mematikan pengingat, atau reset memicu penyesuaian/pembatalan jadwal yang tidak relevan.
- Pengingat memerlukan onboarding selesai, pengaturan aktif, dan izin OS. Permintaan izin otomatis dilakukan secara kontekstual, bukan setiap peluncuran; pengaturan memberi kesempatan meminta izin secara eksplisit. **Simpan Pengaturan** untuk menerapkan perubahan.
- KM hanya diperiksa dari angka yang dimasukkan pengguna; tidak ada pemantauan KM di latar belakang. Waktu/tampilan notifikasi bergantung pada OS, izin, kanal notifikasi, dan pembatasan baterai. Tes notifikasi atau ekspor bundle bukan bukti pengingat otomatis sudah diterima di perangkat.
- Kandidat memilih **anti-replay**: jika pembatalan selesai setelah waktu pengingat lewat, reservasi dipertahankan karena API tidak dapat memastikan apakah OS sempat mengirimnya. Fase itu tidak dikirim ulang, termasuk setelah aplikasi dibuka kembali. Akibatnya, pengingat yang sebenarnya berhasil dibatalkan dapat terlewat; ini trade-off yang diterima untuk menghindari pengiriman ulang pada kondisi ambigu, bukan jaminan exactly-once atau bukti notifikasi sudah tampil. Pengingat baru yang belum pernah dijadwalkan dan pembatalan yang selesai sebelum deadline tetap memiliki jalur catch-up biasa.

## Pengembangan

Gunakan **Node.js 22** dan npm. Expo CLI dijalankan dari dependensi proyek; tidak perlu instalasi Expo CLI global.

```bash
git clone https://github.com/MyMrshll/moto-care.git
cd moto-care
nvm install 22
nvm use 22
npm ci
npm start
# Alternatif: buka klien Android melalui Expo dev server
npm run android
```

`npm run android` tidak membangun APK. Expo Go berguna untuk pratinjau UI, tetapi bukan dasar verifikasi notifikasi native. Web tidak mendukung pengingat native; alert pratinjau dalam aplikasi bukan notifikasi sistem.

### Verifikasi lokal

```bash
npm run typecheck
npm run test:ci
# Gabungan keduanya: npm run check
CI=1 EXPO_NO_TELEMETRY=1 npx --no-install expo install --check
CI=1 EXPO_NO_TELEMETRY=1 npx --yes expo-doctor
CI=1 EXPO_NO_TELEMETRY=1 npx --no-install expo export --platform android --output-dir dist/android
```

Expo Doctor diambil saat perintah dijalankan, bukan dikunci di `package-lock.json`. Jangan menutupi kegagalan dengan `--force`, `--legacy-peer-deps`, atau mengabaikan exit code. Tes memakai adapter/mock native; bundle Android berisi JavaScript/aset, **bukan APK**. Lihat [cakupan dan checklist perangkat](docs/testing.md).

### Build native dan artefak

`android/` dan `ios/` **tidak di-check-in**. Direktori native dibuat melalui `expo prebuild` (atau otomatis oleh `expo run:android`), sehingga instruksi `cd android` belum berlaku pada clone baru. Untuk development build lokal, siapkan Android SDK, emulator/perangkat, dan JDK yang sesuai sebelum menjalankan:

```bash
npx --no-install expo run:android
```

Profil `preview` dan `production` di `eas.json` meminta APK, tetapi konfigurasi tersebut **bukan bukti** build EAS, signing, instalasi, atau smoke test native berhasil. Build lokal kandidat rilis memakai [prosedur Android](docs/android-release.md), termasuk menonaktifkan signing debug bawaan sebelum signing terpisah. Lihat laporan artefak untuk hasil aktual; kandidat ini belum disetujui sebagai rilis stabil dan checklist perangkat masih belum diverifikasi.

APK historis memakai sertifikat Android Debug yang berbeda dari kunci rilis. Pembaruan langsung dapat ditolak Android. **Jangan mencopot aplikasi atau menghapus data untuk memaksa pembaruan**; ekspor/backup belum tersedia. Gunakan perangkat uji terpisah tanpa data penting.

[APK historis di Google Drive](https://drive.google.com/file/d/1mQfdbqReWu5T5ocjyLxXPBQFvXgNrXzB/view?usp=sharing) bukan artefak pengembangan terbaru. Jangan menganggap tautan itu mewakili kode atau hasil verifikasi saat ini.

## CI dan rilis

- `.github/workflows/quality.yml` berjalan pada push/PR dan dapat dipanggil ulang (`workflow_call`): Node 22 → `npm ci` → typecheck → tes CI → pemeriksaan dependensi Expo → Expo Doctor → ekspor bundle Android. Kegagalan menghentikan job; token hanya memiliki `contents: read`.
- `.github/workflows/release.yml` memakai quality workflow yang sama. Hanya tag versi `vMAJOR.MINOR.PATCH` yang boleh membuat **draft** setelah semua gate berhasil. Pemanggilan manual dari branch hanya memeriksa kualitas, tidak membuat rilis.
- Workflow tidak membangun/menandatangani APK, mengunggah binary, atau memublikasikan rilis produksi. Draft memerlukan peninjauan manual dan bukti pengujian perangkat sebelum distribusi.

## Struktur singkat

```text
src/components/   Komponen UI
src/screens/      Layar aplikasi
src/navigation/   Navigasi
src/store/        State dan penyimpanan lokal
src/services/     Planner, sinkronisasi, adapter notifikasi
src/utils/        Status dan validasi
src/hooks/        Lifecycle/status layar
tests/            Tes otomatis dengan Jest/Expo
docs/testing.md   Cakupan verifikasi dan smoke test native
```

## Kontribusi dan lisensi

Buka issue atau pull request dengan langkah reproduksi dan hasil pemeriksaan lokal; pisahkan bukti tes mock, ekspor bundle, dan tes perangkat.

**© 2026 Ferta Junindi (MyMrshll).**

MotoCare dilisensikan di bawah **GNU General Public License versi 3 atau versi lebih baru** (`GPL-3.0-or-later`), mengikuti pemberian izin yang sudah ada dalam proyek. Lihat teks lengkap di [LICENSE](LICENSE) dan pemberitahuan hak cipta di [COPYRIGHT](COPYRIGHT).

Anda dapat menggunakan, menyalin, memodifikasi, dan mendistribusikan MotoCare sesuai ketentuan GPL. Saat mendistribusikan versi yang tercakup GPL, pertahankan pemberitahuan hak cipta/lisensi dan penuhi kewajiban penyediaan kode sumber yang sesuai. Perangkat lunak disediakan **tanpa jaminan**, sejauh diizinkan hukum. Dependensi pihak ketiga tetap mengikuti hak cipta dan lisensi masing-masing.

Copyright, ringkasan lisensi, dan tautan teks GPL juga tersedia pada halaman **Pengaturan** aplikasi. Tautan eksternal memerlukan browser dan koneksi internet; file `LICENSE` dapat dibaca secara offline dari kode sumber.
