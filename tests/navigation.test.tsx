import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { AppNavigator } from '../src/navigation/AppNavigator';
import { useAppStore } from '../src/store/useAppStore';

const mockNavigation = { navigate: jest.fn(), replace: jest.fn(), goBack: jest.fn() };
const mockRef = { isReady: jest.fn(() => false), navigate: jest.fn() };
let mockOnReady: undefined | (() => void);
let mockNotification: (data: Record<string, unknown>) => void;
let mockRootScreen = 'MainTabs';
let mockTabScreen = 'Detail';
let mockParams: Record<string, unknown> = {};

// Only navigation/native boundaries are replaced; screen callbacks remain real.
jest.mock('@react-navigation/native', () => {
  const React = require('react');
  return {
    ...jest.requireActual('@react-navigation/native'),
    useNavigationContainerRef: () => mockRef,
    NavigationContainer: React.forwardRef(({ children, onReady }: any, _ref: any) => {
      mockOnReady = onReady;
      return children;
    }),
  };
});
jest.mock('@react-navigation/native-stack', () => ({
  createNativeStackNavigator: () => ({
    Navigator: ({ children }: any) => {
      const selected = require('react').Children.toArray(children).find((s: any) => s.props.name === mockRootScreen) as any;
      return selected.props.component
        ? require('react').createElement(selected.props.component, { navigation: mockNavigation })
        : selected.props.children({ navigation: mockNavigation, route: { params: mockParams } });
    },
    Screen: () => null,
  }),
}));
jest.mock('@react-navigation/bottom-tabs', () => ({
  createBottomTabNavigator: () => ({
    Navigator: ({ children }: any) => {
      const selected = require('react').Children.toArray(children).find((s: any) => s.props.name === mockTabScreen) as any;
      return selected.props.children();
    },
    Screen: () => null,
  }),
}));
jest.mock('../src/screens/SplashScreen', () => ({
  SplashScreen: ({ onFinish }: any) => require('react').createElement(require('react-native').Text, { onPress: () => onFinish(true) }, 'Finish splash'),
}));
jest.mock('../src/components/TourGuidePopup', () => ({ TourGuidePopup: () => null }));
jest.mock('../src/services/notificationService', () => ({
  notificationService: { setupResponseListener: jest.fn((listener) => { mockNotification = listener; return jest.fn(); }) },
}));

beforeEach(async () => {
  await useAppStore.persist.rehydrate();
  useAppStore.getState().resetAll();
  useAppStore.getState().addVehicle({ name: 'A', currentKM: 1000 });
  mockRootScreen = 'MainTabs';
  mockTabScreen = 'Detail';
  mockParams = {};
  mockOnReady = undefined;
  mockRef.isReady.mockReturnValue(false);
});

function openApp() {
  const view = render(<AppNavigator />);
  fireEvent.press(view.getByText('Finish splash'));
  return view;
}

test('detail tab navigates to the displayed motor rather than the global active motor', () => {
  const b = useAppStore.getState().addVehicle({ name: 'B', currentKM: 2000 });
  mockRootScreen = 'VehicleDetailStack';
  mockParams = { vehicleId: b };
  const view = openApp();
  fireEvent.press(view.getByText('Catat Ganti Oli'));
  expect(mockNavigation.navigate).toHaveBeenCalledWith('OilChange', { vehicleId: b });
});

test('the oil route supplies its vehicleId to the actual form', () => {
  const b = useAppStore.getState().addVehicle({ name: 'B', currentKM: 2000 });
  mockRootScreen = 'OilChange';
  mockParams = { vehicleId: b };
  const view = openApp();
  fireEvent.press(view.getByText('Simpan Pergantian Oli'));
  expect(useAppStore.getState().oilRecords[0]?.vehicleId).toBe(b);
});

test('a cold-start notification waits for navigation readiness then opens the exact vehicle', () => {
  const b = useAppStore.getState().addVehicle({ name: 'B', currentKM: 2000 });
  openApp();
  act(() => mockNotification({ screen: 'OilChange', vehicleId: b }));
  expect(mockRef.navigate).not.toHaveBeenCalled();
  mockRef.isReady.mockReturnValue(true);
  act(() => mockOnReady?.());
  expect(mockRef.navigate).toHaveBeenCalledWith('OilChange', { vehicleId: b });
});

test('stale notification IDs do not open another motor or change its active selection', () => {
  const activeId = useAppStore.getState().activeVehicleId;
  openApp();
  mockRef.isReady.mockReturnValue(true);
  act(() => mockNotification({ screen: 'OilChange', vehicleId: 'deleted' }));
  expect(mockRef.navigate).not.toHaveBeenCalled();
  expect(useAppStore.getState().activeVehicleId).toBe(activeId);
});
