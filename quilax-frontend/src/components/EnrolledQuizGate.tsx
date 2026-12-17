import { useCallback, useEffect, useRef } from 'react';
import { usePathname, useRouter } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import apiClient from '@/lib/api';
import { quizRunService } from '@/services/quizRunService';
import {
  clearLobbyReentrySnooze,
  isLobbyReentrySnoozed,
} from '@/lib/lobbyLeaveSnooze';

/** Auto-enter countdown for enrolled quizzes at T−30s, wherever the user is. */
const AUTO_ENTER_MS = 30_000;
const LOBBY_WINDOW_MS = 60_000;
/** Far from lobby — soft poll to cut /home stampede as users grow. */
const POLL_IDLE_MS = 10_000;
/** Inside lobby window — snappier so T−30s lock-in still feels instant. */
const POLL_LOBBY_MS = 3_500;

function withJitter(ms: number) {
  const jitter = Math.floor(ms * 0.2 * Math.random());
  return ms + jitter;
}

export default function EnrolledQuizGate() {
  const router = useRouter();
  const pathname = usePathname();
  const { isAuthenticated, token } = useAuth() as any;
  const enteringRef = useRef(false);
  const nearLobbyRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const tick = useCallback(async () => {
    if (!isAuthenticated || enteringRef.current) return;
    let nearLobby = false;
    try {
      if (token) apiClient.setToken(token);
      const res = await apiClient.get('/home');
      const data = res?.data || res;
      const items = data?.myUpcomingEnrollments || [];
      const now = Date.now();

      for (const item of items) {
        const startsAt = item?.startsAt ? new Date(item.startsAt).getTime() : null;
        if (startsAt == null || Number.isNaN(startsAt)) continue;
        const msUntil = startsAt - now;
        // Ignore far placeholder schedules (join-start soft-launch ~30d ahead).
        if (msUntil > 6 * 60 * 60 * 1000) continue;
        if (msUntil <= LOBBY_WINDOW_MS + 30_000 && msUntil > -45_000) {
          nearLobby = true;
        }
        // Only act in the last minute (lobby window) through a short grace after start
        if (msUntil > LOBBY_WINDOW_MS || msUntil < -45_000) continue;

        let runId = item.activeRunId ? Number(item.activeRunId) : null;
        if (!runId && msUntil <= LOBBY_WINDOW_MS) {
          try {
            const ensured = await apiClient.post(`/quiz-play/ensure-run/${item.quizId}`);
            runId = ensured?.run?.id ? Number(ensured.run.id) : null;
          } catch {
            /* lobby may not be open yet */
          }
        }
        if (!runId) continue;

        const onThisRun =
          typeof pathname === 'string' &&
          (pathname.includes(`/quiz/run/${runId}`) ||
            pathname.endsWith(`/run/${runId}`));
        if (onThisRun) continue;

        if (msUntil > AUTO_ENTER_MS && isLobbyReentrySnoozed(runId, now)) {
          continue;
        }
        if (msUntil <= AUTO_ENTER_MS) clearLobbyReentrySnooze(runId);

        if (msUntil > AUTO_ENTER_MS) continue;

        enteringRef.current = true;
        try {
          await quizRunService.joinQuiz(runId);
        } catch {
          /* already joined is fine */
        }
        router.push(`/(app)/quiz/run/${runId}`);
        enteringRef.current = false;
        nearLobbyRef.current = true;
        return;
      }
    } catch {
      /* ignore transient home errors */
    } finally {
      nearLobbyRef.current = nearLobby;
    }
  }, [isAuthenticated, token, pathname, router]);

  useEffect(() => {
    if (!isAuthenticated) return undefined;

    let cancelled = false;
    const schedule = () => {
      if (cancelled) return;
      const base = nearLobbyRef.current ? POLL_LOBBY_MS : POLL_IDLE_MS;
      timerRef.current = setTimeout(async () => {
        await tick();
        schedule();
      }, withJitter(base));
    };

    // Delay first poll so boot /home is not raced by this gate (cold-start timeouts).
    timerRef.current = setTimeout(() => {
      if (cancelled) return;
      void tick().then(schedule);
    }, 3500);
    return () => {
      cancelled = true;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [isAuthenticated, tick]);

  return null;
}
