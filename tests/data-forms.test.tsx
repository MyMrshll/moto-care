import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { subDays } from 'date-fns';
import { AddVehicleScreen } from '../src/screens/AddVehicleScreen';
import { OilChangeScreen } from '../src/screens/OilChangeScreen';
import { VehicleDetailScreen } from '../src/screens/VehicleDetailScreen';
import { useAppStore } from '../src/store/useAppStore';
import { formatServiceDate } from '../src/utils/validation';

beforeEach(async () => {
  await useAppStore.persist.rehydrate();
  act(() => useAppStore.getState().resetAll());
});

test('vehicle registration keeps the entered historical service date and current odometer', async () => {
  const onComplete = jest.fn();
  render(<AddVehicleScreen onComplete={onComplete} />);
  fireEvent.changeText(screen.getByPlaceholderText('contoh: Honda Vario 160'), 'Vario');
  fireEvent.changeText(screen.getByPlaceholderText('contoh: 12000'), '12000');
  fireEvent.changeText(screen.getByPlaceholderText('contoh: 10000'), '10000');
  const date = formatServiceDate(subDays(new Date(), 40));
  fireEvent.changeText(screen.getByPlaceholderText('YYYY-MM-DD'), date);
  await act(async () => fireEvent.press(screen.getByText('Simpan Kendaraan')));
  expect(onComplete).toHaveBeenCalledTimes(1);
  const state = useAppStore.getState();
  expect(state.vehicles[0].currentKM).toBe(12000);
  expect(formatServiceDate(new Date(state.oilRecords[0].changeDate))).toBe(date);
});

test('oil change form explicitly targets B even while A is globally active', async () => {
  const a = useAppStore.getState().addVehicle({ name: 'Motor A', currentKM: 1000 });
  const b = useAppStore.getState().addVehicle({ name: 'Motor B', currentKM: 2000 });
  render(<OilChangeScreen vehicleId={b} onComplete={jest.fn()} onBack={jest.fn()} />);
  await act(async () => fireEvent.press(screen.getByText('Simpan Pergantian Oli')));
  expect(useAppStore.getState().activeVehicleId).toBe(a);
  expect(useAppStore.getState().oilRecords[0].vehicleId).toBe(b);
});

test('oil change form for a deleted vehicle offers a back path instead of writing to another vehicle', () => {
  useAppStore.getState().addVehicle({ name: 'Motor A', currentKM: 1000 });
  const onBack = jest.fn();
  render(<OilChangeScreen vehicleId="removed" onComplete={jest.fn()} onBack={onBack} />);
  expect(screen.queryByText('Simpan Pergantian Oli')).toBeNull();
  fireEvent.press(screen.getByText('← Kembali'));
  expect(onBack).toHaveBeenCalledTimes(1);
});

test('a reused detail route follows its new vehicle ID', () => {
  const a = useAppStore.getState().addVehicle({ name: 'A', currentKM: 1000 });
  const b = useAppStore.getState().addVehicle({ name: 'B', currentKM: 2000 });
  const onOilChange = jest.fn();
  const view = render(<VehicleDetailScreen vehicleId={a} onOilChange={onOilChange} />);
  view.rerender(<VehicleDetailScreen vehicleId={b} onOilChange={onOilChange} />);
  fireEvent.press(view.getByText('Catat Ganti Oli'));
  expect(onOilChange).toHaveBeenCalledWith(b);
});

test('the detail service action passes its displayed vehicle ID', () => {
  useAppStore.getState().addVehicle({ name: 'Motor A', currentKM: 1000 });
  const b = useAppStore.getState().addVehicle({ name: 'Motor B', currentKM: 2000 });
  const onOilChange = jest.fn();
  render(<VehicleDetailScreen vehicleId={b} onOilChange={onOilChange} />);
  fireEvent.press(screen.getByText('Catat Ganti Oli'));
  expect(onOilChange).toHaveBeenCalledWith(b);
});
