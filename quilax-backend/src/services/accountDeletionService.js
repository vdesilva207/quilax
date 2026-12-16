import crypto from "crypto";
import bcrypt from "bcryptjs";
import prisma from "../lib/prisma.js";

/**
 * Apple 5.1.1(v): close account + remove personal data without breaking quiz FKs.
 * Soft-anonymize the User shell; scrub PII; delete personal rows.
 */
export async function anonymizeAndCloseAccount(userId) {
  const id = Number(userId);
  if (!Number.isFinite(id)) {
    const err = new Error("Usuario inválido");
    err.status = 400;
    throw err;
  }

  const user = await prisma.user.findUnique({
    where: { id },
    select: { id: true, email: true, role: true },
  });
  if (!user) {
    const err = new Error("Usuario no encontrado");
    err.status = 404;
    throw err;
  }
  if (user.role === "ADMIN") {
    const err = new Error("No se puede eliminar una cuenta de administrador");
    err.status = 403;
    throw err;
  }

  if (String(user.email || "").endsWith("@deleted.quilax.invalid")) {
    return { alreadyDeleted: true, userId: id };
  }

  const randomPassword = await bcrypt.hash(
    crypto.randomBytes(32).toString("hex"),
    10,
  );
  const closedEmail = `deleted_${id}@deleted.quilax.invalid`;
  const closedUsername = `deleted_${id}`;

  await prisma.$transaction(async (tx) => {
    await tx.pushToken.deleteMany({ where: { userId: id } });
    await tx.notification.deleteMany({ where: { userId: id } });
    await tx.follow.deleteMany({
      where: { OR: [{ followerId: id }, { followingId: id }] },
    });
    await tx.userBlock.deleteMany({
      where: { OR: [{ blockerId: id }, { blockedId: id }] },
    });
    await tx.userMute.deleteMany({
      where: { OR: [{ userId: id }, { mutedUserId: id }] },
    });
    await tx.supportMessage.deleteMany({ where: { userId: id } });
    await tx.supportTicket.deleteMany({ where: { userId: id } });
    await tx.post.deleteMany({ where: { userId: id } });
    await tx.message.deleteMany({
      where: { OR: [{ fromUserId: id }, { toUserId: id }] },
    });
    await tx.enhancedKyc.deleteMany({ where: { userId: id } });

    await tx.user.update({
      where: { id },
      data: {
        email: closedEmail,
        username: closedUsername,
        password: randomPassword,
        fullName: null,
        bio: null,
        profilePhoto: null,
        dateOfBirth: null,
        isOver18: false,
        country: null,
        nationality: null,
        province: null,
        gender: null,
        timezone: null,
        emailVerified: false,
        emailVerificationToken: null,
        emailVerificationExpires: null,
        resetPasswordToken: null,
        resetPasswordExpires: null,
        twoFactorSecret: null,
        twoFactorEnabled: false,
        adminPassword: null,
        lastLoginAt: null,
        lastLoginIp: null,
        guardianPhotoUrl: null,
        verificationVideoUrl: null,
        idDocumentUrl: null,
        idDocumentType: null,
        idDocumentNumber: null,
        idVerified: false,
        idVerifiedAt: null,
        stripeIdentitySessionId: null,
        livenessCompletedAt: null,
        profilePublic: false,
        showQuizHistory: false,
        showPrizes: false,
        notificationSettings: null,
        isBankVerified: false,
        bankAccountIban: null,
        bankAccountName: null,
        bankAccountBic: null,
        stripeConnectAccountId: null,
        balance: 0,
        withdrawableBalance: 0,
        points: 0,
        isBanned: true,
      },
    });
  });

  return { alreadyDeleted: false, userId: id };
}

export default { anonymizeAndCloseAccount };
