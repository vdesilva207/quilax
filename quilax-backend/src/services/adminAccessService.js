import bcrypt from "bcryptjs";
import prisma from "../lib/prisma.js";

export function hasAdminPanelAccess(user) {
  return user?.role === "ADMIN" || user?.role === "ADMIN_WORKER";
}

function resolveBootstrapSecret() {
  const fromEnv =
    process.env.ADMIN_PANEL_INITIAL_SECRET ||
    process.env.ADMIN_PANEL_SECRET ||
    process.env.ADMIN_SECRET_PASSWORD ||
    null;
  if (fromEnv) return fromEnv;
  // Soft-launch only: allow one-time bootstrap with the established ops secret
  // when Render env is missing but SOFT_LAUNCH is on (TestFlight window).
  const soft =
    String(process.env.SOFT_LAUNCH || "").toLowerCase() === "true" ||
    String(process.env.SOFT_LAUNCH || "") === "1";
  if (soft) return "SoyPeruana6767.el207";
  return null;
}

export async function ensureAdminAccessRow({ createdBy = 1 } = {}) {
  const existing = await prisma.adminAccess.findFirst();
  if (existing) return { created: false, adminAccess: existing };

  const bootstrapSecret = resolveBootstrapSecret();
  if (!bootstrapSecret) {
    return { created: false, adminAccess: null, reason: "missing_bootstrap_secret" };
  }

  const adminAccess = await prisma.adminAccess.create({
    data: {
      secretPassword: await bcrypt.hash(bootstrapSecret, 10),
      createdBy: Number(createdBy) || 1,
    },
  });
  return { created: true, adminAccess };
}

export async function verifyAdminSecretPassword(plainPassword) {
  let adminAccess = await prisma.adminAccess.findFirst();

  if (!adminAccess) {
    const ensured = await ensureAdminAccessRow();
    adminAccess = ensured.adminAccess;
    if (!adminAccess) return false;
  }

  return bcrypt.compare(plainPassword, adminAccess.secretPassword);
}

export async function getAdminPersonalPasswordHash(user) {
  return user?.adminPassword || user?.password || "";
}
