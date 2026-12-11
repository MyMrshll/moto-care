import React from 'react';
import { afterEach, expect, it } from '@jest/globals';
import { StyleSheet, View } from 'react-native';
import { cleanup, render } from '@testing-library/react-native';
import { ProgressBar } from '../src/components/ProgressBar';
import { StatusCard } from '../src/components/StatusCard';
import { colors } from '../src/theme/colors';
import { OilStatus, OilStatusData } from '../src/types';

afterEach(cleanup);

it('uses the explicit WARNING color even when 80 percent usage previously looked urgent', () => {
  const view = render(<ProgressBar percent={80} status="WARNING" />);
  const fill = view.UNSAFE_getAllByType(View).at(-1)!;
  expect(StyleSheet.flatten(fill.props.style)).toMatchObject({ backgroundColor: colors.warning, width: '20%' });
});

it('keeps the StatusCard progress color consistent with its WARNING badge', () => {
  const statusData: OilStatusData = {
    status: 'WARNING',
    kmDiff: 2000,
    daysDiff: 10,
    kmRemaining: 500,
    daysRemaining: 50,
    percentUsed: 80,
    lastRecord: { id: 'oil', vehicleId: 'motor', changeKM: 0, changeDate: '2026-01-01T00:00:00.000Z' },
  };
  const view = render(<StatusCard vehicleName="Motor" statusData={statusData} />);
  const fill = view.UNSAFE_getByType(ProgressBar).findAllByType(View).at(-1)!;
  expect(StyleSheet.flatten(fill.props.style)).toMatchObject({ backgroundColor: colors.warning, width: '20%' });
  expect(view.getByText('20%')).toBeTruthy();
});

it.each<{ status: OilStatus; percent: number; color: string; width: string }>([
  { status: 'SAFE', percent: 70, color: colors.safe, width: '30%' },
  { status: 'WARNING', percent: 75, color: colors.warning, width: '25%' },
  { status: 'URGENT', percent: 40, color: colors.urgent, width: '60%' },
  { status: 'SAFE', percent: -10, color: colors.safe, width: '100%' },
  { status: 'URGENT', percent: 110, color: colors.urgent, width: '0%' },
])('renders $status from OilStatus and clamps $percent percent usage', ({ status, percent, color, width }) => {
  const view = render(<ProgressBar status={status} percent={percent} />);
  const fill = view.UNSAFE_getAllByType(View).at(-1)!;
  expect(StyleSheet.flatten(fill.props.style)).toMatchObject({ backgroundColor: color, width });
});
