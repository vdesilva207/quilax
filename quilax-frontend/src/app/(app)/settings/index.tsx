import { Text, StyleSheet, Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Colors, Spacing, sora, titleTypeface } from '@/constants/theme';
import { AppScreen, AppHeader, AppSection } from '@/components/ui/AppScreen';

type SettingsLink = {
  title: string;
  href: string;
  hint?: string;
};

export default function SettingsScreen() {
  const router = useRouter();
  const { t } = useTranslation();

  const accountLinks: SettingsLink[] = [
    { title: t('settings.personalInfo'), href: '/settings/account' },
    {
      title: t('settings.currency'),
      href: '/settings/currency',
      hint: t('settings.currencyHint'),
    },
    { title: t('settings.language'), href: '/settings/language' },
  ];

  const privacyLinks: SettingsLink[] = [
    { title: t('settings.privacy'), href: '/settings/privacy' },
    { title: t('settings.security'), href: '/settings/security' },
    { title: t('settings.notifications'), href: '/settings/notifications' },
    { title: t('settings.blockedUsers'), href: '/settings/blocked' },
  ];

  const supportLinks: SettingsLink[] = [
    { title: t('settings.helpCenter'), href: '/settings/help', hint: t('settings.helpHint') },
    { title: t('settings.faq'), href: '/settings/faq' },
    {
      title: t('settings.support'),
      href: '/settings/tickets',
      hint: t('settings.supportHint'),
    },
    {
      title: t('settings.terms'),
      href: '/settings/terms',
      hint: t('settings.termsHint'),
    },
  ];

  const renderGroup = (links: SettingsLink[]) => (
    <View style={styles.group}>
      {links.map((link, index) => (
        <Pressable
          key={link.href}
          onPress={() => router.push(link.href as any)}
          style={({ pressed }) => [
            styles.row,
            index < links.length - 1 && styles.rowBorder,
            pressed && styles.rowPressed,
          ]}
          accessibilityRole="button"
        >
          <View style={styles.rowText}>
            <Text style={styles.itemTitle}>{link.title}</Text>
            {link.hint ? <Text style={styles.itemHint}>{link.hint}</Text> : null}
          </View>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
      ))}
    </View>
  );

  return (
    <AppScreen>
      <AppHeader title={t('settings.title')} subtitle={t('settings.subtitle')} />

      <AppSection title={t('settings.groupAccount')} accentIndex={0}>
        {renderGroup(accountLinks)}
      </AppSection>

      <AppSection title={t('settings.groupPrivacy')} accentIndex={1}>
        {renderGroup(privacyLinks)}
      </AppSection>

      <AppSection title={t('settings.groupSupport')} accentIndex={2}>
        {renderGroup(supportLinks)}
      </AppSection>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  group: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(28,25,23,0.10)',
    backgroundColor: Colors.light.backgroundElement,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: Spacing.three,
    gap: 12,
    minHeight: 56,
  },
  rowBorder: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(28,25,23,0.10)',
  },
  rowPressed: {
    backgroundColor: 'rgba(28,25,23,0.04)',
  },
  rowText: { flex: 1 },
  itemTitle: {
    ...titleTypeface,
    fontSize: 16,
    fontWeight: '700',
    color: Colors.light.text,
    letterSpacing: -0.2,
  },
  itemHint: {
    ...sora(500),
    marginTop: 3,
    fontSize: 12,
    lineHeight: 17,
    color: Colors.light.textSecondary,
  },
  chevron: {
    fontSize: 22,
    fontWeight: '300',
    color: Colors.light.textSecondary,
    marginTop: -2,
  },
});
