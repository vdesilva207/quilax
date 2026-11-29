import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { AppScreen, AppHeader, AppSection, AppCard } from '@/components/ui/AppScreen';
import { Colors, Spacing, sora } from '@/constants/theme';
import { adminGet } from '@/lib/adminApi';
import { clearAdminSession, getAdminEmail } from '@/lib/adminSession';

type Dashboard = {
  pendingQuizzes: number;
  todayWithdrawals: number;
  openTickets: number;
  activeUsersToday: number;
  suspiciousTransactions: number;
  totalUsers: number;
  totalQuizzes: number;
  quizRunsToday: number;
  todayRevenue: number;
};

export default function AdminDashboardScreen() {
  const router = useRouter();
  const { t } = useTranslation();
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setEmail((await getAdminEmail()) || '');
      const data = await adminGet('/admin/dashboard');
      setDashboard(data?.dashboard || null);
    } catch (e: any) {
      if (e?.status === 401 || e?.status === 403) {
        await clearAdminSession();
        router.replace('/(admin-auth)/login' as any);
        return;
      }
      setError(e?.message || t('adminPanel.dashboard.loadError'));
    } finally {
      setLoading(false);
    }
  }, [router, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const onLogout = async () => {
    await clearAdminSession();
    router.replace('/(admin-auth)/login' as any);
  };

  return (
    <AppScreen>
      <AppHeader
        title={t('adminPanel.dashboard.title')}
        subtitle={
          email
            ? t('adminPanel.dashboard.sessionPrefix', { email })
            : t('adminPanel.dashboard.subtitle')
        }
      />
      <AppSection title={t('adminPanel.dashboard.quickActions')}>
        <View style={styles.row}>
          <QuickButton label={t('adminPanel.dashboard.inbox')} onPress={() => router.push('/(admin)/inbox' as any)} />
          <QuickButton
            label={t('adminPanel.dashboard.deposits')}
            onPress={() => router.push('/(admin)/manual-deposits' as any)}
          />
        </View>
        <View style={styles.row}>
          <QuickButton
            label={t('adminPanel.dashboard.withdraws')}
            onPress={() => router.push('/(admin)/manual-withdraws' as any)}
          />
          <QuickButton label={t('adminPanel.dashboard.logout')} onPress={onLogout} danger />
        </View>
      </AppSection>

      <AppSection title={t('adminPanel.dashboard.metricsTitle')}>
        <AppCard>
          {loading ? <Text style={styles.muted}>{t('adminPanel.dashboard.loading')}</Text> : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}
          {dashboard ? (
            <View style={styles.metrics}>
              <Metric label={t('adminPanel.dashboard.pendingQuizzes')} value={dashboard.pendingQuizzes} />
              <Metric label={t('adminPanel.dashboard.todayWithdrawals')} value={dashboard.todayWithdrawals} />
              <Metric label={t('adminPanel.dashboard.openTickets')} value={dashboard.openTickets} />
              <Metric label={t('adminPanel.dashboard.activeUsersToday')} value={dashboard.activeUsersToday} />
              <Metric label={t('adminPanel.dashboard.suspiciousTransactions')} value={dashboard.suspiciousTransactions} />
              <Metric label={t('adminPanel.dashboard.totalUsers')} value={dashboard.totalUsers} />
              <Metric label={t('adminPanel.dashboard.totalQuizzes')} value={dashboard.totalQuizzes} />
              <Metric label={t('adminPanel.dashboard.quizRunsToday')} value={dashboard.quizRunsToday} />
              <Metric label={t('adminPanel.dashboard.todayRevenue')} value={dashboard.todayRevenue} />
            </View>
          ) : null}
          <Pressable style={styles.refreshBtn} onPress={() => void load()}>
            <Text style={styles.refreshText}>{t('adminPanel.common.refresh')}</Text>
          </Pressable>
        </AppCard>
      </AppSection>
    </AppScreen>
  );
}

function QuickButton({
  label,
  onPress,
  danger,
}: {
  label: string;
  onPress: () => void;
  danger?: boolean;
}) {
  return (
    <Pressable style={[styles.quickBtn, danger && styles.quickBtnDanger]} onPress={onPress}>
      <Text style={styles.quickBtnText}>{label}</Text>
    </Pressable>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.metricRow}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  quickBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
  },
  quickBtnDanger: {
    backgroundColor: Colors.light.error,
  },
  quickBtnText: {
    ...sora(700),
    color: '#fff',
  },
  metrics: {
    gap: 8,
  },
  metricRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  metricLabel: {
    ...sora(500),
    color: Colors.light.textSecondary,
  },
  metricValue: {
    ...sora(700),
    color: Colors.light.text,
  },
  muted: {
    ...sora(500),
    color: Colors.light.textSecondary,
  },
  error: {
    ...sora(600),
    color: Colors.light.error,
  },
  refreshBtn: {
    marginTop: Spacing.three,
    alignSelf: 'flex-start',
    backgroundColor: '#E9EEF8',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  refreshText: {
    ...sora(700),
    color: Colors.light.primary,
  },
});
