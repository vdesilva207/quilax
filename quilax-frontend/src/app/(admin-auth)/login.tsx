import React, { useState } from 'react';
import { Text, TextInput, StyleSheet, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { AppScreen, AppHeader, AppSection, AppCard } from '@/components/ui/AppScreen';
import { Colors, Spacing, sora } from '@/constants/theme';
import { API_BASE_URL } from '@/lib/api';
import { getAdminToken, setAdminSession } from '@/lib/adminSession';

async function post(path: string, body: unknown) {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.success === false) {
    throw new Error(data?.error || 'Error de autenticacion admin');
  }
  return data;
}

export default function AdminLoginScreen() {
  const router = useRouter();
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [secretPassword, setSecretPassword] = useState('');
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [pendingUserId, setPendingUserId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [hint, setHint] = useState('');

  const onLogin = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    setHint('');
    try {
      await post('/admin-auth/check-admin', { email });
      const secret = await post('/admin-auth/verify-secret', { secretPassword });
      if (!secret?.verified && !secret?.success) {
        throw new Error(t('adminPanel.login.secretInvalid'));
      }
      const login = await post('/admin-auth/login', { email, password });
      if (login?.token) {
        await setAdminSession(login.token, email);
        router.replace('/(admin)' as any);
        return;
      }
      if (!login?.requiresTwoFactor || !login?.userId) {
        throw new Error(t('adminPanel.login.incomplete'));
      }
      setPendingUserId(Number(login.userId));
      setHint(
        login?.setupRequired
          ? t('adminPanel.login.twoFactorSetupHint')
          : t('adminPanel.login.twoFactorHint')
      );
    } catch (e: any) {
      setError(e?.message || t('adminPanel.login.errorGeneric'));
    } finally {
      setBusy(false);
    }
  };

  const onVerify2FA = async () => {
    if (busy || !pendingUserId) return;
    setBusy(true);
    setError('');
    try {
      const verify = await post('/admin-auth/verify-2fa', {
        userId: pendingUserId,
        token: twoFactorCode.trim(),
      });
      const token = verify?.token;
      if (!token) throw new Error(t('adminPanel.login.twoFactorInvalid'));
      await setAdminSession(token, email);
      router.replace('/(admin)' as any);
    } catch (e: any) {
      setError(e?.message || t('adminPanel.login.twoFactorInvalid'));
    } finally {
      setBusy(false);
    }
  };

  React.useEffect(() => {
    (async () => {
      const token = await getAdminToken();
      if (token) router.replace('/(admin)' as any);
    })();
  }, [router]);

  return (
    <AppScreen>
      <AppHeader
        title={t('adminPanel.login.title')}
        subtitle={t('adminPanel.login.subtitle')}
      />
      <AppSection title={t('adminPanel.login.sectionTitle')}>
        <AppCard>
          <Text style={styles.label}>{t('adminPanel.login.emailLabel')}</Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            placeholder={t('adminPanel.login.emailPlaceholder')}
            style={styles.input}
          />
          <Text style={styles.label}>{t('adminPanel.login.passwordLabel')}</Text>
          <TextInput
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            placeholder="********"
            style={styles.input}
          />
          <Text style={styles.label}>{t('adminPanel.login.secretLabel')}</Text>
          <TextInput
            value={secretPassword}
            onChangeText={setSecretPassword}
            secureTextEntry
            placeholder={t('adminPanel.login.secretPlaceholder')}
            style={styles.input}
          />
          <Pressable
            disabled={busy}
            onPress={onLogin}
            style={[styles.button, busy && styles.buttonDisabled]}
          >
            <Text style={styles.buttonText}>
              {busy ? t('adminPanel.login.continuing') : t('adminPanel.login.continue')}
            </Text>
          </Pressable>
          {hint ? <Text style={styles.hint}>{hint}</Text> : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}
        </AppCard>
      </AppSection>
      {pendingUserId ? (
        <AppSection title={t('adminPanel.login.twoFactorTitle')}>
          <AppCard>
            <Text style={styles.label}>{t('adminPanel.login.twoFactorLabel')}</Text>
            <TextInput
              value={twoFactorCode}
              onChangeText={setTwoFactorCode}
              keyboardType="number-pad"
              placeholder="123456"
              style={styles.input}
            />
            <Pressable
              disabled={busy}
              onPress={onVerify2FA}
              style={[styles.button, busy && styles.buttonDisabled]}
            >
              <Text style={styles.buttonText}>
                {busy
                  ? t('adminPanel.login.twoFactorVerifying')
                  : t('adminPanel.login.twoFactorVerify')}
              </Text>
            </Pressable>
          </AppCard>
        </AppSection>
      ) : null}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  label: {
    ...sora(700),
    fontSize: 14,
    color: Colors.light.text,
    marginBottom: 6,
    marginTop: 8,
  },
  input: {
    backgroundColor: '#fff',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E7E0D9',
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: Colors.light.text,
  },
  button: {
    marginTop: Spacing.three,
    backgroundColor: Colors.light.primary,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  buttonText: { ...sora(700), color: '#fff' },
  buttonDisabled: {
    opacity: 0.6,
  },
  hint: {
    ...sora(500),
    marginTop: 10,
    color: Colors.light.textSecondary,
  },
  error: {
    ...sora(600),
    marginTop: 10,
    color: Colors.light.error,
  },
});
