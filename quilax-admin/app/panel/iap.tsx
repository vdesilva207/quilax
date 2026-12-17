import { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Alert,
  RefreshControl,
  Pressable,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Colors, Spacing } from '@/constants/theme';
import apiClient from '@/lib/api';

interface IapRow {
  id: number;
  store: string;
  productId: string;
  storeTransactionId: string;
  creditsGranted: number;
  status: string;
  failureReason?: string | null;
  createdAt: string;
  creditedAt?: string | null;
  user?: { id: number; email?: string; username?: string };
}

export default function IapPurchasesScreen() {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [status, setStatus] = useState('');
  const [rows, setRows] = useState<IapRow[]>([]);

  const load = useCallback(
    async (isRefresh = false) => {
      try {
        if (isRefresh) setRefreshing(true);
        else setLoading(true);
        const q = status ? `?status=${status}` : '';
        const data = await apiClient.get(`/admin/iap/purchases${q}`);
        setRows(data.purchases || []);
      } catch (e: any) {
        Alert.alert('Error', e?.message || 'No se pudieron cargar compras IAP');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [status]
  );

  useEffect(() => {
    void load();
  }, [load]);

  const filters = ['', 'CREDITED', 'FAILED', 'PENDING', 'REFUNDED'];

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={Colors.light.primary} />
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.container}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
    >
      <LinearGradient
        colors={[Colors.light.gradientStart, Colors.light.gradientEnd, Colors.light.error]}
        style={styles.header}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
      >
        <Text style={styles.title}>Compras IAP</Text>
        <Text style={styles.sub}>Apple / Google — soporte y auditoría</Text>
      </LinearGradient>

      <View style={styles.filters}>
        {filters.map((f) => (
          <Pressable
            key={f || 'all'}
            onPress={() => setStatus(f)}
            style={[styles.chip, status === f && styles.chipOn]}
          >
            <Text style={[styles.chipText, status === f && styles.chipTextOn]}>
              {f || 'Todas'}
            </Text>
          </Pressable>
        ))}
      </View>

      <View style={styles.list}>
        {rows.length === 0 ? (
          <Text style={styles.empty}>No hay compras con este filtro.</Text>
        ) : (
          rows.map((row) => (
            <View key={row.id} style={styles.card}>
              <Text style={styles.cardTitle}>
                {row.store} · {row.productId} · +{row.creditsGranted}
              </Text>
              <Text style={styles.meta}>
                {row.user?.email || row.user?.username || `user #${row.userId}`} · {row.status}
              </Text>
              <Text style={styles.metaSmall} numberOfLines={1}>
                tx {row.storeTransactionId}
              </Text>
              {row.failureReason ? (
                <Text style={styles.fail}>{row.failureReason}</Text>
              ) : null}
              <Text style={styles.metaSmall}>
                {new Date(row.createdAt).toLocaleString('es-ES')}
              </Text>
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.light.background },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: { padding: Spacing.four, paddingTop: Spacing.five },
  title: { color: '#fff', fontSize: 22, fontWeight: '800' },
  sub: { color: 'rgba(255,255,255,0.85)', marginTop: 4 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: Spacing.three },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: Colors.light.backgroundSelected,
  },
  chipOn: { backgroundColor: Colors.light.primary },
  chipText: { color: Colors.light.text, fontSize: 13, fontWeight: '600' },
  chipTextOn: { color: '#fff' },
  list: { padding: Spacing.three, gap: 10, paddingBottom: 40 },
  empty: { color: Colors.light.textSecondary, textAlign: 'center', marginTop: 24 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: Spacing.three,
    borderWidth: 1,
    borderColor: Colors.light.border || '#E8E4DE',
  },
  cardTitle: { fontWeight: '700', color: Colors.light.text, fontSize: 15 },
  meta: { color: Colors.light.textSecondary, marginTop: 4, fontSize: 13 },
  metaSmall: { color: Colors.light.textSecondary, marginTop: 2, fontSize: 12 },
  fail: { color: Colors.light.error, marginTop: 6, fontSize: 12 },
});
