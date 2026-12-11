# Triage dependensi kandidat 1.1.1-rc.1

Audit registry pada 11 Desember 2026 melaporkan **43 paket rentan: 4 high, 39 moderate, 0 critical**. Ini bukan 43 exploit APK dan bukan bukti aplikasi aman. Lockfile tidak diregenerasi untuk menyembunyikan hasil dan `npm audit fix --force` tidak digunakan.

## Empat paket high

| Paket terpasang | Jalur yang diverifikasi | Batas keterpaparan kandidat |
|---|---|---|
| `image-size` 1.2.1 | `metro` → `image-size` | Pembaca metadata aset pada bundler; input tak dipercaya dapat memicu infinite-loop/DoS. Aset build harus berasal dari sumber yang ditinjau. |
| `postcss` 8.4.49 | `@expo/metro-config` → `postcss` | Pemrosesan CSS/source map pada tooling; advisory mencakup file-read/path traversal dan output CSS. Jangan membangun CSS/source map dari input tak dipercaya. |
| `tar` 7.5.24 | `expo` → `@expo/cli` → `tar` | Ekstraksi arsip oleh CLI; advisory mencakup path/symlink traversal dan DoS. Jangan mengekstrak arsip tak dipercaya atau menganggap folder output sebagai boundary keamanan. |
| `ws` 7.5.11 di bawah `react-devtools-core` | `react-native` → `react-devtools-core` → `ws` | Komponen developer tools. React Native memuatnya di dalam guard `__DEV__`; jangan membuka server development/debug ke jaringan publik. |

Jalur diperiksa dengan `npm explain` pada cache dependency yang dipakai. Source map ekspor **produksi Android** diperiksa untuk `node_modules/image-size/`, `postcss/`, `tar/`, `ws/`, dan `react-devtools-core/`: tidak ditemukan modul dari lima paket tersebut. Karena itu, temuan high tersebut tidak terbukti berada dalam JavaScript runtime ekspor ini. Pemeriksaan ini tidak mencakup semua kode native, kode dinamis, dependensi yang disusupi, atau keberhasilan perangkat. Verifikasi serupa perlu diulang ketika dependency atau konfigurasi bundling berubah.

## Keputusan kandidat

- Temuan tidak ditutup sebagai fixed. Pembaruan dependency/tooling tetap dibutuhkan untuk rilis stabil; perubahan mayor Expo bukan langkah sampingan yang aman untuk percobaan rilis ini.
- Kandidat hanya untuk pengujian terbatas. Jangan menerima aset/arsip/CSS remote tak dipercaya selama build dan jangan memublikasikan development server sebagai layanan produksi.
- Jalankan kembali `npm audit --json` pada clone bersih sebelum keputusan stable. Audit bergerak mengikuti registry; jumlah temuan dapat berubah tanpa perubahan lockfile.
- Pemasangan, penyimpanan data, permission, serta notifikasi foreground/background/reboot belum terbukti hanya dengan tes mock dan source map. Ikuti [checklist native](testing.md).

Advisory utama: [image-size](https://github.com/advisories/GHSA-5p2g-fcmc-qvqq), [PostCSS](https://github.com/advisories/GHSA-fxqj-rqcc-2cmp), [tar](https://github.com/advisories/GHSA-mhqm-9wj8-w7r4), dan [ws](https://github.com/advisories/GHSA-37g9-w4hg-h9qr). Laporan JSON lengkap dan source map berada di bukti verifikasi pengembang; bukan materi yang perlu dipasang pada ponsel.
