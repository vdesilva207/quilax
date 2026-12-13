import React, { useEffect, useState } from 'react';
import { Text, StyleSheet, ActivityIndicator, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { LinearGradient } from 'expo-linear-gradient';
import { Colors, Spacing, titleTypeface, sora } from '@/constants/theme';
import { brandHeroGradientProps } from '@/constants/gradients';
import apiClient from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { AppScreen, AppHeader, AppSection } from '@/components/ui/AppScreen';
import { GradientButton } from '@/components/ui/ScreenChrome';

/** Every N finished plays unlocks 1 create slot. */
const PLAYS_PER_CREATE = 10;

/** Soft-launch: ONLY this email skips the ratio gate (no role bypass). */
const CREATE_GATE_BYPASS_EMAILS = ['quilax@appquilax.com'];

type CreateGateProps = {
  children: React.ReactNode;
};

function isBypassEmail(email?: string | null) {
  return CREATE_GATE_BYPASS_EMAILS.includes(String(email || '').trim().toLowerCase());
}

/**
 * Ratio gate: floor(played / 10) create slots.
 * Bypass exclusively for CREATE_GATE_BYPASS_EMAILS.
 */
export default function CreateGate({ children }: CreateGateProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const { user, token } = useAuth();
  const [loading, setLoading] = useState(true);
  const [played, setPlayed] = useState(0);
  const [created, setCreated] = useState(0);
  const [unlocked, setUnlocked] = useState(false);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      if (isBypassEmail(user?.email)) {
        if (!cancelled) {
          setUnlocked(true);
          setLoading(false);
        }
        return;
      }

      try {
        if (token) apiClient.setToken(token);
        const res = await apiClient.get('/profile/me').catch(() => null);
        const profile = res?.profile || res?.data?.profile || res?.user || res?.data || res;
        const email = profile?.email || user?.email;
        if (isBypassEmail(email)) {
          if (!cancelled) {
            setUnlocked(true);
            setLoading(false);
          }
          return;
        }

        const playedCount = Number(
          profile?.statistics?.quizzesCompleted ?? profile?.quizzesPlayed ?? 0,
        );
        const createdCount = Number(
          profile?.statistics?.quizzesCreated ?? profile?._count?.createdQuizzes ?? 0,
        );
        const playedSafe = Number.isFinite(playedCount) ? playedCount : 0;
        const createdSafe = Number.isFinite(createdCount) ? createdCount : 0;
        const slots = Math.floor(playedSafe / PLAYS_PER_CREATE);

        if (!cancelled) {
          setPlayed(playedSafe);
          setCreated(createdSafe);
          setUnlocked(createdSafe < slots);
        }
      } catch {
        if (!cancelled) {
          setPlayed(0);
          setCreated(0);
          setUnlocked(false);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user?.email, token]);

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={Colors.light.primary} />
      </View>
    );
  }

  if (unlocked) {
    return <>{children}</>;
  }

  const slots = Math.floor(played / PLAYS_PER_CREATE);
  const needForNext = (created + 1) * PLAYS_PER_CREATE - played;
  const remaining = Math.max(needForNext, 0);
  const progressInCycle = played % PLAYS_PER_CREATE;
  const pct = Math.min((progressInCycle / PLAYS_PER_CREATE) * 100, 100);

  return (
    <AppScreen>
      <AppHeader title={t('createGate.title')} subtitle={t('createGate.subtitle')} />
      <AppSection title={t('createGate.progressSection')} accentIndex={2}>
        <LinearGradient {...brandHeroGradientProps} style={styles.hero}>
          <Text style={styles.heroKicker}>{t('createGate.playedLabel')}</Text>
          <Text style={styles.heroNumber}>
            {progressInCycle}
            <Text style={styles.heroOf}>/{PLAYS_PER_CREATE}</Text>
          </Text>
          <View style={styles.barBg}>
            <View style={[styles.barFill, { width: `${pct}%` }]} />
          </View>
          <Text style={styles.heroRemaining}>
            {remaining > 0 && remaining <= 3
              ? t('createGate.almostThere', { count: remaining })
              : t('createGate.remaining', { count: remaining })}
          </Text>
        </LinearGradient>

        <Text style={styles.statusHeadline}>
          {t('createGate.statusHeadline', { played, slots })}
        </Text>
        <Text style={styles.metaLine}>
          {t('createGate.slots', { used: created, allowed: slots })}
        </Text>
        <Text style={styles.info}>{t('createGate.info', { count: PLAYS_PER_CREATE })}</Text>

        <GradientButton
          label={t('createGate.searchQuizzes')}
          onPress={() => router.push('/(app)/search')}
        />
      </AppSection>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.light.background,
  },
  hero: {
    borderRadius: 20,
    padding: 20,
    marginBottom: Spacing.four,
  },
  heroKicker: {
    ...sora(700),
    fontSize: 12,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: 'rgba(255,255,255,0.78)',
  },
  heroNumber: {
    ...titleTypeface,
    fontSize: 56,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -1.2,
    marginTop: 4,
  },
  heroOf: {
    fontSize: 28,
    fontWeight: '700',
    color: 'rgba(255,255,255,0.7)',
  },
  barBg: {
    marginTop: 14,
    height: 6,
    backgroundColor: 'rgba(255,255,255,0.28)',
    borderRadius: 3,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 3,
  },
  heroRemaining: {
    marginTop: 12,
    ...sora(700),
    fontSize: 14,
    color: 'rgba(255,255,255,0.92)',
  },
  statusHeadline: {
    ...titleTypeface,
    fontSize: 18,
    fontWeight: '800',
    color: Colors.light.text,
    letterSpacing: -0.2,
    marginBottom: 6,
  },
  metaLine: {
    ...sora(600),
    fontSize: 14,
    color: Colors.light.textSecondary,
    marginBottom: Spacing.two,
  },
  info: {
    ...sora(500),
    color: Colors.light.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: Spacing.four,
  },
});
