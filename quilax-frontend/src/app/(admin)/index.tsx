import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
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
      setError(e?.message || 'No se pudo cargar dashboard');
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  const onLogout = async () => {
    await clearAdminSession();
    router.replace('/(admin-auth)/login' as any);
  };

  return (
    <AppScreen>
      <AppHeader title="Admin Quilax" subtitle={email ? `Sesion: ${email}` : 'Panel operativo'} />
      <AppSection title="Acciones rapidas">
        <View style={styles.row}>
          <QuickButton label="Inbox" onPress={() => router.push('/(admin)/inbox' as any)} />
          <QuickButton
            label="Depositos"
            onPress={() => router.push('/(admin)/manual-deposits' as any)}
          />
        </View>
        <View style={styles.row}>
          <QuickButton
            label="Retiros"
            onPress={() => router.push('/(admin)/manual-withdraws' as any)}
          />
          <QuickButton label="Salir" onPress={onLogout} danger />
        </View>
      </AppSection>

      <AppSection title="Metricas de hoy">
        <AppCard>
          {loading ? <Text style={styles.muted}>Cargando dashboard...</Text> : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}
          {dashboard ? (
            <View style={styles.metrics}>
              <Metric label="Pendientes quiz" value={dashboard.pendingQuizzes} />
              <Metric label="Retiros hoy" value={dashboard.todayWithdrawals} />
              <Metric label="Tickets abiertos" value={dashboard.openTickets} />
              <Metric label="Activos hoy" value={dashboard.activeUsersToday} />
              <Metric label="Sospechosas" value={dashboard.suspiciousTransactions} />
              <Metric label="Usuarios totales" value={dashboard.totalUsers} />
              <Metric label="Quizzes totales" value={dashboard.totalQuizzes} />
              <Metric label="Quiz runs hoy" value={dashboard.quizRunsToday} />
              <Metric label="Ingresos hoy" value={dashboard.todayRevenue} />
            </View>
          ) : null}
          <Pressable style={styles.refreshBtn} onPress={() => void load()}>
            <Text style={styles.refreshText}>Actualizar</Text>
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
