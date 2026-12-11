# Build APK kandidat rilis Android

Dokumen ini menjelaskan langkah build; bukan laporan bahwa APK sudah diuji perangkat atau disetujui stabil. Kandidat memakai versi `1.1.1-rc.1`, `versionCode=3`, dan package tetap `com.motocare.app`.

## Prasyarat

- Node.js 22, npm, dan instalasi bersih `npm ci` dari lockfile.
- JDK **17** tersedia untuk toolchain Kotlin React Native. Java 21 sebagai Java sistem saja tidak memenuhi permintaan toolchain 17.
- Android SDK dengan platform 36, build-tools 36.0.0, NDK 27.1.12297006, dan CMake 3.22.1. Setel `ANDROID_HOME`/`ANDROID_SDK_ROOT` sesuai mesin.
- Keystore rilis milik pemilik aplikasi dan berkas password lokal berizin terbatas. Jangan membuat ulang/mengganti key untuk pembaruan rilis yang sudah memakai key tersebut. Jangan memasukkan key, password, `.env`, `local.properties`, atau state autentikasi ke source/archive publik.

## Gate sumber

```sh
npm ci
npm run typecheck
npm run test:ci
CI=1 EXPO_NO_TELEMETRY=1 node node_modules/expo/bin/cli install --check
CI=1 EXPO_NO_TELEMETRY=1 npx --yes expo-doctor
CI=1 EXPO_NO_TELEMETRY=1 node node_modules/expo/bin/cli export --platform android --output-dir dist/android
```

Catat commit sumber yang benar-benar dibangun. Bundle export bukan APK dan tes mock bukan uji perangkat. Jangan mengganti lockfile memakai `npm audit fix --force`; triage advisory tooling dan runtime secara terpisah.

## Build unsigned, lalu signing terpisah

Perintah berikut berasal dari root proyek, setelah semua gate sumber selesai:

```sh
CI=1 EXPO_NO_TELEMETRY=1 node node_modules/expo/bin/cli prebuild --platform android --no-install
node scripts/prepare-android-release.cjs
(cd android && ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a --max-workers=1 --no-daemon --console=plain)
mkdir -p dist/release
"$ANDROID_HOME/build-tools/36.0.0/zipalign" -P 16 -f -v 4 \
  android/app/build/outputs/apk/release/app-release-unsigned.apk \
  dist/release/motocare-v1.1.1-rc.1-arm64-aligned.apk
```

`prepare-android-release.cjs` menonaktifkan signing debug bawaan pada varian release. Skrip memvalidasi **SHA-256 seluruh isi** `android/app/build.gradle` hasil transformasi terhadap dua snapshot Expo SDK 54 yang telah ditinjau, bukan sekadar awalan blok signing. Snapshot mendukung template default dan variasi pembatasan worker Metro di bawah. Konfigurasi tambahan, assignment signing berikutnya, perubahan versi/format, atau template lain gagal tertutup; tinjau ulang dan perbarui snapshot/test sebelum menerimanya. Pemeriksaan ini tidak mengevaluasi plugin/file Gradle lain dan tidak menggantikan pemeriksaan APK final.

Pada mesin dengan memori terbatas, worker Gradle tidak membatasi worker Metro. Sebelum assembly, tambahkan dua baris berikut tepat setelah baris `bundleCommand` pada blok `react` di `android/app/build.gradle`, lalu jalankan lagi preparation guard. Ini adalah variasi terbatas yang digunakan pada build lokal kandidat:

```groovy
    bundleCommand = "export:embed"
    // Bound Metro workers separately from Gradle to avoid build-time memory pressure.
    extraPackagerArgs = ["--max-workers", "2"]
```

```sh
node scripts/prepare-android-release.cjs
# Opsional: isolasi tahap JS sebelum assembly penuh.
(cd android && ./gradlew :app:createBundleReleaseJsAndAssets -PreactNativeArchitectures=arm64-v8a --max-workers=1 --no-daemon --console=plain)
```

Jalankan preparation guard kembali setiap selesai prebuild; jangan melewatinya jika template ditolak. Keystore tidak dibaca Gradle; lakukan signing setelah zipalign memakai path lokal melalui environment, bukan nilai password di command line:

```sh
: "${MOTOCARE_KEYSTORE:?Set path ke keystore rilis}"
: "${MOTOCARE_STOREPASS_FILE:?Set path ke berkas password lokal}"
: "${MOTOCARE_KEY_ALIAS:?Set alias sertifikat yang sudah diverifikasi}"
"$ANDROID_HOME/build-tools/36.0.0/apksigner" sign \
  --ks "$MOTOCARE_KEYSTORE" --ks-key-alias "$MOTOCARE_KEY_ALIAS" \
  --ks-pass "file:$MOTOCARE_STOREPASS_FILE" \
  --out dist/release/motocare-v1.1.1-rc.1-arm64.apk \
  dist/release/motocare-v1.1.1-rc.1-arm64-aligned.apk
"$ANDROID_HOME/build-tools/36.0.0/apksigner" verify --verbose --print-certs \
  dist/release/motocare-v1.1.1-rc.1-arm64.apk
"$ANDROID_HOME/build-tools/36.0.0/zipalign" -c -P 16 -v 4 \
  dist/release/motocare-v1.1.1-rc.1-arm64.apk
"$ANDROID_HOME/build-tools/36.0.0/aapt" dump badging \
  dist/release/motocare-v1.1.1-rc.1-arm64.apk
(cd dist/release && sha256sum motocare-v1.1.1-rc.1-arm64.apk > motocare-v1.1.1-rc.1-arm64.sha256)
```

Jika key memiliki password terpisah, tambahkan `--key-pass file:<path-lokal>`; jangan mencetak nilainya. Jangan mengganti kegagalan signing dengan sertifikat debug. Distribusikan hanya APK final, bukan unsigned/aligned intermediate atau key.

## Batas distribusi

- Gunakan label **prerelease/kandidat uji**, bukan stabil, selama checklist native di [testing.md](testing.md) belum dijalankan.
- APK historis v1.1.0 memakai sertifikat Android Debug. Sertifikat rilis berbeda, sehingga Android dapat menolak pembaruan langsung. Jangan menyuruh pengguna uninstall/clear data untuk mengatasinya: data lokal belum memiliki ekspor/backup. Gunakan perangkat uji terpisah tanpa catatan penting.
- Sertakan corresponding source lengkap, lockfile, skrip build ini, `LICENSE`, dan `COPYRIGHT`; catat hash APK dan sumber. Jangan hanya menautkan main lama jika binary berasal dari kandidat baru.
- Jika didistribusikan melalui landing, sediakan URL berkas statis versi tertentu dengan attachment header, checksum yang memakai nama berkas yang benar, dan akses sumber setara. Uji unduhan anonim serta hash byte yang dibaca kembali dari deployment.
- Workflow lama bukan pipeline APK. Token GitHub tanpa scope `workflow` tidak dapat memublikasikan modifikasi workflow; jangan menggunakan akun lain tanpa izin atau mengklaim pipeline remote lulus. Publikasi manual harus eksplisit `prerelease=true`, `make_latest=false`, dan berasal dari source yang dicatat.
