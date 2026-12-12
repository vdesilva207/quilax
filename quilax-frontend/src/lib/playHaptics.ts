import { Platform } from 'react-native';

type HapticsModule = typeof import('expo-haptics');

let haptics: HapticsModule | null | undefined;

async function loadHaptics(): Promise<HapticsModule | null> {
  if (haptics !== undefined) return haptics;
  if (Platform.OS === 'web') {
    haptics = null;
    return null;
  }
  try {
    haptics = await import('expo-haptics');
    return haptics;
  } catch {
    haptics = null;
    return null;
  }
}

export async function hapticAnswerResult(isCorrect?: boolean | null) {
  const mod = await loadHaptics();
  if (!mod) return;
  try {
    if (isCorrect === true) {
      await mod.notificationAsync(mod.NotificationFeedbackType.Success);
    } else if (isCorrect === false) {
      await mod.notificationAsync(mod.NotificationFeedbackType.Error);
    } else {
      await mod.impactAsync(mod.ImpactFeedbackStyle.Light);
    }
  } catch {
    /* ignore — simulator / unsupported */
  }
}

export async function hapticFinish() {
  const mod = await loadHaptics();
  if (!mod) return;
  try {
    await mod.notificationAsync(mod.NotificationFeedbackType.Success);
  } catch {
    /* ignore */
  }
}

export async function hapticSelect() {
  const mod = await loadHaptics();
  if (!mod) return;
  try {
    await mod.selectionAsync();
  } catch {
    /* ignore */
  }
}
