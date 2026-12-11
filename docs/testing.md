# Verifikasi MotoCare

## Pemeriksaan sebelum PR

Gunakan Node.js 22 pada clone bersih. Instal dependensi dari lockfile tanpa `--force` atau `--legacy-peer-deps`:

```bash
npm ci
npm run typecheck
npm run test:ci
# Alternatif dua pemeriksaan di atas: npm run check
CI=1 EXPO_NO_TELEMETRY=1 npx --no-install expo install --check
CI=1 EXPO_NO_TELEMETRY=1 npx --yes expo-doctor
CI=1 EXPO_NO_TELEMETRY=1 npx --no-install expo export --platform android --output-dir dist/android
```

`npm run check` hanya menjalankan typecheck dan tes, bukan seluruh gate Expo. Jalankan dari awal setelah dependensi berubah; jangan mengubah lockfile hanya untuk menyembunyikan kegagalan CI. Jika Doctor menemukan versi native ganda, periksa dependency tree dan perbaiki secara kompatibel; jangan menonaktifkan pemeriksaannya.

| Pemeriksaan | Yang dibuktikan | Yang tidak dibuktikan |
| --- | --- | --- |
| Typecheck | Kesesuaian tipe TypeScript | Perilaku runtime/perangkat |
| Tes Jest/Expo | Regresi status, validasi/store, form/navigasi/lifecycle, planner/coordinator dan adapter dengan mock native | Pengiriman notifikasi OS, cold start native, instalasi APK |
| `expo install --check` | Kesesuaian versi dependensi dengan SDK | Keberhasilan build native |
| Expo Doctor | Diagnostik konfigurasi/dependensi saat dijalankan | Tidak adanya semua masalah native |
| Ekspor Android | Metro dapat menghasilkan bundle JavaScript/aset Android | APK, signing, instalasi atau distribusi |

Expo Doctor diambil melalui npx saat dijalankan; hasilnya dapat berubah meskipun lockfile tetap. CI tidak mengabaikan exit code pemeriksaan. Dokumen ini bukan laporan semua gate lulus dan tidak menetapkan jumlah tes yang harus selalu sama.

## Acuan perilaku yang diuji

- Startup menunggu hidrasi penyimpanan, bukan hanya durasi splash. Jika pembacaan gagal atau JSON rusak, splash menampilkan **Coba Lagi** untuk membaca ulang; tidak menghapus data atau melanjutkan dengan data kosong seolah pemulihan berhasil.
- Tanggal input memakai hari kalender lokal `YYYY-MM-DD`, valid dan tidak di masa depan. Urutan servis memakai hari lokal, termasuk untuk timestamp legacy; pada hari yang sama, KM terbesar menjadi acuan terbaru. Timestamp/ID lama tidak dimigrasikan atau ditulis ulang.
- Odometer non-negatif dan bilangan bulat aman; pembaruan tidak boleh menurun. Batas servis bilangan bulat positif aman. Riwayat antar-tanggal tidak boleh membalik urutan KM; menambah servis lama tidak menurunkan odometer saat ini.
- Aman memerlukan **KM <80% dan hari <75%**. Peringatan berlaku sebelum jatuh tempo jika salah satu ambang tercapai. Segera Ganti berlaku pada **KM ≥ batas atau hari ≥ batas**, termasuk tepat pada batas; tanpa riwayat valid juga Segera Ganti.
- Planner memakai awal hari lokal tanggal servis + batas hari efektif sebagai jatuh tempo absolut, dengan peringatan H-3. Tanggal mentah dan timestamp memakai parser ISO yang sama dengan status engine. Peringatan segera bila sisa ≤3 hari atau KM ≥80%; jika sudah urgent hanya fase jatuh tempo segera. Untuk fase baru yang belum dijadwalkan, deadline yang terlewati selama pemeriksaan izin/kanal dikirim sebagai immediate, bukan DATE lampau. Ambang 75% hari untuk warna status bukan pemicu jadwal H-3.
- Coordinator menunggu hidrasi, menyelaraskan perubahan store dan foreground, mempertahankan jadwal yang sama, dan menyimpan reservasi fase per siklus dengan kebijakan **no-replay/anti-duplikasi** di bawah. Field penyimpanan `receipts` berisi reservasi, bukan konfirmasi pengiriman atau bukti OS benar-benar menampilkan notifikasi.

Acuan implementasi: [`statusEngine.ts`](../src/utils/statusEngine.ts), [`validation.ts`](../src/utils/validation.ts), [`useAppStore.ts`](../src/store/useAppStore.ts), [`reminderPlanner.ts`](../src/services/reminderPlanner.ts), dan [`reminderCoordinator.ts`](../src/services/reminderCoordinator.ts).

## Kebijakan no-replay dan regresi pembatalan DATE

Pilihan yang disetujui: **“Hindari pengingat ganda; terima kemungkinan pengingat terlewat pada kondisi pembatalan yang ambigu.”** Ini bukan jaminan exactly-once maupun jaminan native at-most-once.

- Expo terpasang mengembalikan `Promise<void>` dari `cancelScheduledNotificationAsync`: sukses dapat berarti request dibatalkan atau identifier sudah tidak ada. DATE dapat terkirim saat menunggu pembatalannya sendiri, pembatalan request sebelumnya, atau pembacaan izin/pending. Snapshot pending bukan bukti belum terkirim; `getPresentedNotificationsAsync()` hanya membaca tray saat ini, bukan riwayat pengiriman yang tahan lama. Alert yang sudah ditampilkan lalu dihapus tanpa diketuk dapat menghasilkan tray kosong dan tanpa response.
- Reservasi DATE yang cocok hanya dihapus jika pembatalan selesai ketika **`fireAt > Date.now()`**, memakai waktu live setelah `await`. Penghapusan yang sah dipersist sebelum guard revisi dapat keluar. Jika acknowledgement tiba tepat pada atau setelah deadline, reservasi fase pada siklus yang sama tetap disimpan; pruning juga memakai waktu live, bukan waktu awal rekonsiliasi.
- Konsekuensi yang diterima: catch-up dapat terlewat bila pembatalan benar-benar menang, termasuk jika OS menghapus DATE **sebelum** deadline tetapi acknowledgement baru diterima **setelah** deadline. Rename, toggle mati/aktif, foreground, dan cleanup/remount tidak memutar ulang fase ambigu itu. Tidak ada polling, masa tunggu/grace window, atau klaim bahwa acknowledgement membuktikan non-delivery.
- Catch-up biasa tetap berlaku untuk fase baru tanpa reservasi dan DATE baru yang melewati deadline saat persiapan izin/kanal. Pembatalan yang selesai dan reservasinya dihapus **sebelum** deadline juga tetap memungkinkan catch-up saat pengingat diaktifkan lagi setelah deadline.
- AsyncStorage dan dispatch native tidak transaksional. Jika aplikasi berhenti setelah reservasi tersimpan tetapi sebelum dispatch, alert dapat terlewat. Reservasi tidak membuktikan delivery; keberhasilan scheduling/cancellation dan tes mock tidak menjamin presentasi, ketepatan waktu, atau jumlah pengiriman OS.

Regresi permanen memakai coordinator, planner, service, dan store asli dengan batas storage/native yang dimock. Dua kasus DATE yang terkirim selama pembatalannya sendiri (rename dan disable/remount/reenable) **RED** dengan dua pengiriman, bukan satu. Spesifikasi lama yang menuntut catch-up untuk pembatalan ambigu diganti secara eksplisit menjadi nol replay dengan reservasi tetap tersimpan. RED awal menghasilkan 10 kegagalan assertion; setelah guard pembatalan diperbaiki saja, uji pruning pada deadline 0 ms dan +1 ms masih RED, sehingga pemeriksaan waktu live saat pruning juga diperlukan. Batas -1 ms tetap menghapus reservasi; invalidasi pembatalan sebelum deadline tetap tersimpan meski revisi lama berhenti sebelum final save.

`tests/reminderCancellationPolicy.test.ts` membandingkan dua histori native tersembunyi dengan seluruh call/return JavaScript dan storage yang identik, termasuk probe tray `[]`: pembatalan menang menghasilkan **nol** pengiriman due (miss yang diterima), sedangkan delivery menang menghasilkan **satu** pengiriman native. Keduanya tidak menambah immediate/replay, termasuk setelah foreground, toggle, dan remount. Tes ini tidak mengasumsikan tray kosong sebagai bukti non-delivery.

Jalankan pemeriksaan reminder dan matriks zona waktu dengan Node.js 22:

```bash
node node_modules/jest/bin/jest.js --ci --runInBand --runTestsByPath tests/reminderCoordinator.test.ts tests/reminderCancellationPolicy.test.ts tests/reminderPlanner.test.ts tests/notificationService.test.ts
for tz in Asia/Jakarta UTC America/Los_Angeles; do
  TZ="$tz" node node_modules/jest/bin/jest.js --ci --runInBand --runTestsByPath tests/reminderCoordinator.test.ts tests/reminderCancellationPolicy.test.ts || exit 1
done
```

Untuk merekam JSON trace pasangan, set `MOTOCARE_REMINDER_EVIDENCE_DIR` ke direktori bukti yang sudah ada di luar source; tanpa variabel itu tes tidak menulis artefak pasangan. Verifikasi kandidat setelah perubahan: empat suite reminder/adapter lulus (65 tes); dua suite coordinator/policy lulus (44 tes) di masing-masing tiga zona waktu di atas; seluruh Jest lulus (19 suite, 238 tes), dan `tsc --noEmit --pretty false` lulus. Jest masih mengeluarkan peringatan deprecation `shadow*` dari React Native Web pada Settings; tidak disembunyikan atau diubah dalam perbaikan reminder ini. Ini bukti regresi otomatis saja, **bukan** validasi pengiriman perangkat, persetujuan rilis, atau penutupan checklist native berikut. Review independen akhir dan validasi native masih diperlukan.

## Checklist smoke test native Android — belum diverifikasi

Gunakan development build/native build pada perangkat/emulator yang sesuai, bukan hanya Expo Go. `android/` dan `ios/` baru dibuat oleh prebuild; ekspor bundle tidak membuatnya. SDK dan toolchain lokal kini disiapkan melalui [prosedur build](android-release.md); ketersediaan alat atau APK tidak membuktikan instalasi, pengiriman notifikasi, ataupun pemeriksaan perangkat di bawah sudah dijalankan.

- [ ] Instal build dari commit yang dicatat; catat model perangkat, versi Android, mode build, zona waktu, dan izin OS. Jangan gunakan APK Drive lama sebagai bukti revisi baru.
- [ ] Selesaikan onboarding; tambah kendaraan dengan tanggal servis historis dan KM yang benar. Tutup/buka aplikasi dan pastikan data serta kendaraan aktif pulih tanpa salah masuk onboarding.
- [ ] Dengan kendaraan A aktif, buka detail/catat servis kendaraan B. Pastikan perubahan hanya memengaruhi B. Tolak tanggal masa depan/tidak valid, desimal/negatif, KM menurun, dan riwayat yang tidak konsisten.
- [ ] Masukkan servis lama setelah servis baru; pastikan acuan terbaru dan odometer tidak mundur. Periksa status tepat pada ambang 80% KM, 75% hari, dan batas servis, serta pergantian hari saat aplikasi dibuka kembali.
- [ ] Beri/tolak izin notifikasi; cek kanal Android dan pembatasan baterai. Penolakan tidak boleh menyebabkan crash atau permintaan izin berulang setiap peluncuran. Uji pemberian/pencabutan izin dari pengaturan OS dan kembali ke aplikasi.
- [ ] Aktifkan pengingat lalu **Simpan Pengaturan**. Pada data uji, cek fase H-3 dan jatuh tempo dari tanggal servis absolut, peringatan segera dalam H-3/≥80% KM, dan fase urgent segera. Buka ulang/foreground berulang: jadwal tidak bergeser dan fase yang sama tidak diputar ulang.
- [ ] Ubah KM manual hingga warning/urgent; ubah batas global/override; tambah/hapus servis. Pastikan jadwal diselaraskan ke siklus yang benar. Matikan dan simpan pengingat, hapus kendaraan, lalu reset: tidak ada jadwal kendaraan lama yang tertinggal.
- [ ] Ketuk pengingat kendaraan B saat A aktif, aplikasi di latar, dan cold start. Pastikan masuk form servis B setelah data/navigasi siap. Payload kendaraan yang sudah dihapus tidak boleh merusak navigasi.
- [ ] Uji tes notifikasi secara terpisah dari pengingat otomatis. Pratinjau alert ketika native tidak tersedia bukan sukses pengiriman notifikasi OS. Periksa pengiriman nyata di foreground/latar, setelah restart perangkat, dan dampak force-stop/penghemat baterai; jangan menjanjikan waktu presisi dari hasil mock.

Jangan menguji perpindahan tanggal atau reset pada data pribadi tanpa cadangan. Catat hasil aktual, kegagalan, dan screenshot/log; checklist yang belum dicentang tidak berarti lulus.

## Batas rilis

Quality workflow hanya membuat bundle di runner; tidak ada artefak APK, signing, upload binary, atau pengujian perangkat. Release workflow memanggil gate yang sama dan hanya membuat draft untuk tag stabil berbentuk `vMAJOR.MINOR.PATCH`. Tag tidak valid gagal validasi; dispatch dari branch tidak membuat draft. Tidak ada Expo/EAS token yang diperlukan oleh workflow ini. Publikasi dan distribusi memerlukan keputusan manual terpisah setelah bukti native tersedia.
