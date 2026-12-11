import { Platform, Alert } from 'react-native';
import type { PlannedReminder } from './reminderPlanner';

let Notifications: typeof import('expo-notifications') | null = null;

// Native notifications may be unavailable in a browser or client build.
// Keep the app usable without treating an in-app preview as an OS notification.
try {
  if (Platform.OS !== 'web') {
    Notifications = require('expo-notifications');
    Notifications?.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldSetBadge: true,
        shouldShowBanner: true,
        shouldShowList: true,
      }),
    });
  }
} catch (err) {
  console.log('expo-notifications disabled in Expo Go client:', err);
  Notifications = null;
}

/**
 * Membuat Notification Channel untuk Android (Wajib agar notifikasi muncul sebagai pop-up / banner di Android 8+)
 */
async function setupAndroidChannel() {
  const notifications = Notifications;
  if (Platform.OS === 'android' && notifications) {
    try {
      await notifications.setNotificationChannelAsync('motocare-reminders', {
        name: 'Pengingat Ganti Oli MotoCare',
        importance: notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#10B981',
        sound: 'default',
        enableVibrate: true,
        showBadge: true,
      });
    } catch (e) {
      console.warn('Could not setup Android channel:', e);
    }
  }
}

export const notificationService = {
  async getScheduledReminders() {
    if (Platform.OS === 'web' || !Notifications) return [];
    return Notifications.getAllScheduledNotificationsAsync();
  },

  async cancelScheduledReminder(identifier: string) {
    if (Platform.OS === 'web' || !Notifications) return;
    await Notifications.cancelScheduledNotificationAsync(identifier);
  },

  /** Silent read; never launches a permission dialog. null means native support is unavailable. */
  async getPermissions() {
    const notifications = Notifications;
    if (Platform.OS === 'web' || !notifications) return null;
    const permissions = await notifications.getPermissionsAsync();
    return {
      ...permissions,
      granted: permissions.granted || permissions.status === 'granted'
        || permissions.ios?.status === notifications.IosAuthorizationStatus.PROVISIONAL
        || permissions.ios?.status === notifications.IosAuthorizationStatus.EPHEMERAL,
    };
  },

  /** Native adapter only: coordinator decides which service-cycle phases are needed. */
  async scheduleReminder(reminder: PlannedReminder, isCurrent: () => boolean = () => true): Promise<boolean> {
    const notifications = Notifications;
    if (Platform.OS === 'web' || !notifications) return false;
    if (!(await this.getPermissions())?.granted) return false;
    await setupAndroidChannel();
    if (!isCurrent()) return false;
    // Permissions/channel setup can outlast a deadline; Expo Android drops past DATEs.
    const fireAt = reminder.fireAt !== null && reminder.fireAt > Date.now() ? reminder.fireAt : null;
    await notifications.scheduleNotificationAsync({
      identifier: reminder.identifier,
      content: {
        title: reminder.title,
        body: reminder.body,
        data: {
          vehicleId: reminder.vehicleId, screen: 'OilChange',
          reminderKey: reminder.dedupeKey, fireAt,
          reminderSignature: JSON.stringify(reminder),
        },
        sound: true,
        priority: notifications.AndroidNotificationPriority.MAX,
      },
      trigger: fireAt === null
        ? { channelId: 'motocare-reminders' }
        : { type: notifications.SchedulableTriggerInputTypes.DATE, date: new Date(fireAt), channelId: 'motocare-reminders' },
    });
    return true;
  },

  /**
   * Meminta izin (permission) untuk mengirim notifikasi
   */
  async requestPermissions(isCurrent: () => boolean = () => true, onRequest?: () => void) {
    const notifications = Notifications;
    if (Platform.OS === 'web' || !notifications) return false;

    try {
      await setupAndroidChannel();

      const existing = await this.getPermissions();
      if (existing?.granted) return true;
      if (!existing?.canAskAgain || !isCurrent()) return false;
      onRequest?.();
      const result = await notifications.requestPermissionsAsync({
        ios: { allowAlert: true, allowBadge: true, allowSound: true },
      });
      return result.granted || result.status === 'granted'
        || result.ios?.status === notifications.IosAuthorizationStatus.PROVISIONAL
        || result.ios?.status === notifications.IosAuthorizationStatus.EPHEMERAL;
    } catch (e) {
      console.warn('Error requesting notification permissions:', e);
      return false;
    }
  },

  /**
   * Mengetes notifikasi secara langsung (muncul pop-up setelah 2 detik)
   */
  async testNotification(vehicleName?: string) {
    if (Platform.OS === 'web') {
      Alert.alert('Info', 'Fitur notifikasi tidak didukung di Web');
      return;
    }

    const targetVehicle = vehicleName || 'kendaraan Anda';
    const notifications = Notifications;

    if (!notifications) {
      Alert.alert(
        'Pratinjau dalam Aplikasi',
        `Ini hanya alert dalam aplikasi untuk ${targetVehicle}, bukan notifikasi sistem. Notifikasi native tidak tersedia di klien ini. Gunakan development build atau build native untuk menguji pengingat OS.`,
      );
      return;
    }

    const hasPermission = await this.requestPermissions();
    if (!hasPermission) {
      Alert.alert('Izin Dibutuhkan', 'Izin notifikasi belum diberikan. Silakan izinkan notifikasi pada Pengaturan Sistem HP Anda.');
      return;
    }

    try {
      await setupAndroidChannel();
      await notifications.scheduleNotificationAsync({
        content: {
          title: '🔔 Pengingat Ganti Oli MotoCare',
          body: `Ini hanya tes notifikasi lokal untuk ${targetVehicle}, bukan konfirmasi status pengingat otomatis.`,
          data: { vehicleName, screen: 'MainTabs' },
          sound: true,
          priority: notifications.AndroidNotificationPriority.MAX,
        },
        trigger: {
          type: notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
          seconds: 2,
          channelId: 'motocare-reminders',
        },
      });

      Alert.alert('Tes Dijadwalkan', 'Tes notifikasi lokal dijadwalkan sekitar 2 detik. Waktu dan tampilannya bergantung pada izin serta pengaturan sistem perangkat.');
    } catch (e) {
      console.error('Test notification error:', e);
      Alert.alert('Error', 'Gagal menjadwalkan notifikasi');
    }
  },

  /**
   * Mendengarkan respon ketika notifikasi di-klik oleh pengguna
   */
  setupResponseListener(onNotificationClick: (data: any) => void) {
    const notifications = Notifications;
    if (!notifications) return () => {};
    let active = true;
    let subscription: ReturnType<typeof notifications.addNotificationResponseReceivedListener> | undefined;
    const handled = new Set<string>();
    const receive = (response: import('expo-notifications').NotificationResponse | null) => {
      if (!active || !response) return;
      const request = response.notification.request;
      const data = request.content.data;
      const key = JSON.stringify([request.identifier, response.actionIdentifier, response.notification.date]);
      if (!data || handled.has(key)) return;
      handled.add(key);
      try {
        onNotificationClick(data);
      } finally {
        try {
          notifications.clearLastNotificationResponse();
        } catch (error) {
          console.warn('Could not clear handled notification response:', error);
        }
      }
    };
    try {
      subscription = notifications.addNotificationResponseReceivedListener(receive);
      notifications.getLastNotificationResponseAsync().then(receive).catch((error) => {
        console.warn('Error fetching last notification response:', error);
      });
    } catch (error) {
      console.warn('Error setting up notification response listener:', error);
    }
    return () => {
      if (!active) return;
      active = false;
      subscription?.remove();
    };
  }
};




