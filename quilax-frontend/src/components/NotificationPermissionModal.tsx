import React from 'react';
import {
  Modal,
  View,
  Text,
  Pressable,
  StyleSheet,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useTranslation } from 'react-i18next';
import { Colors, Spacing, MaxContentWidth, titleTypeface, sora } from '@/constants/theme';
import { brandGradientProps } from '@/constants/gradients';
import { MobileModalFrame } from '@/components/ui/MobileModalFrame';

type Props = {
  visible: boolean;
  onAllow: () => void;
  onDeny: () => void;
};

/**
 * Soft-ask de Quilax antes del diálogo del sistema — bottom sheet.
 */
export function NotificationPermissionModal({ visible, onAllow, onDeny }: Props) {
  const { t } = useTranslation();
  const { height } = useWindowDimensions();
  const reasons = String(t('notif.reasons') || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onDeny}>
      <MobileModalFrame onBackdropPress={onDeny} justify="flex-end">
        <View
          style={[
            styles.sheet,
            {
              maxHeight: Math.min(height * 0.72, 520),
            },
          ]}
        >
          <View style={styles.handle} />
          <LinearGradient {...brandGradientProps} style={styles.topStripe} />
          <Text style={styles.brand}>QUILAX</Text>
          <Text style={styles.title}>{t('notif.title')}</Text>
          <Text style={styles.body}>{t('notif.body')}</Text>
          {reasons.length > 0 ? (
            <View style={styles.reasons}>
              {reasons.map((line) => (
                <Text key={line} style={styles.reasonLine}>
                  {line.replace(/^[•\-]\s*/, '· ')}
                </Text>
              ))}
            </View>
          ) : null}
          <Pressable style={styles.primaryBtn} onPress={onAllow}>
            <Text style={styles.primaryBtnText}>{t('notif.allow')}</Text>
          </Pressable>
          <Pressable style={styles.secondaryBtn} onPress={onDeny}>
            <Text style={styles.secondaryBtnText}>{t('notif.notNow')}</Text>
          </Pressable>
          <Text style={styles.footnote}>
            {Platform.OS === 'web' ? t('notif.footnoteWeb') : t('notif.footnoteNative')}
          </Text>
        </View>
      </MobileModalFrame>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: {
    width: '100%',
    maxWidth: MaxContentWidth,
    backgroundColor: Colors.light.background || '#FFF',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.five,
    overflow: 'hidden',
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(28,25,23,0.18)',
    marginBottom: Spacing.three,
  },
  topStripe: {
    height: 4,
    width: '100%',
    borderRadius: 2,
    marginBottom: Spacing.three,
  },
  brand: {
    ...sora(800),
    fontSize: 13,
    color: Colors.light.textSecondary,
    letterSpacing: 1.4,
    marginBottom: 6,
  },
  title: {
    ...titleTypeface,
    fontSize: 22,
    fontWeight: '800',
    color: Colors.light.text,
    marginBottom: Spacing.two,
    letterSpacing: -0.3,
  },
  body: {
    ...sora(500),
    fontSize: 15,
    lineHeight: 22,
    color: Colors.light.textSecondary,
    marginBottom: Spacing.three,
  },
  reasons: {
    gap: 8,
    marginBottom: Spacing.four,
  },
  reasonLine: {
    ...sora(600),
    fontSize: 14,
    lineHeight: 20,
    color: Colors.light.text,
  },
  primaryBtn: {
    backgroundColor: Colors.light.text,
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: 'center',
  },
  primaryBtnText: {
    color: '#FFF',
    fontWeight: '800',
    fontSize: 16,
  },
  secondaryBtn: {
    marginTop: Spacing.two,
    paddingVertical: 12,
    alignItems: 'center',
  },
  secondaryBtnText: {
    color: Colors.light.textSecondary,
    fontWeight: '700',
    fontSize: 14,
  },
  footnote: {
    marginTop: Spacing.two,
    fontSize: 11,
    lineHeight: 16,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
});

export default NotificationPermissionModal;
