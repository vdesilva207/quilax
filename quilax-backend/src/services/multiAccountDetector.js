import prisma from "../lib/prisma.js";
import redis from "../lib/redis.js";
import { logSuspiciousActivity, SuspiciousTypes } from "./suspiciousLogger.js";

/**
 * Máximo número de cuentas desde una misma IP
 * que pueden participar en un mismo quizRun
 */
const MAX_ACCOUNTS_PER_IP = 3;
/** Soft-launch: cache IP checks so answer spikes don't scan Postgres every hit. */
const CACHE_TTL_SEC = 20;

/**
 * Detectar múltiples cuentas desde misma IP (count + Redis cache).
 */
export async function detectMultiAccount({
  quizRunId,
  userId,
  ip,
}) {
  if (!ip || typeof ip !== "string") {
    return { allowed: true };
  }

  const cacheKey = `anticheat:ip:${quizRunId}:${ip}`;

  try {
    const cached = await redis.get(cacheKey);
    if (cached === "ok") return { allowed: true };
    if (cached === "deny") {
      return { allowed: false, reason: "MULTI_ACCOUNT_IP" };
    }
  } catch {
    /* ignore cache miss errors */
  }

  try {
    // Cheap aggregate — never load all participants into memory.
    const sameIpCount = await prisma.quizParticipant.count({
      where: {
        quizRunId,
        user: { lastLoginIp: ip },
      },
    });

    if (sameIpCount > MAX_ACCOUNTS_PER_IP) {
      logSuspiciousActivity({
        type: SuspiciousTypes.MULTI_ACCOUNT_IP,
        userId,
        quizRunId,
        ip,
        details: {
          count: sameIpCount,
        },
      });
      try {
        await redis.set(cacheKey, "deny", "EX", CACHE_TTL_SEC);
      } catch {
        /* ignore */
      }
      return {
        allowed: false,
        reason: "MULTI_ACCOUNT_IP",
      };
    }

    try {
      await redis.set(cacheKey, "ok", "EX", CACHE_TTL_SEC);
    } catch {
      /* ignore */
    }
    return { allowed: true };
  } catch (err) {
    console.error("❌ multiAccountDetector error", err);
    return { allowed: true }; // fail-safe
  }
}
