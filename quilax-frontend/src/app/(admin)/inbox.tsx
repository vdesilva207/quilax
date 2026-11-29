import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { AppScreen, AppHeader, AppSection, AppCard, AppPlaceholder } from '@/components/ui/AppScreen';
import { Colors, Spacing, sora } from '@/constants/theme';
import { adminGet, adminPost } from '@/lib/adminApi';
import { clearAdminSession } from '@/lib/adminSession';

type InboxMessage = {
  id: number;
  userId: number;
  username: string;
  subject: string;
  message: string;
  status: string;
  createdAt: string;
};

export default function AdminInboxScreen() {
  const router = useRouter();
  const { t } = useTranslation();
  const [messages, setMessages] = useState<InboxMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await adminGet('/admin/messages/inbox');
      setMessages(Array.isArray(data?.messages) ? data.messages : []);
    } catch (e: any) {
      if (e?.status === 401 || e?.status === 403) {
        await clearAdminSession();
        router.replace('/(admin-auth)/login' as any);
        return;
      }
      setError(e?.message || t('adminPanel.inbox.loadError'));
    } finally {
      setLoading(false);
    }
  }, [router, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const markRead = async (id: number) => {
    try {
      await adminPost(`/admin/messages/inbox/${id}/read`, {});
      setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, status: 'READ' } : m)));
    } catch (e: any) {
      setError(e?.message || t('adminPanel.inbox.markReadError'));
    }
  };

  return (
    <AppScreen>
      <AppHeader
        title={t('adminPanel.inbox.title')}
        subtitle={t('adminPanel.inbox.subtitle')}
        showBack
      />
      <AppSection title={t('adminPanel.inbox.sectionTitle')}>
        {loading ? <AppCard><Text style={styles.muted}>{t('adminPanel.inbox.loading')}</Text></AppCard> : null}
        {error ? <AppCard><Text style={styles.error}>{error}</Text></AppCard> : null}
        {!loading && messages.length === 0 ? (
          <AppPlaceholder
            text={t('adminPanel.inbox.empty')}
            actionLabel={t('adminPanel.inbox.reload')}
            onAction={() => void load()}
          />
        ) : null}
        {messages.map((m) => (
          <AppCard key={m.id}>
            <View style={styles.rowBetween}>
              <Text style={styles.subject}>{m.subject || t('adminPanel.inbox.noSubject')}</Text>
              <Text style={[styles.badge, m.status === 'READ' ? styles.badgeRead : styles.badgeUnread]}>
                {m.status}
              </Text>
            </View>
            <Text style={styles.meta}>
              {t('adminPanel.inbox.userLabel')}: @{m.username} · #{m.userId}
            </Text>
            <Text style={styles.message}>{m.message}</Text>
            <View style={styles.rowBetween}>
              <Text style={styles.time}>{new Date(m.createdAt).toLocaleString()}</Text>
              {m.status !== 'READ' ? (
                <Pressable style={styles.readBtn} onPress={() => void markRead(m.id)}>
                  <Text style={styles.readBtnText}>{t('adminPanel.inbox.markRead')}</Text>
                </Pressable>
              ) : null}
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
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.two,
  },
  subject: { ...sora(700), color: Colors.light.text, flex: 1, marginBottom: 6 },
  meta: { ...sora(500), color: Colors.light.textSecondary, marginBottom: 8 },
  message: { ...sora(500), color: Colors.light.text, marginBottom: 10 },
  time: { ...sora(500), color: Colors.light.textSecondary, fontSize: 12 },
  badge: {
    ...sora(700),
    fontSize: 11,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    overflow: 'hidden',
    color: '#fff',
  },
  badgeUnread: { backgroundColor: Colors.light.warning },
  badgeRead: { backgroundColor: Colors.light.success },
  readBtn: {
    backgroundColor: '#E9EEF8',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  readBtnText: { ...sora(700), color: Colors.light.primary, fontSize: 12 },
});
