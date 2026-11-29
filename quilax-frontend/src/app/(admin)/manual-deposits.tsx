import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TextInput, StyleSheet, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { AppScreen, AppHeader, AppSection, AppCard, AppPlaceholder } from '@/components/ui/AppScreen';
import { Colors, Spacing, sora } from '@/constants/theme';
import { adminGet, adminPost } from '@/lib/adminApi';
import { clearAdminSession } from '@/lib/adminSession';

type Deposit = {
  id: number;
  reference: string;
  amountEur: number;
  creditsRequested: number;
  status: string;
  createdAt: string;
  user?: { id: number; email?: string; username?: string };
};

export default function AdminManualDepositsScreen() {
  const router = useRouter();
  const { t } = useTranslation();
  const [deposits, setDeposits] = useState<Deposit[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [noteById, setNoteById] = useState<Record<number, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await adminGet('/admin/manual-deposits?status=PENDING');
      setDeposits(Array.isArray(data?.deposits) ? data.deposits : []);
    } catch (e: any) {
      if (e?.status === 401 || e?.status === 403) {
        await clearAdminSession();
        router.replace('/(admin-auth)/login' as any);
        return;
      }
      setError(e?.message || t('adminPanel.deposits.loadError'));
    } finally {
      setLoading(false);
    }
  }, [router, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (id: number, type: 'confirm' | 'reject') => {
    setBusyId(id);
    setError('');
    try {
      await adminPost(`/admin/manual-deposits/${id}/${type}`, {
        adminNotes: noteById[id] || '',
      });
      setDeposits((prev) => prev.filter((d) => d.id !== id));
    } catch (e: any) {
      const action = type === 'confirm' ? t('adminPanel.deposits.confirm').toLowerCase() : t('adminPanel.deposits.reject').toLowerCase();
      setError(e?.message || t('adminPanel.deposits.actionError', { action }));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <AppScreen>
      <AppHeader
        title={t('adminPanel.deposits.title')}
        subtitle={t('adminPanel.deposits.subtitle')}
        showBack
      />
      <AppSection title={t('adminPanel.deposits.sectionTitle')}>
        {loading ? <AppCard><Text style={styles.muted}>{t('adminPanel.deposits.loading')}</Text></AppCard> : null}
        {error ? <AppCard><Text style={styles.error}>{error}</Text></AppCard> : null}
        {!loading && deposits.length === 0 ? (
          <AppPlaceholder
            text={t('adminPanel.deposits.empty')}
            actionLabel={t('adminPanel.deposits.reload')}
            onAction={() => void load()}
          />
        ) : null}
        {deposits.map((d) => (
          <AppCard key={d.id}>
            <Text style={styles.title}>
              {t('adminPanel.deposits.reference')}: {d.reference || `#${d.id}`}
            </Text>
            <Text style={styles.meta}>
              {t('adminPanel.deposits.userLabel')}: @{d.user?.username || 'n/a'} · {d.user?.email || '-'}
            </Text>
            <Text style={styles.meta}>
              {t('adminPanel.deposits.eurCredits', {
                eur: d.amountEur,
                credits: d.creditsRequested,
              })}
            </Text>
            <Text style={styles.meta}>
              {t('adminPanel.deposits.createdAt', {
                date: new Date(d.createdAt).toLocaleString(),
              })}
            </Text>
            <TextInput
              value={noteById[d.id] || ''}
              onChangeText={(v) => setNoteById((prev) => ({ ...prev, [d.id]: v }))}
              placeholder={t('adminPanel.deposits.adminNotePlaceholder')}
              style={styles.input}
            />
            <View style={styles.row}>
              <Pressable
                style={[styles.btn, styles.btnOk, busyId === d.id && styles.btnDisabled]}
                onPress={() => void act(d.id, 'confirm')}
              >
                <Text style={styles.btnText}>{t('adminPanel.deposits.confirm')}</Text>
              </Pressable>
              <Pressable
                style={[styles.btn, styles.btnDanger, busyId === d.id && styles.btnDisabled]}
                onPress={() => void act(d.id, 'reject')}
              >
                <Text style={styles.btnText}>{t('adminPanel.deposits.reject')}</Text>
              </Pressable>
            </View>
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
  row: { flexDirection: 'row', gap: Spacing.two, marginTop: 10 },
  btn: { flex: 1, borderRadius: 10, paddingVertical: 10, alignItems: 'center' },
  btnOk: { backgroundColor: Colors.light.success },
  btnDanger: { backgroundColor: Colors.light.error },
  btnDisabled: { opacity: 0.6 },
  btnText: { ...sora(700), color: '#fff' },
});
