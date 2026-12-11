/**
 * SettingsScreen — Pengaturan batas KM, waktu, notifikasi
 */

import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Switch, Alert, Linking, Pressable, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '../theme/colors';
import { typography } from '../theme/typography';
import { layout, spacing } from '../theme/spacing';
import { InputField } from '../components/InputField';
import { ActionButton } from '../components/ActionButton';
import { useAppStore } from '../store/useAppStore';
import { notificationService } from '../services/notificationService';
import appConfig from '../../app.json';

const GPL_LICENSE_URL = 'https://www.gnu.org/licenses/gpl-3.0.html';
// React Native Web renders View + href as an anchor with browser-native navigation.
const LicenseLink = Platform.OS === 'web' ? View : Pressable;

export function SettingsScreen() {
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const resetAll = useAppStore((s) => s.resetAll);
  const vehicles = useAppStore((s) => s.vehicles);

  const [kmLimit, setKmLimit] = useState(settings.kmLimit.toString());
  const [dayLimit, setDayLimit] = useState(settings.dayLimit.toString());
  const [notifEnabled, setNotifEnabled] = useState(settings.notificationEnabled);
  const [permissionPending, setPermissionPending] = useState(false);
  const permissionRequest = useRef(0);

  useEffect(() => () => { permissionRequest.current += 1; }, []);

  useEffect(() => {
    permissionRequest.current += 1;
    setPermissionPending(false);
    setKmLimit(settings.kmLimit.toString());
    setDayLimit(settings.dayLimit.toString());
    setNotifEnabled(settings.notificationEnabled);
  }, [settings]);

  async function handleNotificationToggle(enabled: boolean) {
    const request = ++permissionRequest.current;
    if (!enabled) {
      setNotifEnabled(false);
      setPermissionPending(false);
      return;
    }

    setPermissionPending(true);
    let granted = false;
    try {
      granted = await notificationService.requestPermissions();
    } catch {
      // Keep the toggle off if the platform cannot request permission.
    }
    if (request !== permissionRequest.current) return;
    setPermissionPending(false);
    setNotifEnabled(granted);
    if (!granted) {
      Alert.alert('Izin Notifikasi Belum Diberikan', 'Pengingat tetap nonaktif. Izinkan notifikasi di pengaturan sistem untuk mengaktifkannya.');
    }
  }

  function handleSave() {
    if (permissionPending) return;
    const km = Number(kmLimit);
    const days = Number(dayLimit);
    if (!Number.isSafeInteger(km) || km <= 0) { Alert.alert('Error', 'Batas KM harus berupa bilangan bulat positif yang aman'); return; }
    if (!Number.isSafeInteger(days) || days <= 0) { Alert.alert('Error', 'Batas hari harus berupa bilangan bulat positif yang aman'); return; }

    updateSettings({ kmLimit: km, dayLimit: days, notificationEnabled: notifEnabled });
    Alert.alert('Tersimpan ✅', 'Pengaturan berhasil diperbarui.');
  }

  async function handleOpenLicense() {
    try {
      await Linking.openURL(GPL_LICENSE_URL);
    } catch {
      Alert.alert('Lisensi tidak dapat dibuka', 'Buka https://www.gnu.org/licenses/gpl-3.0.html melalui browser. Salinan lisensi juga tersedia dalam file LICENSE pada kode sumber MotoCare.');
    }
  }

  function handleReset() {
    Alert.alert('Reset Semua Data', 'Semua kendaraan dan riwayat akan dihapus. Lanjutkan?', [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Reset',
        style: 'destructive',
        onPress: () => {
          permissionRequest.current += 1;
          setPermissionPending(false);
          resetAll();
          const resetSettings = useAppStore.getState().settings;
          setKmLimit(resetSettings.kmLimit.toString());
          setDayLimit(resetSettings.dayLimit.toString());
          setNotifEnabled(resetSettings.notificationEnabled);
        },
      },
    ]);
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={styles.screenTitle}>Pengaturan</Text>

        {/* Batas Servis */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>BATAS SERVIS OLI</Text>
          <Text style={styles.cardDesc}>Atur batas kilometer dan waktu untuk peringatan ganti oli.</Text>
          <InputField label="BATAS KILOMETER" value={kmLimit} onChangeText={setKmLimit} keyboardType="numeric" suffix="km" helperText="Standar: 2.000 - 3.000 km" />
          <InputField label="BATAS WAKTU" value={dayLimit} onChangeText={setDayLimit} keyboardType="numeric" suffix="hari" helperText="Standar: 60 - 90 hari" />
        </View>

        {/* Notifikasi */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>NOTIFIKASI PENGINGAT</Text>
          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.switchLabel}>Pengingat Ganti Oli</Text>
              <Text style={styles.switchDesc}>Pengingat waktu dikirim H-3 sebelum batas waktu. Batas KM diperiksa setelah odometer diperbarui secara manual.</Text>
            </View>
            <Switch
              value={notifEnabled}
              onValueChange={handleNotificationToggle}
              disabled={permissionPending}
              trackColor={{ false: colors.border, true: colors.safe }}
              thumbColor={colors.surface}
            />
          </View>
          <View style={{ marginTop: spacing.md }}>
            <ActionButton 
              title="Tes Notifikasi Pengingat" 
              onPress={() => {
                notificationService.testNotification(vehicles[0]?.name);
              }} 
              variant="secondary" 
              fullWidth 
            />
          </View>
        </View>

        {/* Info */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>INFORMASI</Text>
          <View style={styles.infoRow}><Text style={styles.infoLabel}>Jumlah Kendaraan</Text><Text style={styles.infoValue}>{vehicles.length}</Text></View>
          <View style={styles.infoRow}><Text style={styles.infoLabel}>Versi Aplikasi</Text><Text style={styles.infoValue}>{appConfig.expo.version}</Text></View>
        </View>

        <ActionButton title="Simpan Pengaturan" onPress={handleSave} disabled={permissionPending} fullWidth size="lg" />
        <View style={{ height: spacing.lg }} />
        <ActionButton title="Reset Semua Data" onPress={handleReset} variant="ghost" fullWidth />

        <View style={styles.legalFooter}>
          <Text style={styles.legalCopyright}>© 2026 Ferta Junindi (MyMrshll)</Text>
          <Text style={styles.legalText}>MotoCare adalah perangkat lunak bebas di bawah GNU GPL versi 3 atau versi lebih baru. Anda dapat menyalin, mengubah, dan mendistribusikannya sesuai lisensi. Disediakan tanpa jaminan.</Text>
          <LicenseLink
            accessibilityRole="link"
            accessibilityLabel="Baca lisensi GNU GPL v3"
            {...(Platform.OS === 'web' ? { href: GPL_LICENSE_URL } : { onPress: handleOpenLicense })}
            style={styles.licenseLink}
          >
            <Text style={styles.licenseLinkText}>Baca Lisensi GPLv3</Text>
          </LicenseLink>
          <Text selectable style={styles.legalText}>{GPL_LICENSE_URL}</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: layout.screenPadding, paddingBottom: 100 },
  screenTitle: { ...typography.headlineLg, color: colors.textPrimary, marginBottom: spacing.lg, marginTop: spacing.lg },
  card: { backgroundColor: colors.surface, borderRadius: layout.radiusLg, padding: spacing.xl, marginBottom: spacing.lg, ...layout.cardElevation },
  cardTitle: { ...typography.labelMd, color: colors.textSecondary, marginBottom: spacing.xs },
  cardDesc: { ...typography.bodySm, color: colors.textTertiary, marginBottom: spacing.lg },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  switchLabel: { ...typography.labelLg, color: colors.textPrimary },
  switchDesc: { ...typography.bodySm, color: colors.textTertiary, marginTop: 2 },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.borderLight },
  infoLabel: { ...typography.bodyMd, color: colors.textSecondary },
  infoValue: { ...typography.labelLg, color: colors.textPrimary },
  legalFooter: { marginTop: spacing.xl, gap: spacing.xs },
  legalCopyright: { ...typography.labelLg, color: colors.textSecondary },
  legalText: { ...typography.bodySm, color: colors.textSecondary },
  licenseLink: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  licenseLinkText: { ...typography.labelLg, color: colors.textPrimary, textDecorationLine: 'underline' },
});
