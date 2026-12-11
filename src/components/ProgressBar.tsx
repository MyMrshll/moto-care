/**
 * ProgressBar — Oil Life Remaining Bar
 * Warna mengikuti OilStatus dari status engine.
 */

import React from 'react';
import { View, StyleSheet } from 'react-native';
import { colors, statusColors } from '../theme/colors';
import { OilStatus } from '../types';

interface ProgressBarProps {
  /** Persentase 0-100 (100 = oli habis) */
  percent: number;
  status: OilStatus;
  height?: number;
  showTrack?: boolean;
}

export function ProgressBar({ percent, status, height = 8, showTrack = true }: ProgressBarProps) {
  const clampedPercent = Math.min(100, Math.max(0, percent));
  // Invert: 100% used → bar kosong, 0% used → bar penuh
  const remaining = 100 - clampedPercent;

  const barColor = statusColors[status.toLowerCase() as keyof typeof statusColors].main;

  return (
    <View style={[styles.track, { height }, !showTrack && { backgroundColor: 'transparent' }]}>
      <View
        style={[
          styles.fill,
          {
            width: `${remaining}%`,
            backgroundColor: barColor,
            height,
            borderRadius: height / 2,
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    width: '100%',
    backgroundColor: colors.borderLight,
    borderRadius: 4,
    overflow: 'hidden',
  },
  fill: {
    borderRadius: 4,
  },
});
