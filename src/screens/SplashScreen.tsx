/**
 * SplashScreen — Logo + auto-navigate
 */

import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Animated, Pressable } from 'react-native';
import { colors } from '../theme/colors';
import { typography } from '../theme/typography';
import { useAppStore } from '../store/useAppStore';
import { useStoreHydration } from '../hooks/useStoreHydrated';
import { Droplet } from 'lucide-react-native';

interface SplashScreenProps {
  onFinish: (hasVehicle: boolean) => void;
}

export function SplashScreen({ onFinish }: SplashScreenProps) {
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(0.8)).current;
  const subtitleAnim = useRef(new Animated.Value(0)).current;
  const { hydrated, failed, retry } = useStoreHydration();
  const [minimumElapsed, setMinimumElapsed] = useState(false);
  const finished = useRef(false);

  useEffect(() => {
    // Animasi masuk
    const entrance = Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 600,
        useNativeDriver: true,
      }),
      Animated.spring(scaleAnim, {
        toValue: 1,
        tension: 50,
        friction: 7,
        useNativeDriver: true,
      }),
    ]);
    entrance.start();

    // Subtitle muncul setelah logo
    const subtitle = Animated.timing(subtitleAnim, {
      toValue: 1,
      duration: 400,
      useNativeDriver: true,
    });
    const subtitleTimer = setTimeout(() => subtitle.start(), 400);

    // Keep the animation visible, but never use this delay as hydration readiness.
    const timer = setTimeout(() => setMinimumElapsed(true), 2500);

    return () => {
      clearTimeout(timer);
      clearTimeout(subtitleTimer);
      entrance.stop();
      subtitle.stop();
    };
  }, [fadeAnim, scaleAnim, subtitleAnim]);

  useEffect(() => {
    if (!hydrated || !minimumElapsed || finished.current) return;
    finished.current = true;
    onFinish(useAppStore.getState().vehicles.length > 0);
  }, [hydrated, minimumElapsed, onFinish]);

  return (
    <View style={styles.container}>
      {/* Dekoratif circles */}
      <View style={styles.bgCircle1} />
      <View style={styles.bgCircle2} />

      <Animated.View
        style={[
          styles.logoContainer,
          {
            opacity: fadeAnim,
            transform: [{ scale: scaleAnim }],
          },
        ]}
      >
        <View style={styles.iconCircle}>
          <Droplet size={64} color={colors.textPrimary} />
        </View>
        <Text style={styles.title}>MotoCare</Text>
      </Animated.View>

      <Animated.Text style={[styles.subtitle, { opacity: subtitleAnim }]}>
        Pelacak Oli Cerdas
      </Animated.Text>

      <Animated.View style={[styles.footer, { opacity: subtitleAnim }]}>
        {failed ? (
          <View style={styles.recovery}>
            <Text accessibilityRole="alert" style={styles.recoveryText}>
              Data tersimpan belum dapat dimuat. Data tidak dihapus.
            </Text>
            <Pressable accessibilityRole="button" onPress={retry} style={styles.retryButton}>
              <Text style={styles.retryText}>Coba Lagi</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.loadingDots}>
            <View style={[styles.dot, { backgroundColor: colors.safe }]} />
            <View style={[styles.dot, { backgroundColor: colors.warning }]} />
            <View style={[styles.dot, { backgroundColor: colors.urgent }]} />
          </View>
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bgCircle1: {
    position: 'absolute',
    width: 300,
    height: 300,
    borderRadius: 150,
    backgroundColor: 'rgba(255,255,255,0.03)',
    top: -50,
    right: -80,
  },
  bgCircle2: {
    position: 'absolute',
    width: 200,
    height: 200,
    borderRadius: 100,
    backgroundColor: 'rgba(255,255,255,0.02)',
    bottom: 100,
    left: -60,
  },
  logoContainer: {
    alignItems: 'center',
  },
  iconCircle: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
    shadowRadius: 20,
    elevation: 8,
  },
  icon: {
    fontSize: 40,
  },
  title: {
    ...typography.headlineLg,
    color: colors.textInverse,
    fontSize: 36,
    letterSpacing: -1,
  },
  subtitle: {
    ...typography.bodyLg,
    color: 'rgba(255,255,255,0.6)',
    marginTop: 8,
  },
  footer: {
    position: 'absolute',
    bottom: 60,
    alignItems: 'center',
  },
  loadingDots: {
    flexDirection: 'row',
    gap: 8,
  },
  recovery: {
    alignItems: 'center',
    paddingHorizontal: 24,
    gap: 12,
  },
  recoveryText: {
    ...typography.bodyMd,
    color: colors.textInverse,
    textAlign: 'center',
  },
  retryButton: {
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.15)',
  },
  retryText: {
    ...typography.bodyMd,
    color: colors.textInverse,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
});
