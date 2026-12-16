import prisma from "../lib/prisma.js";
import { CREDIT_TO_EUR } from "../constants/money.js";

export async function getBalance(userId, tx = prisma) {
  const user = await tx.user.findUnique({
    where: { id: Number(userId) },
    select: { balance: true, withdrawableBalance: true, currency: true },
  });
  if (!user) throw new Error("Usuario no encontrado");
  return {
    balance: user.balance,
    withdrawableBalance: user.withdrawableBalance ?? 0,
    currency: user.currency,
  };
}

export async function assertSufficientBalance(userId, amount) {
  const user = await getBalance(userId);
  if (user.balance < amount) {
    const err = new Error("Saldo insuficiente");
    err.status = 400;
    throw err;
  }
  return user;
}

export async function assertSufficientWithdrawable(userId, amount) {
  const user = await getBalance(userId);
  if (user.withdrawableBalance < amount) {
    const err = new Error(
      "Saldo retirable insuficiente. Los créditos comprados in-app no se pueden retirar.",
    );
    err.status = 400;
    err.code = "INSUFFICIENT_WITHDRAWABLE";
    throw err;
  }
  return user;
}

/**
 * @param {number} userId
 * @param {number} amount
 * @param {object} meta
 * @param {boolean} [meta.withdrawable=false] — bank deposits & prizes true; IAP false
 * @param {import('@prisma/client').Prisma.TransactionClient} [tx]
 */
export async function creditBalance(userId, amount, meta = {}, tx = prisma) {
  const value = Number(amount);
  if (value <= 0) throw new Error("Importe inválido");

  const data = { balance: { increment: value } };
  if (meta.withdrawable) {
    data.withdrawableBalance = { increment: value };
  }

  await tx.user.update({
    where: { id: Number(userId) },
    data,
  });

  if (meta.type) {
    await tx.transaction.create({
      data: {
        userId: Number(userId),
        amount: value,
        currency: meta.currency || "CREDIT",
        type: meta.type,
        quizId: meta.quizId ?? null,
        ipAddress: meta.ipAddress ?? null,
      },
    });
  }

  return getBalance(userId, tx);
}

/**
 * Spend play-first: non-withdrawable (balance - withdrawable) then withdrawable.
 */
export async function debitBalance(userId, amount, meta = {}, tx = prisma) {
  const value = Number(amount);
  if (value <= 0) throw new Error("Importe inválido");

  const user = await tx.user.findUnique({
    where: { id: Number(userId) },
    select: { balance: true, withdrawableBalance: true },
  });

  if (!user || user.balance < value) {
    const err = new Error("Saldo insuficiente");
    err.status = 400;
    throw err;
  }

  const withdrawable = user.withdrawableBalance ?? 0;
  const nonWithdrawable = Math.max(0, user.balance - withdrawable);
  const fromNon = Math.min(value, nonWithdrawable);
  const fromWithdrawable = value - fromNon;

  await tx.user.update({
    where: { id: Number(userId) },
    data: {
      balance: { decrement: value },
      ...(fromWithdrawable > 0
        ? { withdrawableBalance: { decrement: fromWithdrawable } }
        : {}),
    },
  });

  if (meta.type) {
    await tx.transaction.create({
      data: {
        userId: Number(userId),
        amount: value,
        currency: meta.currency || "CREDIT",
        type: meta.type,
        quizId: meta.quizId ?? null,
        ipAddress: meta.ipAddress ?? null,
      },
    });
  }

  return getBalance(userId, tx);
}

/**
 * Cash-out: requires and debits withdrawableBalance (and balance).
 */
export async function debitWithdrawable(userId, amount, meta = {}, tx = prisma) {
  const value = Number(amount);
  if (value <= 0) throw new Error("Importe inválido");

  const user = await tx.user.findUnique({
    where: { id: Number(userId) },
    select: { balance: true, withdrawableBalance: true },
  });

  if (!user || user.balance < value) {
    const err = new Error("Saldo insuficiente");
    err.status = 400;
    throw err;
  }
  if ((user.withdrawableBalance ?? 0) < value) {
    const err = new Error(
      "Saldo retirable insuficiente. Los créditos comprados in-app no se pueden retirar.",
    );
    err.status = 400;
    err.code = "INSUFFICIENT_WITHDRAWABLE";
    throw err;
  }

  await tx.user.update({
    where: { id: Number(userId) },
    data: {
      balance: { decrement: value },
      withdrawableBalance: { decrement: value },
    },
  });

  if (meta.type) {
    await tx.transaction.create({
      data: {
        userId: Number(userId),
        amount: meta.signedAmount ?? -value,
        currency: meta.currency || "EUR",
        type: meta.type,
        quizId: meta.quizId ?? null,
        ipAddress: meta.ipAddress ?? null,
      },
    });
  }

  return getBalance(userId, tx);
}

/** Restore a failed/rejected withdraw into both buckets. */
export async function creditWithdrawable(userId, amount, meta = {}, tx = prisma) {
  return creditBalance(
    userId,
    amount,
    { ...meta, withdrawable: true },
    tx,
  );
}

export function creditsToEur(credits) {
  return Number(credits) * CREDIT_TO_EUR;
}

export default {
  getBalance,
  assertSufficientBalance,
  assertSufficientWithdrawable,
  creditBalance,
  debitBalance,
  debitWithdrawable,
  creditWithdrawable,
  creditsToEur,
};
