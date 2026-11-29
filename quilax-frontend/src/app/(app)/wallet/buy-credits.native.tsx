import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { getReceiptDataIOS, useIAP, type Purchase, type PurchaseError } from 'expo-iap';
import { AppScreen, AppHeader } from '@/components/ui/AppScreen';
import { Colors, Spacing, bodyTypeface, titleTypeface } from '@/constants/theme';
import { SCREEN_BACKGROUND } from '@/constants/gradients';
import apiClient from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { isSoftLaunchSkipIdentity } from '@/utils/onboardingGate';

type Pack = {
  productId: string;
  credits: number;
  bonus: number;
  totalCredits: number;
  label: string;
};

const PRODUCT_IDS = [
  'credits_5',
  'credits_10b', // Apple: credits_10 reserved after delete; recreate as credits_10b in ASC
  'credits_20',
  'credits_50',
  'credits_100',
  'credits_250',
];

/** Parse credits from productId (`credits_10b` → 10). */
function creditsFromProductId(id: string): number {
  const m = String(id).match(/credits_(\d+)/i);
  return m ? Number(m[1]) || 0 : 0;
}

export default function BuyCreditsScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { refreshProfile, token, user } = useAuth() as any;
  const [packs, setPacks] = useState<Pack[]>([]);
  const [loading, setLoading] = useState(true);
  const [busySku, setBusySku] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [kycOk, setKycOk] = useState(!!user?.idVerified);
  const [storeProductsReady, setStoreProductsReady] = useState(false);
  const verifyingRef = useRef(false);

  const verifyOnServer = useCallback(
    async (purchase: Purchase): Promise<boolean> => {
      if (verifyingRef.current) return false;
      verifyingRef.current = true;
      setError('');
      setMessage(t('buyCredits.verifying'));
      try {
        if (token) apiClient.setToken(token);
        const store = Platform.OS === 'ios' ? 'APPLE' : 'GOOGLE';
        // StoreKit 2 / expo-iap: purchaseToken is a JWS. Prefer it over legacy
        // app receipt — verifyReceipt returns 21002 for JWS payloads.
        let receiptData = purchase.purchaseToken || null;
        const tokenIsJws =
          typeof receiptData === 'string' && receiptData.split('.').length === 3;
        if (Platform.OS === 'ios' && !tokenIsJws) {
          try {
            receiptData = (await getReceiptDataIOS()) || receiptData;
          } catch {
            /* purchaseToken / transactionId fallback */
          }
        }
        const data = await apiClient.post('/iap/verify', {
          store,
          productId: purchase.productId,
          storeTransactionId: purchase.transactionId,
          receiptData: receiptData || purchase.transactionId,
        });
        const granted = data?.creditsGranted ?? 0;
        setMessage(t('buyCredits.success', { n: granted }));
        await refreshProfile?.({ full: false }).catch(() => null);
        return true;
      } catch (e: any) {
        setMessage('');
        setError(e?.message || t('buyCredits.error'));
        return false;
      } finally {
        verifyingRef.current = false;
        setBusySku(null);
      }
    },
    [refreshProfile, t, token],
  );

  const {
    connected,
    products,
    fetchProducts,
    requestPurchase,
    finishTransaction,
  } = useIAP({
    onPurchaseSuccess: async (purchase) => {
      try {
        // Only finish after server credit — finishing on verify failure
        // burns the consumable and the user loses the purchase.
        const ok = await verifyOnServer(purchase);
        if (!ok) return;
        await finishTransaction({ purchase, isConsumable: true });
      } catch (e: any) {
        setError(e?.message || t('buyCredits.error'));
        setBusySku(null);
      }
    },
    onPurchaseError: (err: PurchaseError) => {
      setBusySku(null);
      if (String(err?.code || '').includes('UserCancelled')) return;
      setError(err?.message || t('buyCredits.error'));
    },
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (token) apiClient.setToken(token);
        const [data, identity] = await Promise.all([
          apiClient.get('/iap/packages'),
          apiClient.get('/profile/identity/status').catch(() => null),
        ]);
        if (!cancelled) {
          setPacks(data?.packages || []);
          const verified =
            isSoftLaunchSkipIdentity() ||
            !!identity?.idVerified ||
            identity?.status === 'verified' ||
            !!user?.idVerified;
          setKycOk(verified);
        }
      } catch {
        if (!cancelled) {
          setPacks(
            PRODUCT_IDS.map((id) => {
              const credits = creditsFromProductId(id);
              return {
                productId: id,
                credits,
                bonus: 0,
                totalCredits: credits,
                label: id,
              };
            }),
          );
          setKycOk(isSoftLaunchSkipIdentity() || !!user?.idVerified);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token, user?.idVerified]);

  useEffect(() => {
    if (!connected) return;
    setStoreProductsReady(false);
    void fetchProducts({ skus: PRODUCT_IDS, type: 'in-app' })
      .then(() => {
        setStoreProductsReady(true);
      })
      .catch(() => {
        setStoreProductsReady(true);
        setError(t('buyCredits.storeUnavailable'));
      });
  }, [connected, fetchProducts, t]);

  const storeProductIds = new Set(
    (products || [])
      .map((x) => String((x as any)?.id || (x as any)?.productId || ''))
      .filter(Boolean),
  );

  const priceFor = (productId: string) => {
    const p = products?.find((x) => x.id === productId || (x as any).productId === productId);
    return (p as any)?.displayPrice || (p as any)?.localizedPrice || null;
  };

  const visiblePacks =
    connected && storeProductsReady
      ? packs.filter((p) => storeProductIds.has(p.productId))
      : packs;

  const missingStorePacks =
    connected && storeProductsReady
      ? packs.filter((p) => !storeProductIds.has(p.productId))
      : [];

  const onBuy = async (productId: string) => {
    setError('');
    setMessage('');
    if (!kycOk) {
      setError(t('buyCredits.needKyc'));
      return;
    }
    if (connected && storeProductsReady && !storeProductIds.has(productId)) {
      setError(t('buyCredits.skuUnavailable', { sku: productId }));
      return;
    }
    setBusySku(productId);
    try {
      await requestPurchase({
        request: {
          apple: { sku: productId },
          google: { skus: [productId] },
        },
        type: 'in-app',
      });
    } catch (e: any) {
      setBusySku(null);
      setError(e?.message || t('buyCredits.error'));
    }
  };

  return (
    <AppScreen>
      <AppHeader title={t('buyCredits.title')} subtitle={t('buyCredits.subtitle')} showBack />
      <View style={styles.body}>
        {!loading && !kycOk ? (
          <View style={styles.kycBox}>
            <Text style={styles.warn}>{t('buyCredits.needKyc')}</Text>
            <Pressable
              style={styles.kycBtn}
              onPress={() => router.push('/(auth)/id-verification')}
            >
              <Text style={styles.kycBtnText}>{t('buyCredits.goVerify')}</Text>
            </Pressable>
          </View>
        ) : null}
        {loading ? (
          <ActivityIndicator color={Colors.light.primary} />
        ) : (
          visiblePacks.map((pack) => {
            const price = priceFor(pack.productId);
            const busy = busySku === pack.productId;
            return (
              <Pressable
                key={pack.productId}
                style={({ pressed }) => [styles.pack, pressed && styles.packPressed]}
                disabled={!!busySku || !kycOk}
                onPress={() => onBuy(pack.productId)}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.packTitle}>{pack.label}</Text>
                  {pack.bonus > 0 ? (
                    <Text style={styles.bonus}>{t('buyCredits.bonus', { n: pack.bonus })}</Text>
                  ) : null}
                  {price ? <Text style={styles.price}>{price}</Text> : null}
                </View>
                {busy ? (
                  <ActivityIndicator color={Colors.light.primary} />
                ) : (
                  <Text style={styles.buyLabel}>{t('buyCredits.buy')}</Text>
                )}
              </Pressable>
            );
          })
        )}

        {!loading && missingStorePacks.length > 0 ? (
          <Text style={styles.warn}>
            {t('buyCredits.missingPacksHint', {
              skus: missingStorePacks.map((p) => p.productId).join(', '),
            })}
          </Text>
        ) : null}

        {!connected && !loading ? (
          <Text style={styles.warn}>{t('buyCredits.storeUnavailable')}</Text>
        ) : null}
        {message ? <Text style={styles.ok}>{message}</Text> : null}
        {error ? <Text style={styles.err}>{error}</Text> : null}
      </View>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  body: {
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.six,
    gap: Spacing.three,
    backgroundColor: SCREEN_BACKGROUND,
  },
  pack: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.three,
    borderRadius: 14,
    backgroundColor: Colors.light.backgroundElement,
    borderWidth: 1,
    borderColor: Colors.light.backgroundSelected,
  },
  packPressed: { opacity: 0.85 },
  packTitle: {
    ...titleTypeface,
    fontSize: 17,
    color: Colors.light.text,
  },
  bonus: {
    ...bodyTypeface,
    fontSize: 13,
    color: Colors.light.primary,
    marginTop: 2,
  },
  price: {
    ...bodyTypeface,
    fontSize: 14,
    color: Colors.light.textSecondary,
    marginTop: 4,
  },
  buyLabel: {
    ...titleTypeface,
    color: Colors.light.primary,
    fontSize: 15,
  },
  warn: { color: Colors.light.textSecondary, fontSize: 13 },
  kycBox: {
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: 12,
    backgroundColor: Colors.light.backgroundElement,
  },
  kycBtn: {
    alignSelf: 'flex-start',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: Colors.light.primary,
  },
  kycBtnText: { color: '#fff', fontWeight: '700' },
  ok: { color: Colors.light.primary, fontWeight: '700' },
  err: { color: Colors.light.error, fontWeight: '700' },
});
