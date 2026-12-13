import { useCallback, useEffect, useMemo, useState } from 'react';
import { Text, StyleSheet, ActivityIndicator, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Colors, Spacing, titleTypeface, sora } from '@/constants/theme';
import { AppScreen, AppHeader, AppSection } from '@/components/ui/AppScreen';
import apiClient from '@/lib/api';
import { normalizeAppLanguage, type AppLanguage } from '@/i18n';

import privacyEs from '@/i18n/legal/privacy.es.json';
import privacyEn from '@/i18n/legal/privacy.en.json';
import privacyFr from '@/i18n/legal/privacy.fr.json';
import privacyDe from '@/i18n/legal/privacy.de.json';
import privacyPt from '@/i18n/legal/privacy.pt.json';
import privacyNl from '@/i18n/legal/privacy.nl.json';
import privacyIt from '@/i18n/legal/privacy.it.json';

type Section = { title: string; body: string };

const PRIVACY_BY_LANG: Record<AppLanguage, Section[]> = {
  es: privacyEs as Section[],
  en: privacyEn as Section[],
  fr: privacyFr as Section[],
  de: privacyDe as Section[],
  pt: privacyPt as Section[],
  nl: privacyNl as Section[],
  it: privacyIt as Section[],
};

function parseMarkdownSections(content: string, fallback: Section[]) {
  const lines = String(content || '').split('\n');
  const sections: Section[] = [];
  let title = '';
  let body: string[] = [];
  const flush = () => {
    if (title) sections.push({ title, body: body.join('\n').trim() });
    title = '';
    body = [];
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith('## ')) {
      flush();
      title = line.replace(/^##\s+/, '');
    } else if (line.startsWith('# ')) {
      // document title — skip
    } else if (line.startsWith('- ')) {
      body.push(`• ${line.replace(/^- /, '')}`);
    } else if (line) {
      body.push(line);
    } else if (body.length) {
      body.push('');
    }
  }
  flush();
  return sections.length ? sections : fallback;
}

function Paragraphs({ text }: { text: string }) {
  const chunks = String(text || '')
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  return (
    <View style={styles.paragraphs}>
      {chunks.map((p, i) => (
        <Text key={`${i}-${p.slice(0, 12)}`} style={styles.text}>
          {p}
        </Text>
      ))}
    </View>
  );
}

export default function PrivacyPolicyScreen() {
  const { t, i18n } = useTranslation();
  const lang = useMemo(() => normalizeAppLanguage(i18n.language), [i18n.language]);
  const fallbackSections = PRIVACY_BY_LANG[lang] || PRIVACY_BY_LANG.es;
  const [sections, setSections] = useState<Section[]>(fallbackSections);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    // API only serves Spanish markdown; use translated fallbacks for other languages.
    if (lang !== 'es') {
      setSections(PRIVACY_BY_LANG[lang] || PRIVACY_BY_LANG.en);
      setLoading(false);
      return;
    }
    try {
      const data = await apiClient.get('/legal/privacy-policy');
      if (data?.content) setSections(parseMarkdownSections(data.content, PRIVACY_BY_LANG.es));
      else setSections(PRIVACY_BY_LANG.es);
    } catch {
      setSections(PRIVACY_BY_LANG.es);
    } finally {
      setLoading(false);
    }
  }, [lang]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <AppScreen>
      <AppHeader title={t('settings.privacyPage.title')} showBack backHref="/(app)/settings" />
      <AppSection title={t('settings.privacyPage.introSection')} accentIndex={0}>
        <Text style={styles.intro}>{t('settings.privacyPage.intro')}</Text>
        {loading ? (
          <ActivityIndicator color={Colors.light.primary} style={{ marginVertical: Spacing.four }} />
        ) : (
          <View style={styles.list}>
            {sections.map((section, index) => (
              <View key={section.title} style={styles.article}>
                <View style={styles.articleHead}>
                  <Text style={styles.articleIndex}>{String(index + 1).padStart(2, '0')}</Text>
                  <Text style={styles.sectionTitle}>{section.title.replace(/^\d+\.\s*/, '')}</Text>
                </View>
                <Paragraphs text={section.body} />
              </View>
            ))}
          </View>
        )}
        <Text style={styles.footer}>
          {t('settings.privacyPage.footer', { date: t('settings.privacyPage.footerDate') })}
        </Text>
      </AppSection>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  intro: {
    ...sora(500),
    fontSize: 14,
    color: Colors.light.textSecondary,
    lineHeight: 21,
    marginBottom: Spacing.three,
  },
  list: {
    gap: Spacing.three,
  },
  article: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(28,25,23,0.10)',
    backgroundColor: Colors.light.backgroundElement,
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.three,
    gap: Spacing.two,
  },
  articleHead: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  articleIndex: {
    ...sora(700),
    fontSize: 12,
    color: Colors.light.textSecondary,
    letterSpacing: 0.6,
    marginTop: 3,
    minWidth: 22,
  },
  sectionTitle: {
    ...titleTypeface,
    flex: 1,
    fontSize: 16,
    fontWeight: '800',
    color: Colors.light.text,
    letterSpacing: -0.2,
    lineHeight: 22,
  },
  paragraphs: {
    gap: 8,
    paddingLeft: 32,
  },
  text: {
    ...sora(500),
    fontSize: 14,
    color: Colors.light.textSecondary,
    lineHeight: 21,
  },
  footer: {
    marginTop: Spacing.four,
    fontSize: 12,
    color: Colors.light.textSecondary,
    textAlign: 'center',
    lineHeight: 18,
  },
});
