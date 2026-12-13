import { PrismaClient } from "@prisma/client";

/**
 * Apply DB_POOL_SIZE as Prisma connection_limit (+ pool_timeout) when missing.
 * Soft-launch: one API instance should not open unbounded PG connections.
 */
function withPoolParams(url) {
  if (!url) return url;
  const pool = Number.parseInt(process.env.DB_POOL_SIZE || "50", 10);
  const poolTimeout = Number.parseInt(process.env.DB_POOL_TIMEOUT || "30", 10);
  try {
    const parsed = new URL(url);
    if (
      Number.isFinite(pool) &&
      pool >= 1 &&
      !parsed.searchParams.has("connection_limit")
    ) {
      parsed.searchParams.set("connection_limit", String(pool));
    }
    if (
      Number.isFinite(poolTimeout) &&
      poolTimeout >= 1 &&
      !parsed.searchParams.has("pool_timeout")
    ) {
      parsed.searchParams.set("pool_timeout", String(poolTimeout));
    }
    return parsed.toString();
  } catch {
    let resolved = url;
    if (
      Number.isFinite(pool) &&
      pool >= 1 &&
      !/[?&]connection_limit=/.test(resolved)
    ) {
      const sep = resolved.includes("?") ? "&" : "?";
      resolved = `${resolved}${sep}connection_limit=${pool}`;
    }
    if (
      Number.isFinite(poolTimeout) &&
      poolTimeout >= 1 &&
      !/[?&]pool_timeout=/.test(resolved)
    ) {
      const sep = resolved.includes("?") ? "&" : "?";
      resolved = `${resolved}${sep}pool_timeout=${poolTimeout}`;
    }
    return resolved;
  }
}

function resolveDatabaseUrl() {
  const url = process.env.DATABASE_URL;
  if (!url) return url;
  let resolved = url;
  // Render Postgres requires SSL; append if missing (common deploy misconfig).
  if (
    process.env.NODE_ENV === "production" &&
    !resolved.includes("sslmode=") &&
    !resolved.includes("ssl=")
  ) {
    const sep = resolved.includes("?") ? "&" : "?";
    resolved = `${resolved}${sep}sslmode=require`;
  }
  return withPoolParams(resolved);
}

const prisma = new PrismaClient({
  log: ["error", "warn"],
  datasources: {
    db: {
      url: resolveDatabaseUrl(),
    },
  },
});

export default prisma;
