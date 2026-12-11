import React from 'react';
import { Alert, RefreshControl } from 'react-native';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { subDays } from 'date-fns';
import { DashboardScreen } from '../src/screens/DashboardScreen';
import { VehicleListScreen } from '../src/screens/VehicleListScreen';
import { VehicleDetailScreen } from '../src/screens/VehicleDetailScreen';
import { useAppStore } from '../src/store/useAppStore';
import { StatusCard } from '../src/components/StatusCard';
import { StatusBadge } from '../src/components/StatusBadge';
import { VehicleCard } from '../src/components/VehicleCard';

beforeEach(async () => {
  jest.useFakeTimers();
  await useAppStore.persist.rehydrate();
  useAppStore.getState().resetAll();
  useAppStore.getState().addVehicle({ name: 'Vario', currentKM: 12000 }, {
    changeKM: 11000, changeDate: subDays(new Date(), 44).toISOString(),
  });
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

test.each(['', '11999', '1.5', 'Infinity', '1e5'])('dashboard rejects invalid or backwards KM %s without crashing', (km) => {
  const view = render(<DashboardScreen onAddVehicle={jest.fn()} onOilChange={jest.fn()} />);
  fireEvent.press(view.getByText('Perbarui KM'));
  fireEvent.changeText(view.getByPlaceholderText('Masukkan KM terbaru'), km);
  expect(() => fireEvent.press(view.getByText('Simpan'))).not.toThrow();
  expect(useAppStore.getState().vehicles[0].currentKM).toBe(12000);
  expect(Alert.alert).toHaveBeenCalled();
});

test('dashboard service action carries the currently displayed vehicle ID', () => {
  const onOilChange = jest.fn();
  const view = render(<DashboardScreen onAddVehicle={jest.fn()} onOilChange={onOilChange} />);
  fireEvent.press(view.getAllByText('Ganti Oli')[0]);
  expect(onOilChange).toHaveBeenCalledWith(useAppStore.getState().activeVehicleId);
});

test('pull to refresh recalculates calendar status without a store mutation', () => {
  const view = render(<DashboardScreen onAddVehicle={jest.fn()} onOilChange={jest.fn()} />);
  expect(view.UNSAFE_getByType(StatusCard).props.statusData.status).toBe('SAFE');
  jest.setSystemTime(subDays(new Date(), -2));
  act(() => view.UNSAFE_getByType(RefreshControl).props.onRefresh());
  expect(view.UNSAFE_getByType(StatusCard).props.statusData.status).toBe('WARNING');
});

test('visible garage statuses advance with the clock', () => {
  const view = render(<VehicleListScreen onAddVehicle={jest.fn()} onViewDetail={jest.fn()} />);
  expect(view.UNSAFE_getByType(VehicleCard).props.statusData.status).toBe('SAFE');
  jest.setSystemTime(subDays(new Date(), -2));
  act(() => jest.advanceTimersByTime(60_000));
  expect(view.UNSAFE_getByType(VehicleCard).props.statusData.status).toBe('WARNING');
});

test('visible vehicle details advance with the clock', () => {
  const view = render(<VehicleDetailScreen onOilChange={jest.fn()} />);
  expect(view.UNSAFE_getByType(StatusBadge).props.status).toBe('SAFE');
  jest.setSystemTime(subDays(new Date(), -2));
  act(() => jest.advanceTimersByTime(60_000));
  expect(view.UNSAFE_getByType(StatusBadge).props.status).toBe('WARNING');
});
