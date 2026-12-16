import Stripe from 'stripe';
import prisma from '../lib/prisma.js';
import { getIO } from '../socket.js';
import { detectSuspiciousTransaction, markTransactionAsSuspicious } from './suspiciousTransactionService.js';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

// Configuración de fees
const WITHDRAW_FEE_FIXED = 0.50; // 0.50 EUR fijo
const WITHDRAW_FEE_PERCENTAGE = 0.02; // 2% del monto
const MIN_WITHDRAW_AMOUNT = 5; // Mínimo 5 EUR
const WITHDRAW_SCHEDULE_HOURS = 24; // Horas entre retiros fraccionados

/*
====================================
SOLICITAR RETIRO DE PREMIOS
====================================
*/
export async function createWithdrawRequest(userId, amount, ipAddress = null) {
  try {
    // Obtener configuración de límites
    const settings = await prisma.systemSettings.findFirst();
    const maxWithdrawPerTransaction = settings?.maxWithdrawPerTransaction || 50000;
    const maxWithdrawPerMonth = settings?.maxWithdrawPerMonth || 200000;

    // Validar usuario
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        balance: true,
        withdrawableBalance: true,
        bankAccountIban: true,
        bankAccountName: true,
        bankAccountBic: true,
        isBankVerified: true,
        isOver18: true,
        idVerified: true,
        stripeConnectAccountId: true,
        isBanned: true,
        email: true,
      }
    });

    if (!user) {
      throw new Error('Usuario no encontrado');
    }

    if (user.isBanned) {
      throw new Error('Tu cuenta está suspendida');
    }

    // Validaciones
    if (!user.isOver18) {
      throw new Error('Debes ser mayor de 18 años para retirar fondos');
    }

    // Cash-out always requires Identity in production (soft-launch does not waive).
    const kycRequired =
      process.env.MONEY_REQUIRE_KYC !== 'false' &&
      process.env.MONEY_REQUIRE_KYC !== '0' &&
      !(
        process.env.NODE_ENV !== 'production' &&
        (process.env.DEV_SKIP_KYC === 'true' || process.env.DEV_SKIP_KYC === '1')
      );
    if (kycRequired && !user.idVerified) {
      throw new Error('Debes verificar tu identidad (KYC) antes de retirar');
    }

    const legacyBank = user.isBankVerified && !!user.bankAccountIban;
    const connectBank = user.isBankVerified && !!user.stripeConnectAccountId;
    if (!legacyBank && !connectBank) {
      throw new Error('Debes tener una cuenta bancaria verificada');
    }

    if (user.balance < amount) {
      throw new Error('Saldo insuficiente');
    }
    if ((user.withdrawableBalance ?? 0) < amount) {
      throw new Error(
        'Saldo retirable insuficiente. Los créditos comprados in-app no se pueden retirar.',
      );
    }

    if (amount < MIN_WITHDRAW_AMOUNT) {
      throw new Error(`El monto mínimo de retiro es ${MIN_WITHDRAW_AMOUNT} EUR`);
    }

    // Verificar límite mensual
    const currentMonthWithdraws = await prisma.withdraw.findMany({
      where: {
        userId,
        status: { in: ['REQUESTED', 'PROCESSING', 'COMPLETED'] },
        createdAt: {
          gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1)
        }
      },
      select: { amount: true }
    });

    const monthlyTotal = currentMonthWithdraws.reduce((sum, w) => sum + w.amount, 0);
    if (monthlyTotal + amount > maxWithdrawPerMonth) {
      throw new Error(`Has superado el límite mensual de retiros. Puedes retirar hasta ${maxWithdrawPerMonth - monthlyTotal} EUR este mes.`);
    }

    // Calcular fee
    const processingFee = Math.max(WITHDRAW_FEE_FIXED, amount * WITHDRAW_FEE_PERCENTAGE);
    const totalAmount = amount + processingFee;

    // Verificar si requiere retiro fraccionado
    const requiresFractionation = amount > maxWithdrawPerTransaction;
    
    if (requiresFractionation) {
      return await createFractionatedWithdraws(userId, amount, maxWithdrawPerTransaction, user);
    }

    // Verificar si hay retiro pendiente
    const existingWithdraw = await prisma.withdraw.findFirst({
      where: {
        userId,
        status: { in: ['REQUESTED', 'PROCESSING'] }
      }
    });

    if (existingWithdraw) {
      throw new Error('Ya tienes un retiro en proceso');
    }

    // Crear solicitud de retiro
    const { withdraw, transactionId } = await prisma.$transaction(async (tx) => {
      // Descontar saldo retirable del usuario
      await tx.user.update({
        where: { id: userId },
        data: {
          balance: { decrement: amount },
          withdrawableBalance: { decrement: amount },
        },
      });

      // Registrar transacción
      const transaction = await tx.transaction.create({
        data: {
          userId,
          type: 'WITHDRAW',
          amount: -amount,
          currency: 'EUR',
          ipAddress: ipAddress || null,
        }
      });

      // Crear retiro (Connect puede no tener IBAN local)
      const created = await tx.withdraw.create({
        data: {
          userId,
          amount,
          currency: 'EUR',
          status: 'PROCESSING',
          bankAccountIban: user.bankAccountIban || `CONNECT:${user.stripeConnectAccountId}`,
          bankAccountName: user.bankAccountName || user.email || 'Connect',
          processingFee: Math.round(processingFee * 100) // Convertir a centavos
        }
      });

      return { withdraw: created, transactionId: transaction.id };
    });

    // Detectar sospecha fuera de la tx (notifica admins)
    let heldForReview = false;
    try {
      const suspicious = await detectSuspiciousTransaction(userId, amount, 'WITHDRAW', ipAddress);
      if (suspicious.isSuspicious) {
        await markTransactionAsSuspicious(transactionId, suspicious.reasons);
        await prisma.withdraw.update({
          where: { id: withdraw.id },
          data: {
            status: 'REQUESTED',
            failureReason: `Revisión manual: ${suspicious.reasons.join('; ')}`.slice(0, 500),
          },
        });
        heldForReview = true;
        console.warn(`⚠️ Withdraw ${withdraw.id} held for review (user ${userId})`);
      }
    } catch (suspErr) {
      console.error('Suspicious check failed (continuing):', suspErr?.message || suspErr);
    }

    // Procesar automáticamente con Stripe solo si no está en revisión
    if (!heldForReview) {
      try {
        await processWithdrawRequest(withdraw.id);
      } catch (error) {
        // Si falla el procesamiento, marcar como fallido
        await prisma.withdraw.update({
          where: { id: withdraw.id },
          data: {
            status: 'REJECTED',
            failureReason: error.message
          }
        });

        // Devolver saldo retirable al usuario
        await prisma.$transaction(async (tx) => {
          await tx.user.update({
            where: { id: userId },
            data: {
              balance: { increment: amount },
              withdrawableBalance: { increment: amount },
            },
          });

          await tx.transaction.create({
            data: {
              userId,
              type: 'WITHDRAW',
              amount: amount,
              currency: 'EUR'
            }
          });
        });

        throw error;
      }
    }

    // Notificar al usuario
    const io = getIO();
    io.to(`user:${userId}`).emit('withdraw:requested', {
      amount,
      processingFee,
      totalAmount,
      heldForReview,
      message: heldForReview
        ? `Solicitud de retiro de ${amount} EUR en revisión de seguridad.`
        : `Solicitud de retiro de ${amount} EUR recibida. Procesando...`
    });

    return {
      withdraw: heldForReview
        ? await prisma.withdraw.findUnique({ where: { id: withdraw.id } })
        : withdraw,
      processingFee,
      totalAmount,
      estimatedTime: heldForReview ? 'Revisión manual (1–3 días)' : '1-3 días hábiles',
      fractionated: false,
      heldForReview,
    };

  } catch (error) {
    console.error('Error creating withdraw request:', error);
    throw error;
  }
}

/*
====================================
CREAR RETIROS FRACCIONADOS AUTOMÁTICOS
====================================
*/
async function createFractionatedWithdraws(userId, totalAmount, maxPerTransaction, user) {
  // Calcular número de retiros necesarios
  const numWithdraws = Math.ceil(totalAmount / maxPerTransaction);
  const withdrawAmounts = [];
  
  for (let i = 0; i < numWithdraws; i++) {
    if (i === numWithdraws - 1) {
      // Último retiro con el resto
      withdrawAmounts.push(totalAmount - (maxPerTransaction * (numWithdraws - 1)));
    } else {
      withdrawAmounts.push(maxPerTransaction);
    }
  }

  // Verificar límite mensual para todos los retiros fraccionados
  const settings = await prisma.systemSettings.findFirst();
  const maxWithdrawPerMonth = settings?.maxWithdrawPerMonth || 200000;

  const currentMonthWithdraws = await prisma.withdraw.findMany({
    where: {
      userId,
      status: { in: ['REQUESTED', 'PROCESSING', 'COMPLETED'] },
      createdAt: {
        gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1)
      }
    },
    select: { amount: true }
  });

  const monthlyTotal = currentMonthWithdraws.reduce((sum, w) => sum + w.amount, 0);
  if (monthlyTotal + totalAmount > maxWithdrawPerMonth) {
    throw new Error(`El monto total excede tu límite mensual. Puedes retirar hasta ${maxWithdrawPerMonth - monthlyTotal} EUR este mes.`);
  }

  // Crear retiros fraccionados
  const withdraws = [];
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    // Descontar saldo retirable total del usuario
    await tx.user.update({
      where: { id: userId },
      data: {
        balance: { decrement: totalAmount },
        withdrawableBalance: { decrement: totalAmount },
      },
    });

    // Registrar transacción total
    const transaction = await tx.transaction.create({
      data: {
        userId,
        type: 'WITHDRAW',
        amount: -totalAmount,
        currency: 'EUR'
      }
    });

    // Detectar transacción sospechosa
    const suspicious = await detectSuspiciousTransaction(userId, totalAmount, 'WITHDRAW');
    if (suspicious.isSuspicious) {
      await markTransactionAsSuspicious(transaction.id, suspicious.reasons);
    }

    // Crear retiro principal
    const parentWithdraw = await tx.withdraw.create({
      data: {
        userId,
        amount: totalAmount,
        currency: 'EUR',
        status: 'PROCESSING',
        bankAccountIban: user.bankAccountIban,
        bankAccountName: user.bankAccountName,
        processingFee: 0, // No se cobra fee en el retiro principal
        isPartOfSeries: true
      }
    });

    // Crear retiros individuales programados
    for (let i = 0; i < withdrawAmounts.length; i++) {
      const scheduledFor = new Date(now.getTime() + (i * WITHDRAW_SCHEDULE_HOURS * 60 * 60 * 1000));
      const processingFee = Math.max(WITHDRAW_FEE_FIXED, withdrawAmounts[i] * WITHDRAW_FEE_PERCENTAGE);

      const withdraw = await tx.withdraw.create({
        data: {
          userId,
          amount: withdrawAmounts[i],
          currency: 'EUR',
          status: i === 0 ? 'PROCESSING' : 'REQUESTED', // Primer retiro se procesa inmediato, resto programado
          bankAccountIban: user.bankAccountIban,
          bankAccountName: user.bankAccountName,
          processingFee: Math.round(processingFee * 100),
          parentWithdrawId: parentWithdraw.id,
          isPartOfSeries: true,
          seriesIndex: i + 1,
          scheduledFor: i === 0 ? null : scheduledFor
        }
      });

      withdraws.push(withdraw);
    }
  });

  // Procesar automáticamente el primer retiro de la serie
  try {
    await processWithdrawRequest(withdraws[0].id);
  } catch (error) {
    // Si falla el primer retiro, marcar todos como fallidos
    await prisma.withdraw.updateMany({
      where: { parentWithdrawId: parentWithdraw.id },
      data: {
        status: 'REJECTED',
        failureReason: error.message
      }
    });

    // Devolver saldo retirable al usuario
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: {
          balance: { increment: totalAmount },
          withdrawableBalance: { increment: totalAmount },
        },
      });

      await tx.transaction.create({
        data: {
          userId,
          type: 'WITHDRAW',
          amount: totalAmount,
          currency: 'EUR'
        }
      });
    });

    throw error;
  }

  // Notificar al usuario sobre el plan de retiros fraccionados
  const io = getIO();
  io.to(`user:${userId}`).emit('withdraw:fractionated', {
    totalAmount,
    numWithdraws,
    withdrawAmounts,
    message: `Tu retiro de ${totalAmount} EUR se dividirá en ${numWithdraws} retiros de ${withdrawAmounts.join(', ')} EUR. El primer retiro se procesará ahora, el resto cada ${WITHDRAW_SCHEDULE_HOURS} horas.`
  });

  return {
    withdraws,
    totalAmount,
    numWithdraws,
    fractionated: true,
    estimatedTime: `${numWithdraws * WITHDRAW_SCHEDULE_HOURS} horas (retiros fraccionados)`
  };
}

/*
====================================
PROCESAR RETIRO CON STRIPE
====================================
*/
export async function processWithdrawRequest(withdrawId) {
  try {
    const withdraw = await prisma.withdraw.findUnique({
      where: { id: withdrawId },
      include: {
        user: {
          select: {
            email: true
          }
        }
      }
    });

    if (!withdraw) {
      throw new Error('Retiro no encontrado');
    }

    if (withdraw.status !== 'REQUESTED') {
      throw new Error('Retiro ya procesado');
    }

    // Actualizar estado a PROCESSING
    await prisma.withdraw.update({
      where: { id: withdrawId },
      data: { status: 'PROCESSING' }
    });

    // Crear cliente Stripe
    const customer = await stripe.customers.create({
      email: withdraw.user.email,
      metadata: {
        userId: withdraw.userId.toString()
      }
    });

    // Crear cuenta externa para el retiro
    const externalAccount = await stripe.customers.createSource(
      customer.id,
      {
        external_account: {
          object: 'bank_account',
          country: 'ES', // Asumir España por ahora
          currency: 'eur',
          account_number: withdraw.bankAccountIban.replace(/\s/g, ''),
          account_holder_name: withdraw.bankAccountName,
        }
      }
    );

    // Crear payout de Stripe
    const payout = await stripe.payouts.create({
      amount: Math.round(withdraw.amount * 100), // Convertir a centavos
      currency: 'eur',
      method: 'instant',
      destination: externalAccount.id,
      metadata: {
        withdrawId: withdrawId.toString(),
        userId: withdraw.userId.toString()
      }
    });

    // Actualizar retiro con ID de payout
    await prisma.withdraw.update({
      where: { id: withdrawId },
      data: {
        status: 'COMPLETED',
        stripePayoutId: payout.id,
        processedAt: new Date()
      }
    });

    // Notificar éxito
    const io = getIO();
    io.to(`user:${withdraw.userId}`).emit('withdraw:completed', {
      amount: withdraw.amount,
      payoutId: payout.id,
      message: `Retiro de ${withdraw.amount} EUR procesado exitosamente`
    });

    console.log(`✅ Withdraw completed: User ${withdraw.userId}, Amount ${withdraw.amount}, Payout ${payout.id}`);

    return { success: true, payout };

  } catch (error) {
    // Marcar como fallido
    await prisma.withdraw.update({
      where: { id: withdrawId },
      data: {
        status: 'REJECTED',
        failureReason: error.message
      }
    });

    // Devolver saldo retirable al usuario
    const failedWithdraw = await prisma.withdraw.findUnique({ where: { id: withdrawId } });
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: failedWithdraw.userId },
        data: {
          balance: { increment: failedWithdraw.amount },
          withdrawableBalance: { increment: failedWithdraw.amount },
        },
      });

      await tx.transaction.create({
        data: {
          userId: failedWithdraw.userId,
          type: 'WITHDRAW',
          amount: failedWithdraw.amount,
          currency: 'EUR'
        }
      });
    });

    // Notificar error
    const io = getIO();
    const withdraw = await prisma.withdraw.findUnique({ where: { id: withdrawId } });
    io.to(`user:${withdraw.userId}`).emit('withdraw:failed', {
      amount: withdraw.amount,
      error: error.message,
      message: 'El retiro ha fallado. El monto ha sido devuelto a tu cuenta.'
    });

    console.error(`❌ Withdraw failed: User ${withdraw.userId}, Error: ${error.message}`);
    throw error;
  }
}

/*
====================================
OBTENER HISTORIAL DE RETIROS
====================================
*/
export async function getUserWithdrawHistory(userId, page = 1, limit = 20) {
  const skip = (page - 1) * limit;

  const [withdraws, total] = await Promise.all([
    prisma.withdraw.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
      select: {
        id: true,
        amount: true,
        currency: true,
        status: true,
        processingFee: true,
        failureReason: true,
        createdAt: true,
        processedAt: true
      }
    }),
    prisma.withdraw.count({ where: { userId } })
  ]);

  return {
    withdraws,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit)
    }
  };
}

/*
====================================
OBTENER RETIROS PENDIENTES (ADMIN)
====================================
*/
export async function getPendingWithdraws(page = 1, limit = 50) {
  const skip = (page - 1) * limit;

  const [withdraws, total] = await Promise.all([
    prisma.withdraw.findMany({
      where: { status: 'REQUESTED' },
      orderBy: { createdAt: 'asc' },
      skip,
      take: limit,
      include: {
        user: {
          select: {
            id: true,
            email: true,
            isBankVerified: true
          }
        }
      }
    }),
    prisma.withdraw.count({ where: { status: 'REQUESTED' } })
  ]);

  return {
    withdraws,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit)
    }
  };
}

/*
====================================
RETIRO MANUAL (transferencia SEPA por ops)
====================================
*/
export async function createManualWithdrawRequest(
  userId,
  amount,
  { iban, accountName, ipAddress = null } = {},
) {
  const amountNum = Math.floor(Number(amount));
  if (!Number.isFinite(amountNum) || amountNum < MIN_WITHDRAW_AMOUNT) {
    throw new Error(`El monto mínimo de retiro es ${MIN_WITHDRAW_AMOUNT} EUR`);
  }

  const user = await prisma.user.findUnique({
    where: { id: Number(userId) },
    select: {
      balance: true,
      withdrawableBalance: true,
      bankAccountIban: true,
      bankAccountName: true,
      isOver18: true,
      idVerified: true,
      isBanned: true,
      email: true,
      fullName: true,
    },
  });
  if (!user) throw new Error("Usuario no encontrado");
  if (user.isBanned) throw new Error("Tu cuenta está suspendida");
  if (!user.isOver18) throw new Error("Debes ser mayor de 18 años para retirar fondos");

  const kycRequired =
    process.env.MONEY_REQUIRE_KYC !== "false" &&
    process.env.MONEY_REQUIRE_KYC !== "0" &&
    !(
      process.env.NODE_ENV !== "production" &&
      (process.env.DEV_SKIP_KYC === "true" || process.env.DEV_SKIP_KYC === "1")
    );
  if (kycRequired && !user.idVerified) {
    throw new Error("Debes verificar tu identidad (KYC) antes de retirar");
  }

  const rawIban = String(iban || user.bankAccountIban || "")
    .replace(/\s+/g, "")
    .toUpperCase();
  if (rawIban.length < 15) {
    throw new Error("Indica un IBAN válido para recibir la transferencia");
  }
  const name =
    String(accountName || user.bankAccountName || user.fullName || user.email || "")
      .trim()
      .slice(0, 120) || "Titular";

  if (user.balance < amountNum) throw new Error("Saldo insuficiente");
  if ((user.withdrawableBalance ?? 0) < amountNum) {
    throw new Error(
      "Saldo retirable insuficiente. Los créditos comprados in-app no se pueden retirar.",
    );
  }

  const existingWithdraw = await prisma.withdraw.findFirst({
    where: {
      userId: Number(userId),
      status: { in: ["REQUESTED", "PROCESSING"] },
    },
  });
  if (existingWithdraw) throw new Error("Ya tienes un retiro en proceso");

  const processingFee = Math.max(
    WITHDRAW_FEE_FIXED,
    amountNum * WITHDRAW_FEE_PERCENTAGE,
  );

  const withdraw = await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: Number(userId) },
      data: {
        balance: { decrement: amountNum },
        withdrawableBalance: { decrement: amountNum },
        bankAccountIban: rawIban,
        bankAccountName: name,
      },
    });

    await tx.transaction.create({
      data: {
        userId: Number(userId),
        type: "WITHDRAW",
        amount: -amountNum,
        currency: "EUR",
        ipAddress: ipAddress || null,
      },
    });

    return tx.withdraw.create({
      data: {
        userId: Number(userId),
        amount: amountNum,
        currency: "EUR",
        status: "REQUESTED",
        payoutMethod: "MANUAL",
        bankAccountIban: rawIban,
        bankAccountName: name,
        processingFee: Math.round(processingFee * 100),
      },
    });
  });

  try {
    const io = getIO();
    io.to(`user:${userId}`).emit("withdraw:requested", {
      amount: amountNum,
      payoutMethod: "MANUAL",
      message: `Solicitud de retiro manual de ${amountNum} EUR recibida. La procesaremos por transferencia.`,
    });
  } catch {
    /* socket optional */
  }

  return {
    withdraw,
    message:
      "Retiro solicitado. Te transferiremos a tu IBAN cuando un admin lo confirme (1–3 días laborables).",
  };
}

/**
 * Admin marks a MANUAL withdraw as paid (bank transfer already sent).
 * Does NOT call Stripe.
 */
export async function completeManualWithdraw(withdrawId, adminNotes) {
  const withdraw = await prisma.withdraw.findUnique({
    where: { id: Number(withdrawId) },
  });
  if (!withdraw) throw new Error("Retiro no encontrado");
  if (withdraw.payoutMethod !== "MANUAL") {
    throw new Error("Este retiro no es manual");
  }
  if (withdraw.status !== "REQUESTED" && withdraw.status !== "PROCESSING") {
    throw new Error("Retiro ya procesado");
  }

  const updated = await prisma.withdraw.update({
    where: { id: withdraw.id },
    data: {
      status: "COMPLETED",
      processedAt: new Date(),
      adminNotes: adminNotes ? String(adminNotes).slice(0, 1000) : withdraw.adminNotes,
      failureReason: null,
    },
  });

  try {
    const io = getIO();
    io.to(`user:${withdraw.userId}`).emit("withdraw:completed", {
      amount: withdraw.amount,
      message: "Tu retiro se ha enviado por transferencia bancaria.",
    });
  } catch {
    /* ignore */
  }

  return updated;
}

/*
====================================
APROBAR/RECHAZAR RETIRO (ADMIN)
====================================
*/
export async function updateWithdrawStatus(withdrawId, status, reason = null) {
  try {
    const withdraw = await prisma.withdraw.findUnique({
      where: { id: withdrawId },
      select: { userId: true, amount: true, status: true }
    });

    if (!withdraw) {
      throw new Error('Retiro no encontrado');
    }

    if (withdraw.status !== 'REQUESTED') {
      throw new Error('Retiro ya procesado');
    }

    if (status === 'COMPLETED') {
      return await processWithdrawRequest(withdrawId);
    }

    if (status === 'REJECTED') {
      await prisma.withdraw.update({
        where: { id: withdrawId },
        data: {
          status: 'REJECTED',
          failureReason: reason || 'Rechazado por administrador'
        }
      });

      // Devolver saldo retirable al usuario
      await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: withdraw.userId },
          data: {
            balance: { increment: withdraw.amount },
            withdrawableBalance: { increment: withdraw.amount },
          },
        });

        await tx.transaction.create({
          data: {
            userId: withdraw.userId,
            type: 'WITHDRAW',
            amount: withdraw.amount,
            currency: 'EUR'
          }
        });
      });

      // Notificar rechazo
      const io = getIO();
      io.to(`user:${withdraw.userId}`).emit('withdraw:rejected', {
        amount: withdraw.amount,
        reason: reason || 'Rechazado por administrador',
        message: 'Tu solicitud de retiro ha sido rechazada. El monto ha sido devuelto a tu cuenta.'
      });

      return { success: true, message: 'Retiro rechazado' };
    }

    throw new Error('Estado no válido');

  } catch (error) {
    console.error('Error updating withdraw status:', error);
    throw error;
  }
}

export default {
  createWithdrawRequest,
  processWithdrawRequest,
  getUserWithdrawHistory,
  getPendingWithdraws,
  updateWithdrawStatus
};
