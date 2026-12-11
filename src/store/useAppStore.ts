/**
 * MotoCare — Zustand Store + AsyncStorage Persistence
 * State management utama aplikasi
 */

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Vehicle, OilRecord, Settings, AppState } from '../types';
import { isValid, parseISO, startOfDay } from 'date-fns';
import { isOdometer, isServiceLimit } from '../utils/validation';
import { compareOilRecords } from '../utils/statusEngine';
import { trackStoreHydration } from '../hooks/storeHydration';

const DEFAULT_SETTINGS: Settings = {
  kmLimit: 2500,
  dayLimit: 60,
  notificationEnabled: true,
};

interface AppActions {
  // Vehicle
  addVehicle: (vehicle: Omit<Vehicle, 'id' | 'createdAt'>, initialRecord?: Omit<OilRecord, 'id' | 'vehicleId'>) => string;
  updateVehicle: (id: string, updates: Partial<Vehicle>) => void;
  removeVehicle: (id: string) => void;
  setActiveVehicle: (id: string) => void;
  updateKM: (vehicleId: string, km: number) => void;

  // Oil Records
  addOilRecord: (record: Omit<OilRecord, 'id'>) => string;
  removeOilRecord: (id: string) => void;

  // Settings
  updateSettings: (settings: Partial<Settings>) => void;

  // App
  setInitialized: () => void;
  completeOnboarding: () => void;
  resetAll: () => void;
}

type AppStore = AppState & AppActions;

function validateVehicle(vehicle: Omit<Vehicle, 'id' | 'createdAt'>) {
  if (!vehicle.name.trim()) throw new Error('Nama motor wajib diisi');
  if (!isOdometer(vehicle.currentKM)) throw new Error('KM harus berupa bilangan bulat non-negatif yang valid');
  if (vehicle.kmLimitOverride !== undefined && !isServiceLimit(vehicle.kmLimitOverride)) throw new Error('Batas KM harus bilangan bulat positif');
  if (vehicle.dayLimitOverride !== undefined && !isServiceLimit(vehicle.dayLimitOverride)) throw new Error('Batas hari harus bilangan bulat positif');
}

function validateRecord(record: Omit<OilRecord, 'id'>, records: OilRecord[]) {
  if (!isOdometer(record.changeKM)) throw new Error('KM servis harus berupa bilangan bulat non-negatif yang valid');
  const date = parseISO(record.changeDate);
  if (!isValid(date) || date.getTime() > Date.now()) throw new Error('Tanggal servis tidak valid atau berada di masa depan');
  // Form servis memakai tanggal lokal; jam pada data lama bukan urutan servis dalam hari itu.
  const day = startOfDay(date).getTime();
  for (const existing of records.filter((r) => r.vehicleId === record.vehicleId)) {
    const existingDay = startOfDay(parseISO(existing.changeDate)).getTime();
    if ((existingDay < day && existing.changeKM > record.changeKM) ||
        (existingDay > day && existing.changeKM < record.changeKM)) {
      throw new Error('KM servis tidak sesuai urutan tanggal riwayat');
    }
  }
}

/** Generate simple unique ID */
function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).substring(2, 8);
}

export const useAppStore = create<AppStore>()(
  persist<AppStore>(
    (set, get) => ({
      // === Initial State ===
      vehicles: [],
      activeVehicleId: null,
      oilRecords: [],
      settings: DEFAULT_SETTINGS,
      isInitialized: false,
      hasSeenOnboarding: false,

      // === Vehicle Actions ===
      addVehicle: (vehicleData, initialRecord) => {
        validateVehicle(vehicleData);
        const id = generateId();
        if (initialRecord) {
          validateRecord({ ...initialRecord, vehicleId: id }, []);
          if (initialRecord.changeKM > vehicleData.currentKM) throw new Error('KM servis awal tidak boleh lebih dari odometer saat ini');
        }
        const vehicle: Vehicle = {
          id,
          ...vehicleData,
          createdAt: new Date().toISOString(),
        };
        set((state) => ({
          vehicles: [...state.vehicles, vehicle],
          oilRecords: initialRecord
            ? [...state.oilRecords, { ...initialRecord, id: generateId(), vehicleId: id }]
            : state.oilRecords,
          activeVehicleId: state.activeVehicleId || id, // Set active jika belum ada
        }));
        return id;
      },

      updateVehicle: (id, updates) => {
        const previous = get().vehicles.find((v) => v.id === id);
        if (!previous) throw new Error('Kendaraan tidak ditemukan');
        const vehicle = { ...previous, ...updates, id: previous.id, createdAt: previous.createdAt };
        validateVehicle(vehicle);
        const minimumKM = Math.max(previous.currentKM, ...get().oilRecords.filter((r) => r.vehicleId === id).map((r) => r.changeKM));
        if (vehicle.currentKM < minimumKM) throw new Error('Odometer tidak boleh lebih kecil dari KM sebelumnya atau riwayat servis');
        set((state) => ({ vehicles: state.vehicles.map((v) => v.id === id ? vehicle : v) }));
      },

      removeVehicle: (id) => {
        set((state) => {
          const filtered = state.vehicles.filter((v) => v.id !== id);
          return {
            vehicles: filtered,
            oilRecords: state.oilRecords.filter((r) => r.vehicleId !== id),
            activeVehicleId:
              state.activeVehicleId === id
                ? filtered[0]?.id || null
                : state.activeVehicleId,
          };
        });
      },

      setActiveVehicle: (id) => {
        if (get().vehicles.some((v) => v.id === id)) set({ activeVehicleId: id });
      },

      updateKM: (vehicleId, km) => {
        get().updateVehicle(vehicleId, { currentKM: km });
      },

      // === Oil Record Actions ===
      addOilRecord: (recordData) => {
        if (!get().vehicles.some((v) => v.id === recordData.vehicleId)) throw new Error('Kendaraan tidak ditemukan');
        validateRecord(recordData, get().oilRecords);
        const id = generateId();
        const record: OilRecord = { id, ...recordData };
        set((state) => ({
          oilRecords: [...state.oilRecords, record],
          vehicles: state.vehicles.map((vehicle) =>
            vehicle.id === recordData.vehicleId
              ? { ...vehicle, currentKM: Math.max(vehicle.currentKM, recordData.changeKM) }
              : vehicle,
          ),
        }));
        return id;
      },

      removeOilRecord: (id) => {
        set((state) => ({
          oilRecords: state.oilRecords.filter((r) => r.id !== id),
        }));
      },

      // === Settings Actions ===
      updateSettings: (newSettings) => {
        if (newSettings.kmLimit !== undefined && !isServiceLimit(newSettings.kmLimit)) throw new Error('Batas KM harus bilangan bulat positif');
        if (newSettings.dayLimit !== undefined && !isServiceLimit(newSettings.dayLimit)) throw new Error('Batas hari harus bilangan bulat positif');
        set((state) => ({
          settings: { ...state.settings, ...newSettings },
        }));
      },

      // === App Actions ===
      setInitialized: () => {
        set({ isInitialized: true });
      },

      completeOnboarding: () => {
        set({ hasSeenOnboarding: true });
      },

      resetAll: () => {
        set({
          vehicles: [],
          activeVehicleId: null,
          oilRecords: [],
          settings: DEFAULT_SETTINGS,
          isInitialized: false,
          hasSeenOnboarding: false,
        });
      },
    }),
    {
      name: 'motocare-storage',
      storage: createJSONStorage(() => AsyncStorage),
      onRehydrateStorage: trackStoreHydration,
    },
  ),
);

// === Selectors (untuk performa) ===
export const selectActiveVehicle = (state: AppStore) =>
  state.vehicles.find((v) => v.id === state.activeVehicleId) || null;

export const selectVehicleRecords = (vehicleId: string) => (state: AppStore) =>
  state.oilRecords
    .filter((r) => r.vehicleId === vehicleId)
    .sort(compareOilRecords);

export const selectLatestRecord = (vehicleId: string) => (state: AppStore) => {
  const records = state.oilRecords
    .filter((r) => r.vehicleId === vehicleId)
    .sort(compareOilRecords);
  return records[0] || null;
};
