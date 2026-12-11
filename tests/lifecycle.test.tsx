import React from 'react';
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { AppState, Text } from 'react-native';
import { NavigationContext } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { SplashScreen } from '../src/screens/SplashScreen';
import { useAppStore } from '../src/store/useAppStore';
import { Vehicle } from '../src/types';
import { useAppClock } from '../src/hooks/useAppClock';

const vehicle: Vehicle = {
  id: 'hydrated-vehicle',
  name: 'Motor Tersimpan',
  currentKM: 1000,
  createdAt: '2026-01-01T00:00:00.000Z',
};

beforeEach(async () => {
  jest.useFakeTimers();
  await AsyncStorage.clear();
  await useAppStore.persist.rehydrate();
  act(() => { useAppStore.setState({ vehicles: [], activeVehicleId: null }); });
});

afterEach(() => {
  cleanup();
  jest.clearAllTimers();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it('waits for delayed AsyncStorage hydration before routing with restored vehicles', async () => {
  let resolveStorage!: (value: string) => void;
  jest.mocked(AsyncStorage.getItem).mockImplementationOnce(
    () => new Promise((resolve) => { resolveStorage = resolve; }),
  );
  let hydration: void | Promise<void>;
  act(() => { hydration = useAppStore.persist.rehydrate(); });
  const onFinish = jest.fn();
  render(<SplashScreen onFinish={onFinish} />);

  act(() => jest.advanceTimersByTime(3000));
  expect(onFinish).not.toHaveBeenCalled();

  await act(async () => {
    resolveStorage(JSON.stringify({ state: { vehicles: [vehicle], activeVehicleId: vehicle.id }, version: 0 }));
    await hydration;
  });
  expect(onFinish).toHaveBeenCalledTimes(1);
  expect(onFinish).toHaveBeenCalledWith(true);
});

it('shows a recoverable error for rejected hydration before mount and retries saved vehicles without resetting data', async () => {
  jest.mocked(AsyncStorage.getItem).mockRejectedValueOnce(new Error('Storage temporarily unavailable'));
  jest.mocked(AsyncStorage.setItem).mockClear();
  jest.mocked(AsyncStorage.removeItem).mockClear();
  jest.mocked(AsyncStorage.clear).mockClear();
  await useAppStore.persist.rehydrate();
  expect(useAppStore.persist.hasHydrated()).toBe(false);

  const onFinish = jest.fn();
  const view = render(<SplashScreen onFinish={onFinish} />);
  expect(view.getByRole('alert')).toHaveTextContent(/Data tersimpan belum dapat dimuat\./);
  act(() => jest.advanceTimersByTime(3000));
  expect(onFinish).not.toHaveBeenCalled();
  expect(useAppStore.persist.hasHydrated()).toBe(false);

  jest.mocked(AsyncStorage.getItem).mockResolvedValueOnce(JSON.stringify({
    state: { vehicles: [vehicle], activeVehicleId: vehicle.id }, version: 0,
  }));
  await act(async () => { fireEvent.press(view.getByRole('button', { name: 'Coba Lagi' })); });

  expect(useAppStore.persist.hasHydrated()).toBe(true);
  expect(useAppStore.getState().vehicles).toEqual([vehicle]);
  expect(view.queryByRole('alert')).toBeNull();
  expect(onFinish).toHaveBeenCalledTimes(1);
  expect(onFinish).toHaveBeenCalledWith(true);
  act(() => jest.advanceTimersByTime(5000));
  expect(onFinish).toHaveBeenCalledTimes(1);
  expect(AsyncStorage.setItem).not.toHaveBeenCalled();
  expect(AsyncStorage.removeItem).not.toHaveBeenCalled();
  expect(AsyncStorage.clear).not.toHaveBeenCalled();
});

it('keeps corrupt JSON recoverable across retries without deleting or overwriting storage', async () => {
  jest.mocked(AsyncStorage.getItem).mockResolvedValueOnce('{invalid-json');
  await useAppStore.persist.rehydrate();
  const onFinish = jest.fn();
  const view = render(<SplashScreen onFinish={onFinish} />);
  expect(view.getByRole('alert')).toHaveTextContent(/Data tersimpan belum dapat dimuat\./);
  act(() => jest.advanceTimersByTime(60_000));
  expect(onFinish).not.toHaveBeenCalled();
  jest.mocked(AsyncStorage.setItem).mockClear();
  jest.mocked(AsyncStorage.removeItem).mockClear();
  jest.mocked(AsyncStorage.clear).mockClear();

  jest.mocked(AsyncStorage.getItem).mockResolvedValueOnce('{still-invalid');
  await act(async () => { fireEvent.press(view.getByRole('button', { name: 'Coba Lagi' })); });
  expect(view.getByRole('alert')).toBeTruthy();
  expect(useAppStore.persist.hasHydrated()).toBe(false);
  expect(onFinish).not.toHaveBeenCalled();

  jest.mocked(AsyncStorage.getItem).mockResolvedValueOnce(JSON.stringify({
    state: { vehicles: [vehicle], activeVehicleId: vehicle.id }, version: 0,
  }));
  await act(async () => { fireEvent.press(view.getByRole('button', { name: 'Coba Lagi' })); });
  expect(onFinish).toHaveBeenCalledTimes(1);
  expect(onFinish).toHaveBeenCalledWith(true);
  expect(AsyncStorage.setItem).not.toHaveBeenCalled();
  expect(AsyncStorage.removeItem).not.toHaveBeenCalled();
  expect(AsyncStorage.clear).not.toHaveBeenCalled();
});

it('does not finish or retain persistence listeners after unmount during a retry', async () => {
  jest.mocked(AsyncStorage.getItem).mockRejectedValueOnce(new Error('Storage unavailable'));
  await useAppStore.persist.rehydrate();
  const onFinish = jest.fn();
  const view = render(<SplashScreen onFinish={onFinish} />);
  let resolveStorage!: (value: string) => void;
  jest.mocked(AsyncStorage.getItem).mockImplementationOnce(
    () => new Promise((resolve) => { resolveStorage = resolve; }),
  );
  fireEvent.press(view.getByRole('button', { name: 'Coba Lagi' }));
  expect(view.queryByRole('button', { name: 'Coba Lagi' })).toBeNull();
  expect(onFinish).not.toHaveBeenCalled();
  view.unmount();
  await act(async () => {
    resolveStorage(JSON.stringify({ state: { vehicles: [vehicle] }, version: 0 }));
  });
  act(() => jest.advanceTimersByTime(5000));
  expect(useAppStore.persist.hasHydrated()).toBe(true);
  expect(onFinish).not.toHaveBeenCalled();
});

it('keeps the splash animation visible and routes using vehicles added after mount', () => {
  const onFinish = jest.fn();
  render(<SplashScreen onFinish={onFinish} />);
  act(() => jest.advanceTimersByTime(2499));
  expect(onFinish).not.toHaveBeenCalled();
  act(() => { useAppStore.setState({ vehicles: [vehicle] }); });
  act(() => jest.advanceTimersByTime(1));
  expect(onFinish).toHaveBeenCalledWith(true);
});

it('uses the latest routing callback once when hydration has no vehicles', () => {
  const original = jest.fn();
  const latest = jest.fn();
  const view = render(<SplashScreen onFinish={original} />);
  view.rerender(<SplashScreen onFinish={latest} />);
  act(() => jest.advanceTimersByTime(2500));
  expect(original).not.toHaveBeenCalled();
  expect(latest).toHaveBeenCalledTimes(1);
  expect(latest).toHaveBeenCalledWith(false);
  view.rerender(<SplashScreen onFinish={latest} />);
  act(() => jest.advanceTimersByTime(5000));
  expect(latest).toHaveBeenCalledTimes(1);
});

it('cleans both splash timers on unmount', () => {
  const onFinish = jest.fn();
  const scheduled = jest.spyOn(global, 'setTimeout');
  const cancelled = jest.spyOn(global, 'clearTimeout');
  const view = render(<SplashScreen onFinish={onFinish} />);
  const ownedTimers = scheduled.mock.calls.flatMap((call, index) =>
    call[1] === 400 || call[1] === 2500 ? [scheduled.mock.results[index].value] : [],
  );
  expect(ownedTimers).toHaveLength(2);
  view.unmount();
  for (const timer of ownedTimers) expect(cancelled).toHaveBeenCalledWith(timer);
  act(() => jest.advanceTimersByTime(5000));
  expect(onFinish).not.toHaveBeenCalled();
});

function ClockProbe() {
  const { now, refresh } = useAppClock();
  return <Text testID="clock" onPress={refresh}>{now.toISOString()}</Text>;
}

it('refreshes the app clock periodically without any store mutation', () => {
  jest.setSystemTime(new Date('2026-12-06T23:59:30.000Z'));
  const view = render(<ClockProbe />);
  expect(view.getByTestId('clock').props.children).toBe('2026-12-06T23:59:30.000Z');
  act(() => jest.advanceTimersByTime(60_000));
  expect(view.getByTestId('clock').props.children).toBe('2026-12-07T00:00:30.000Z');
});

it('refreshes the clock immediately when the app returns to the foreground', () => {
  const listener = jest.spyOn(AppState, 'addEventListener');
  jest.setSystemTime(new Date('2026-12-06T10:00:00.000Z'));
  const view = render(<ClockProbe />);
  jest.setSystemTime(new Date('2026-12-07T10:00:00.000Z'));
  const handleChange = listener.mock.calls.find(([event]) => event === 'change')?.[1];
  expect(handleChange).toBeDefined();
  act(() => handleChange!('background'));
  expect(view.getByTestId('clock').props.children).toBe('2026-12-06T10:00:00.000Z');
  act(() => handleChange!('active'));
  expect(view.getByTestId('clock').props.children).toBe('2026-12-07T10:00:00.000Z');
});

it('exposes a manual clock refresh without waiting for the interval', () => {
  jest.setSystemTime(new Date('2026-12-06T10:00:00.000Z'));
  const view = render(<ClockProbe />);
  jest.setSystemTime(new Date('2026-12-07T10:00:00.000Z'));
  fireEvent.press(view.getByTestId('clock'));
  expect(view.getByTestId('clock').props.children).toBe('2026-12-07T10:00:00.000Z');
});

it('removes the foreground listener and clock interval on unmount', () => {
  const remove = jest.fn();
  jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove });
  const scheduled = jest.spyOn(global, 'setInterval');
  const cancelled = jest.spyOn(global, 'clearInterval');
  const view = render(<ClockProbe />);
  const timer = scheduled.mock.results[0].value;
  expect(scheduled.mock.calls[0][1]).toBe(60_000);
  view.unmount();
  expect(remove).toHaveBeenCalledTimes(1);
  expect(cancelled).toHaveBeenCalledWith(timer);
});

it('unsubscribes both persistence listeners when the splash unmounts', () => {
  const onHydrate = useAppStore.persist.onHydrate;
  const onFinished = useAppStore.persist.onFinishHydration;
  const stopHydrating = jest.fn();
  const stopFinished = jest.fn();
  jest.spyOn(useAppStore.persist, 'onHydrate').mockImplementation((listener) => {
    const unsubscribe = onHydrate(listener);
    return () => { stopHydrating(); unsubscribe(); };
  });
  jest.spyOn(useAppStore.persist, 'onFinishHydration').mockImplementation((listener) => {
    const unsubscribe = onFinished(listener);
    return () => { stopFinished(); unsubscribe(); };
  });
  const view = render(<SplashScreen onFinish={jest.fn()} />);
  view.unmount();
  expect(stopHydrating).toHaveBeenCalledTimes(1);
  expect(stopFinished).toHaveBeenCalledTimes(1);
});

it('refreshes cached screen clocks on navigation focus and removes the focus listener', () => {
  let focus: (() => void) | undefined;
  const removeFocus = jest.fn();
  const addListener = jest.fn((event: string, listener: () => void) => {
    if (event === 'focus') focus = listener;
    return removeFocus;
  });
  const navigation = { addListener } as unknown as NonNullable<React.ContextType<typeof NavigationContext>>;
  jest.setSystemTime(new Date('2026-12-06T10:00:00.000Z'));
  const view = render(
    <NavigationContext.Provider value={navigation}>
      <ClockProbe />
    </NavigationContext.Provider>,
  );
  jest.setSystemTime(new Date('2026-12-07T10:00:00.000Z'));
  act(() => focus?.());
  expect(view.getByTestId('clock').props.children).toBe('2026-12-07T10:00:00.000Z');
  expect(addListener).toHaveBeenCalledWith('focus', expect.any(Function));
  view.unmount();
  expect(removeFocus).toHaveBeenCalledTimes(1);
});
