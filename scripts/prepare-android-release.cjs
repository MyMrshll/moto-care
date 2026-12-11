'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const generatedReleaseSigning = `        release {
            // Caution! In production, you need to generate your own keystore file.
            // see https://reactnative.dev/docs/signed-apk-android.
            signingConfig signingConfigs.debug`;
const unsignedReleaseSigning = `        release {
            // Build unsigned here; align and sign separately with the private release key.
            // Never distribute the generated debug signing certificate as a release.
            signingConfig null`;

// Exact reviewed Expo SDK 54 MotoCare app/build.gradle snapshots, after the replacement below.
// Whitelist the WHOLE file: even an already-prepared prefix cannot vouch for later
// overrides, alternate Groovy syntax, or another buildTypes/release block. Any edit
// (including version/formatting changes) requires reviewing and re-pinning the snapshot.
// This is not a Groovy parser or verification of plugins, other files, or the final APK.
const supportedUnsignedGradleSha256 = new Set([
  'c9208742e377dd12634c34fde02f16441e40e55dfb6963aaafed14544cc1c977', // Expo default
  'ee8ea1e87f08c8f35de0842740d25b421c7333de3125bfb3b28bda30cbb4a3e4', // Metro worker limit
]);

function makeUnsignedReleaseGradle(source) {
  const prepared = source.replace(generatedReleaseSigning, unsignedReleaseSigning);
  if (!supportedUnsignedGradleSha256.has(createHash('sha256').update(prepared, 'utf8').digest('hex'))) {
    throw new Error('Unknown release signing template; refusing to prepare unreviewed Gradle source');
  }
  return prepared;
}

module.exports = { makeUnsignedReleaseGradle };

if (require.main === module) {
  const target = path.resolve(__dirname, '../android/app/build.gradle');
  const original = fs.readFileSync(target, 'utf8');
  const prepared = makeUnsignedReleaseGradle(original);
  if (prepared !== original) fs.writeFileSync(target, prepared);
  console.log('Android release signing: unsigned, awaiting explicit zipalign/apksigner');
}
