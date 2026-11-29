import React, { useCallback, useEffect, useState } from 'react';
import { Text, TextInput, StyleSheet, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { AppScreen, AppHeader, AppSection, AppCard, AppPlaceholder } from '@/components/ui/AppScreen';
import { Colors, sora } from '@/constants/theme';
import { adminGet, adminPost } from '@/lib/adminApi';
import { clearAdminSession } from '@/lib/adminSession';

type Withdraw = {
  id: number;
  status: string;
  amount: number;
  iban?: string;
  createdAt: string;
  user?: { id: number; username?: string; email?: string; fullName?: string };
};

export default function AdminManualWithdrawsScreen() {
  const router = useRouter();
  const [withdraws, setWithdraws] = useState<Withdraw[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [noteById, setNoteById] = useState<Record<number, string>>({});
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await adminGet('/admin/manual-withdraws?status=REQUESTED');
      setWithdraws(Array.isArray(data?.withdraws) ? data.withdraws : []);
    } catch (e: any) {
      if (e?.status === 401 || e?.status === 403) {
        await clearAdminSession();
        router.replace('/(admin-auth)/login' as any);
        return;
      }
      setError(e?.message || 'No se pudo cargar retiros');
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  const complete = async (id: number) => {
    setBusyId(id);
    setError('');
    try {
      await adminPost(`/admin/manual-withdraws/${id}/complete`, {
        adminNotes: noteById[id] || '',
      });
      setWithdraws((prev) => prev.filter((w) => w.id !== id));
    } catch (e: any) {
      setError(e?.message || 'No se pudo completar retiro');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <AppScreen>
      <AppHeader title="Retiros Manuales" subtitle="Pagos IBAN pendientes" showBack />
      <AppSection title="Solicitudes">
        {loading ? <AppCard><Text style={styles.muted}>Cargando...</Text></AppCard> : null}
        {error ? <AppCard><Text style={styles.error}>{error}</Text></AppCard> : null}
        {!loading && withdraws.length === 0 ? (
          <AppPlaceholder text="No hay retiros REQUESTED." actionLabel="Recargar" onAction={() => void load()} />
        ) : null}
        {withdraws.map((w) => (
          <AppCard key={w.id}>
            <Text style={styles.title}>Retiro #{w.id}</Text>
            <Text style={styles.meta}>User: @{w.user?.username || 'n/a'} · {w.user?.email || '-'}</Text>
            <Text style={styles.meta}>Nombre: {w.user?.fullName || '-'}</Text>
            <Text style={styles.meta}>Importe: {w.amount}</Text>
            <Text style={styles.meta}>IBAN: {w.iban || '-'}</Text>
            <Text style={styles.meta}>Creado: {new Date(w.createdAt).toLocaleString()}</Text>
            <TextInput
              value={noteById[w.id] || ''}
              onChangeText={(v) => setNoteById((prev) => ({ ...prev, [w.id]: v }))}
              placeholder="Nota admin (opcional)"
              style={styles.input}
            />
            <Pressable
              style={[styles.btn, busyId === w.id && styles.btnDisabled]}
              onPress={() => void complete(w.id)}
            >
              <Text style={styles.btnText}>Marcar como completado</Text>
            </Pressable>
          </AppCard>
        ))}
      </AppSection>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  muted: { ...sora(500), color: Colors.light.textSecondary },
  error: { ...sora(600), color: Colors.light.error },
  title: { ...sora(700), color: Colors.light.text, marginBottom: 6 },
  meta: { ...sora(500), color: Colors.light.textSecondary, marginBottom: 4 },
  input: {
    marginTop: 10,
    borderWidth: 1,
    borderColor: '#E7E0D9',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    backgroundColor: '#fff',
    color: Colors.light.text,
  },
  btn: {
    marginTop: 10,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
    backgroundColor: Colors.light.success,
  },
  btnDisabled: { opacity: 0.6 },
  btnText: { ...sora(700), color: '#fff' },
});
