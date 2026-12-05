import { Platform } from 'react-native';

let Notifications = null;
try {
  // eslint-disable-next-line global-require
  Notifications = require('expo-notifications');
} catch {
  Notifications = null;
}

const CHANNEL_ID = 'quilax-lobby-urgent';
const pendingByRunId = new Map();

async function ensureUrgentChannel() {
  if (!Notifications || Platform.OS !== 'android') return;
  if (!Notifications.setNotificationChannelAsync) return;
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'Quiz lobby — urgent',
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 500, 250, 500, 250, 500],
    lightColor: '#FF2D55',
    sound: 'default',
    bypassDnd: false,
    lockscreenVisibility:
      Notifications.AndroidNotificationVisibility?.PUBLIC ?? 1,
  });
}

async function ensurePermission() {
  if (!Notifications) return false;
  try {
    const { status: existing } = await Notifications.getPermissionsAsync();
    if (existing === 'granted') return true;
    const { status } = await Notifications.requestPermissionsAsync();
    return status === 'granted';
  } catch {
    return false;
  }
}

/**
 * Schedule a very noticeable local notification to pull the player back
 * into the lobby. Default delay: 30s after leaving / backgrounding.
 */
export async function scheduleLobbyReturnNotification({
  runId,
  delaySeconds = 30,
  title,
  body,
} = {}) {
  if (!Notifications || Platform.OS === 'web') return null;
  const id = Number(runId);
  if (!Number.isFinite(id) || id <= 0) return null;

  const seconds = Math.max(1, Math.min(Number(delaySeconds) || 30, 120));
  const granted = await ensurePermission();
  if (!granted) return null;

  await cancelLobbyReturnNotification(id);
  await ensureUrgentChannel();

  try {
    const notifId = await Notifications.scheduleNotificationAsync({
      content: {
        title:
          title ||
          '⚠️ ¡VUELVE AL QUIZ AHORA!',
        body:
          body ||
          'Quedan segundos. Toca esta alerta para entrar al lobby antes de que empiece.',
        sound: true,
        priority: Notifications.AndroidNotificationPriority?.MAX,
        interruptionLevel: 'timeSensitive',
        sticky: false,
        channelId: CHANNEL_ID,
        data: {
          quizRunId: id,
          href: `/(app)/quiz/run/${id}`,
          kind: 'lobby-return',
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes?.TIME_INTERVAL
          ? Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL
          : undefined,
        seconds,
        channelId: CHANNEL_ID,
      },
    });
    pendingByRunId.set(id, notifId);
    return notifId;
  } catch (err) {
    console.warn('lobby return notification failed', err?.message || err);
    return null;
  }
}

export async function cancelLobbyReturnNotification(runId) {
  if (!Notifications) return;
  const id = Number(runId);
  const notifId = pendingByRunId.get(id);
  if (notifId) {
    try {
      await Notifications.cancelScheduledNotificationAsync(notifId);
    } catch {
      /* ignore */
    }
    pendingByRunId.delete(id);
  }
  // Also dismiss any already-presented lobby alerts for this run
  try {
    const presented = await Notifications.getPresentedNotificationsAsync?.();
    if (Array.isArray(presented)) {
      for (const n of presented) {
        const data = n?.request?.content?.data;
        if (Number(data?.quizRunId) === id || data?.kind === 'lobby-return') {
          await Notifications.dismissNotificationAsync?.(n.request.identifier);
        }
      }
    }
  } catch {
    /* ignore */
  }
}
