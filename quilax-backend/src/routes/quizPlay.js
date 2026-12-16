import express from "express";
import prisma from "../lib/prisma.js";
import redis from "../lib/redis.js";
import { auth } from "../middleware/auth.js";
import { requireMoneyEligibility } from "../middleware/moneyEligibility.js";
import { getIO } from "../socket.js";
import { aggregateMaxCredits, calculateMaxCredits } from "../utils/quizCredits.js";
import { ensureActiveQuizRun, submitAnswer } from "../services/quizEngine.js";
import {
  getEarlyJoinBonus,
  buildEarlyJoinPreview,
} from "../constants/earlyJoinBonus.js";
import { isJoinStartQuiz } from "../services/softlaunchSeedService.js";

const router = express.Router();
const ENTRY_COST = 1;
/** Soft-launch TF: seconds from first join until questions start. */
const JOIN_START_LOBBY_SECONDS = 90;

// --------------------
// 📝 Inscribirse en un quiz (antes del run)
// --------------------
router.post("/enroll/:quizId", auth, requireMoneyEligibility("QUIZ_ENTRY"), async (req, res) => {
  try {
    const quizId = Number(req.params.quizId);
    const userId = req.user.id;

    if (!quizId) {
      return res.status(400).json({ error: "quizId inválido" });
    }

    const quiz = await prisma.quiz.findUnique({ where: { id: quizId } });
    if (!quiz) {
      return res.status(404).json({ error: "Quiz no encontrado" });
    }

    const existing = await prisma.quizEnrollment.findUnique({
      where: { quizId_userId: { quizId, userId } },
    });

    let enrollment = existing;
    let balance;
    let alreadyEnrolled = false;

    if (existing) {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { balance: true },
      });
      balance = user?.balance ?? 0;
      alreadyEnrolled = true;
    } else {
      const result = await prisma.$transaction(
        async (tx) => {
          const user = await tx.user.findUnique({ where: { id: userId } });
          if (!user) throw new Error("USER_NOT_FOUND");
          if (user.balance < ENTRY_COST) throw new Error("INSUFFICIENT_BALANCE");

          const created = await tx.quizEnrollment.create({
            data: { quizId, userId },
          });

          const updatedUser = await tx.user.update({
            where: { id: userId },
            data: { balance: { decrement: ENTRY_COST } },
            select: { balance: true },
          });

          await tx.transaction.create({
            data: {
              userId,
              quizId,
              type: "QUIZ_ENTRY",
              amount: ENTRY_COST,
              currency: "CREDIT",
            },
          });

          return { enrollment: created, balance: updatedUser.balance };
        },
        { maxWait: 15_000, timeout: 20_000 }
      );
      enrollment = result.enrollment;
      balance = result.balance;
    }

    // Soft-launch TF: join-start quizzes open lobby on first *human* enroll (~90s).
    // Demo softbots may pre-create a PRE_START run with a far phaseEndsAt — that must
    // NOT skip the countdown when a real player enrolls.
    if (isJoinStartQuiz(quiz)) {
      let run = await prisma.quizRun.findFirst({
        where: { quizId, phase: { not: "FINISHED" } },
        orderBy: { createdAt: "desc" },
      });

      const endsAtMs = run?.phaseEndsAt
        ? new Date(run.phaseEndsAt).getTime()
        : 0;
      const lobbyIdleOrMissing =
        !run ||
        run.phase !== "PRE_START" ||
        !endsAtMs ||
        endsAtMs > Date.now() + JOIN_START_LOBBY_SECONDS * 1000 + 60_000;

      if (lobbyIdleOrMissing) {
        const startsAt = new Date(Date.now() + JOIN_START_LOBBY_SECONDS * 1000);
        const existingSched = await prisma.quizSchedule.findFirst({
          where: { quizId },
          orderBy: { scheduledAt: "desc" },
        });
        if (existingSched) {
          await prisma.quizSchedule.update({
            where: { id: existingSched.id },
            data: { scheduledAt: startsAt, status: "RESERVED" },
          });
        } else {
          await prisma.quizSchedule.create({
            data: { quizId, scheduledAt: startsAt, status: "RESERVED" },
          });
        }
        if (run?.id && run.phase === "PRE_START") {
          run = await prisma.quizRun.update({
            where: { id: run.id },
            data: {
              phase: "PRE_START",
              phaseStartedAt: new Date(),
              phaseEndsAt: startsAt,
            },
          });
          try {
            await redis.set(`quizRun:${run.id}:phase`, "PRE_START");
          } catch {
            /* optional */
          }
        } else {
          run = await ensureActiveQuizRun(quizId, userId, { force: true });
        }
      }

      // Ensure the enrollee is also a participant so re-entry / play work.
      if (run?.id) {
        try {
          const existingParticipant = await prisma.quizParticipant.findFirst({
            where: { quizRunId: run.id, userId },
            select: { id: true },
          });
          let earlyJoinBonus = 0;
          if (!existingParticipant) {
            const { getEarlyJoinBonus } = await import(
              "../constants/earlyJoinBonus.js"
            );
            const count = await prisma.quizParticipant.count({
              where: { quizRunId: run.id },
            });
            const pos = count + 1;
            earlyJoinBonus = getEarlyJoinBonus(pos);
            await prisma.quizParticipant.create({
              data: {
                quizRunId: run.id,
                userId,
                status: "ACTIVE",
                score: earlyJoinBonus,
              },
            });
            await prisma.quizScore.upsert({
              where: {
                quizRunId_userId: { quizRunId: run.id, userId },
              },
              create: { quizRunId: run.id, userId, score: earlyJoinBonus },
              update: {},
            });
            // Enroll already charged ENTRY_COST; credit the pool here because
            // a later /join will see alreadyJoined and skip the increment.
            await prisma.quizRun.update({
              where: { id: run.id },
              data: { totalPrizeCredits: { increment: ENTRY_COST } },
            });
          } else {
            const scoreRow = await prisma.quizScore.findUnique({
              where: {
                quizRunId_userId: { quizRunId: run.id, userId },
              },
              select: { score: true },
            });
            earlyJoinBonus = Number(scoreRow?.score || 0);
          }

          // Heal Redis membership even when DB participant already exists —
          // join-start enroll previously skipped /join sadd and answers failed
          // with NOT_PARTICIPANT.
          try {
            await redis.sadd(
              `quizRun:${run.id}:participants`,
              String(userId)
            );
            await redis.zadd(
              `quizRun:${run.id}:scores`,
              "NX",
              earlyJoinBonus,
              String(userId)
            );
          } catch (redisErr) {
            try {
              const existing = await redis.zscore(
                `quizRun:${run.id}:scores`,
                String(userId)
              );
              if (existing == null) {
                await redis.zadd(
                  `quizRun:${run.id}:scores`,
                  earlyJoinBonus,
                  String(userId)
                );
              }
            } catch {
              console.warn(
                "join-start redis heal:",
                redisErr?.message || redisErr
              );
            }
          }
        } catch (partErr) {
          console.warn("join-start participant:", partErr?.message || partErr);
        }
      }

      console.info("quiz.enroll.join-start", {
        quizId,
        userId,
        runId: run?.id || null,
        alreadyEnrolled,
        balance,
      });
      return res.json({
        success: true,
        enrollment,
        balance,
        alreadyEnrolled,
        lobbyOpen: true,
        joinStart: true,
        runId: run?.id || null,
        phase: run?.phase || "PRE_START",
        startsAt: run?.phaseEndsAt || null,
      });
    }

    // Normal quizzes: enroll only — lobby opens T−1min via scheduler.
    const run = await prisma.quizRun.findFirst({
      where: { quizId, phase: { not: "FINISHED" } },
      orderBy: { createdAt: "desc" },
    });
    const lobbyOpen = run?.phase === "PRE_START";

    const nextSchedule = await prisma.quizSchedule.findFirst({
      where: {
        quizId,
        scheduledAt: { gte: new Date(Date.now() - 30_000) },
      },
      orderBy: { scheduledAt: "asc" },
    });

    console.info("quiz.enroll.ok", {
      quizId,
      userId,
      alreadyEnrolled,
      lobbyOpen,
      runId: lobbyOpen ? run?.id : null,
      balance,
    });
    return res.json({
      success: true,
      enrollment,
      balance,
      alreadyEnrolled,
      lobbyOpen,
      runId: lobbyOpen ? run.id : null,
      phase: run?.phase || null,
      startsAt: nextSchedule?.scheduledAt || null,
    });
  } catch (err) {
    if (err.message === "INSUFFICIENT_BALANCE") {
      return res.status(400).json({ error: "Saldo insuficiente" });
    }
    if (err.message === "USER_NOT_FOUND") {
      return res.status(404).json({ error: "Usuario no encontrado" });
    }
    console.error("Error enrolling:", err);
    return res.status(500).json({ error: "Error al inscribirse" });
  }
});

// --------------------
// 🎬 Asegurar QuizRun en PRE_START
// --------------------
router.post("/ensure-run/:quizId", auth, async (req, res) => {
  try {
    const quizId = Number(req.params.quizId);
    if (!quizId) {
      return res.status(400).json({ error: "quizId inválido" });
    }

    const quiz = await prisma.quiz.findUnique({ where: { id: quizId } });
    if (!quiz) {
      return res.status(404).json({ error: "Quiz no encontrado" });
    }

    const run = await ensureActiveQuizRun(quizId, req.user.id);

    return res.json({
      run: {
        id: run.id,
        quizId: run.quizId,
        phase: run.phase,
        currentIndex: run.currentIndex,
        totalPrizeCredits: run.totalPrizeCredits,
        startedAt: run.startedAt,
        phaseStartedAt: run.phaseStartedAt,
        phaseEndsAt: run.phaseEndsAt,
        finishedAt: run.finishedAt,
        createdAt: run.createdAt,
      },
    });
  } catch (err) {
    if (err?.code === "LOBBY_NOT_OPEN" || err?.message === "LOBBY_NOT_OPEN") {
      return res.status(409).json({
        error: "El countdown aún no está abierto",
        code: "LOBBY_NOT_OPEN",
      });
    }
    console.error("Error ensure-run:", err);
    return res.status(500).json({ error: "Error al asegurar run" });
  }
});

// --------------------
// 🔌 Desconectar participante
// --------------------
router.post("/:quizRunId/disconnect", auth, async (req, res) => {
  try {
    const quizRunId = Number(req.params.quizRunId);
    const userId = req.user.id;

    if (!quizRunId) {
      return res.status(400).json({ error: "quizRunId inválido" });
    }

    const participant = await prisma.quizParticipant.findUnique({
      where: {
        quizRunId_userId: { quizRunId, userId },
      },
    });

    if (participant) {
      await prisma.quizParticipant.update({
        where: { id: participant.id },
        data: { status: "DISCONNECTED" },
      });
    }

    return res.json({ success: true });
  } catch (err) {
    console.error("Error disconnect:", err);
    return res.status(500).json({ error: "Error al desconectar" });
  }
});

// --------------------
// ⬆️ Unirse a un quiz en curso
// --------------------
// No requireMoneyEligibility(QUIZ_ENTRY) here: that middleware always requires
// balance ≥ 1, but enroll already debited — re-entry / join-start must work at 0.
router.post("/:quizRunId/join", auth, async (req, res) => {
  try {
    const quizRunId = Number(req.params.quizRunId);

    const run = await prisma.quizRun.findUnique({
      where: { id: quizRunId },
      include: { quiz: true },
    });

    if (!run) return res.status(404).json({ error: "Quiz no encontrado" });

    if (run.phase !== "PRE_START")
      return res.status(400).json({ error: "El quiz ya ha comenzado" });

    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
    });

    if (!user) return res.status(404).json({ error: "Usuario no encontrado" });
    if (user.isBanned) {
      return res.status(403).json({ error: "Cuenta suspendida", code: "ACCOUNT_BANNED" });
    }

    const enrollment = await prisma.quizEnrollment.findUnique({
      where: {
        quizId_userId: { quizId: run.quizId, userId: user.id },
      },
    });
    const alreadyPaid = !!enrollment;

    if (!alreadyPaid && user.balance < ENTRY_COST) {
      return res.status(400).json({
        error: "Saldo insuficiente",
        code: "INSUFFICIENT_BALANCE",
      });
    }

    // Soft-launch: allocate position via Redis INCR outside the hot txn.
    // Retry on pool starvation (P2024) / interactive timeout under join storms.
    let reservedPosition = null;
    try {
      reservedPosition = await redis.incr(`quizRun:${quizRunId}:joinSeq`);
    } catch {
      reservedPosition = null;
    }

    const runJoinTxn = () =>
      prisma.$transaction(
        async (tx) => {
          const existingParticipant = await tx.quizParticipant.findUnique({
            where: {
              quizRunId_userId: {
                quizRunId,
                userId: user.id,
              },
            },
          });

          if (existingParticipant) {
            return {
              alreadyJoined: true,
              joinPosition: null,
              earlyJoinBonus: existingParticipant.score || 0,
              totalPrizeCredits: run.totalPrizeCredits,
            };
          }

          let joinPosition = reservedPosition;
          if (!joinPosition || joinPosition < 1) {
            const participantsCount = await tx.quizParticipant.count({
              where: { quizRunId },
            });
            joinPosition = participantsCount + 1;
          }
          const earlyJoinBonus = getEarlyJoinBonus(joinPosition);

          await tx.quizParticipant.create({
            data: {
              quizRunId,
              userId: user.id,
              status: "ACTIVE",
              score: earlyJoinBonus,
            },
          });

          await tx.quizScore.upsert({
            where: {
              quizRunId_userId: {
                quizRunId,
                userId: user.id,
              },
            },
            // Never overwrite accrued question points — only seed on create
            update: {},
            create: {
              quizRunId,
              userId: user.id,
              score: earlyJoinBonus,
            },
          });

          // Enroll already charged ENTRY_COST — do not debit again.
          // Still credit the prize pool once when the participant joins.
          if (!alreadyPaid) {
            await tx.user.update({
              where: { id: user.id },
              data: {
                balance: { decrement: ENTRY_COST },
              },
            });

            await tx.transaction.create({
              data: {
                userId: user.id,
                quizId: run.quizId,
                amount: ENTRY_COST,
                currency: "CREDIT",
                type: "QUIZ_ENTRY",
              },
            });

            await tx.quizEnrollment.create({
              data: { quizId: run.quizId, userId: user.id },
            });
          }

          const updatedRun = await tx.quizRun.update({
            where: { id: quizRunId },
            data: {
              totalPrizeCredits: { increment: ENTRY_COST },
            },
          });

          return {
            alreadyJoined: false,
            joinPosition,
            earlyJoinBonus,
            totalPrizeCredits: updatedRun.totalPrizeCredits,
          };
        },
        { maxWait: 10_000, timeout: 12_000 }
      );

    const isRetryableJoinError = (err) => {
      const code = err?.code;
      if (code === "P2024" || code === "P2034") return true;
      const msg = String(err?.message || "");
      return (
        msg.includes("Timed out fetching a new connection") ||
        msg.includes("Transaction already closed") ||
        msg.includes("Unable to start a transaction") ||
        msg.includes("connection pool")
      );
    };

    let joinResult;
    let lastJoinErr;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        joinResult = await runJoinTxn();
        lastJoinErr = null;
        break;
      } catch (err) {
        lastJoinErr = err;
        if (!isRetryableJoinError(err) || attempt === 3) throw err;
        await new Promise((r) => setTimeout(r, 40 * (attempt + 1) + Math.floor(Math.random() * 80)));
      }
    }
    if (lastJoinErr) throw lastJoinErr;

    // Always heal Redis membership (also on alreadyJoined — join-start enroll
    // creates the DB row first and used to skip this sadd).
    await redis.sadd(`quizRun:${quizRunId}:participants`, String(user.id));
    // Seed Redis ranking with early-join bonus (NX: do not clobber if already answering)
    try {
      await redis.zadd(
        `quizRun:${quizRunId}:scores`,
        "NX",
        joinResult.earlyJoinBonus || 0,
        String(user.id)
      );
    } catch {
      // ioredis NX signature variants — fallback absolute set only if missing
      const existing = await redis.zscore(`quizRun:${quizRunId}:scores`, String(user.id));
      if (existing == null) {
        await redis.zadd(
          `quizRun:${quizRunId}:scores`,
          joinResult.earlyJoinBonus || 0,
          String(user.id)
        );
      }
    }

    if (joinResult.alreadyJoined) {
      console.info("quiz.join.already", {
        quizRunId,
        userId: user.id,
        totalPrizeCredits: joinResult.totalPrizeCredits,
      });
      return res.json({
        joined: true,
        alreadyJoined: true,
        totalPrizeCredits: joinResult.totalPrizeCredits,
        earlyJoinBonus: joinResult.earlyJoinBonus,
        message: "Ya estabas inscrito",
      });
    }

    const rulesWithCredits = await calculateMaxCredits(
      run.quiz.id,
      joinResult.totalPrizeCredits
    );

    const totalDistributedPreview = aggregateMaxCredits(rulesWithCredits);

    // Throttle room-wide prize fan-out during join storms (max ~2/s per run).
    try {
      const emitKey = `quizRun:${quizRunId}:prizeEmit`;
      const canEmit = await redis.set(emitKey, "1", "EX", 1, "NX");
      if (canEmit) {
        const io = getIO();
        io.to(`quiz-${quizRunId}`).emit("quiz:prize-update", {
          totalPrizeCredits: joinResult.totalPrizeCredits,
          totalDistributedPreview,
        });
      }
    } catch {
      try {
        const io = getIO();
        io.to(`quiz-${quizRunId}`).emit("quiz:prize-update", {
          totalPrizeCredits: joinResult.totalPrizeCredits,
          totalDistributedPreview,
        });
      } catch {
        /* ignore */
      }
    }

    console.info("quiz.join.ok", {
      quizRunId,
      userId: user.id,
      joinPosition: joinResult.joinPosition,
      totalPrizeCredits: joinResult.totalPrizeCredits,
      alreadyPaid,
    });
    return res.json({
      joined: true,
      joinPosition: joinResult.joinPosition,
      earlyJoinBonus: joinResult.earlyJoinBonus,
      earlyJoinPreview: buildEarlyJoinPreview(joinResult.joinPosition + 1),
      totalPrizeCredits: joinResult.totalPrizeCredits,
      totalDistributedPreview,
    });
  } catch (err) {
    console.error("Error joining quiz:", err);
    return res.status(500).json({ error: "Error interno" });
  }
});

// --------------------
// 🔹 Estado actual
// --------------------
router.get("/:quizRunId/state", auth, async (req, res) => {
  try {
    const quizRunId = Number(req.params.quizRunId);
    if (!Number.isFinite(quizRunId) || quizRunId <= 0) {
      return res.status(400).json({ error: "quizRunId inválido" });
    }

    const run = await prisma.quizRun.findUnique({
      where: { id: quizRunId },
      include: {
        quiz: {
          include: {
            questions: {
              include: {
                answers: true,
              },
            },
          },
        },
      },
    });

    if (!run) return res.status(404).json({ error: "Quiz no encontrado" });

    let question = null;
    const idx = Number(run.currentIndex);
    const questions = run.quiz?.questions || [];
    if (
      run.phase &&
      String(run.phase).includes("QUESTION") &&
      Number.isFinite(idx) &&
      idx >= 0 &&
      questions[idx]
    ) {
      question = questions[idx];
      try {
        const rows = await prisma.$queryRawUnsafe(
          `SELECT "imageUrl" FROM "QuizQuestion" WHERE id = $1`,
          question.id
        );
        if (rows?.[0]) question = { ...question, imageUrl: rows[0].imageUrl || null };
      } catch {
        /* ignore stale client */
      }

      // Never leak the correct answer while players are still answering / reading.
      const revealCorrect =
        run.phase === "QUESTION_CORRECTION" ||
        run.phase === "QUESTION_RANKING" ||
        run.phase === "FINISHED";
      if (!revealCorrect && Array.isArray(question.answers)) {
        question = {
          ...question,
          answers: question.answers.map(({ isCorrect, ...rest }) => rest),
        };
      }
    }

    res.json({
      phase: run.phase,
      phaseEndsAt: run.phaseEndsAt,
      currentQuestionIndex: run.currentIndex,
      question,
    });
  } catch (err) {
    console.error("[quiz-play/state]", err);
    res.status(500).json({ error: "Error interno" });
  }
});

// --------------------
// 💰 Bote actual
// --------------------
router.get("/:quizRunId/prize", async (req, res) => {
  try {
    const quizRunId = Number(req.params.quizRunId);

    const run = await prisma.quizRun.findUnique({
      where: { id: quizRunId },
      include: { quiz: true },
    });

    if (!run) return res.status(404).json({ error: "Quiz no encontrado" });

    const totalPrizeCredits = run.totalPrizeCredits;

    const rulesWithCredits = await calculateMaxCredits(
      run.quiz.id,
      totalPrizeCredits
    );

    const prizeData = aggregateMaxCredits(rulesWithCredits);

    res.json({
      totalPrizeCredits,
      prizes: prizeData,
    });
  } catch (err) {
    console.error("Error fetching prize:", err);
    res.status(500).json({ error: "Error interno" });
  }
});

// --------------------
// ✍️ Responder
// --------------------
router.post("/:quizRunId/answer", auth, async (req, res) => {
  try {
    const quizRunId = Number(req.params.quizRunId);
    const { answer, questionId, responseTimeMs } = req.body || {};
    const userId = req.user.id;

    if (!quizRunId || !questionId || answer == null) {
      return res.status(400).json({ error: "Datos de respuesta incompletos" });
    }

    const ip =
      req.headers["x-forwarded-for"] ||
      req.socket?.remoteAddress ||
      null;

    const result = await submitAnswer({
      quizRunId,
      questionId: Number(questionId),
      userId,
      answer: String(answer),
      responseTimeMs: Number(responseTimeMs) || 0,
      ipAddress: typeof ip === "string" ? ip.split(",")[0].trim() : ip,
    });

    if (!result?.allowed) {
      return res.status(400).json({
        error: result?.reason || "No se puede responder ahora",
        code: result?.reason,
      });
    }

    return res.json({
      allowed: true,
      isCorrect: result.isCorrect,
      score: result.score,
    });
  } catch (err) {
    console.error("Error answer:", err);
    res.status(500).json({ error: "Error interno" });
  }
});

// --------------------
// 🏆 Ranking
// --------------------
router.get("/:quizRunId/ranking", auth, async (req, res) => {
  try {
    const quizRunId = Number(req.params.quizRunId);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 5));
    const userId = req.user.id;

    const top = await prisma.quizScore.findMany({
      where: { quizRunId },
      orderBy: [{ score: "desc" }, { userId: "asc" }],
      take: limit,
      include: {
        user: { select: { id: true, username: true } },
      },
    });

    // lastGain = score of each player's most recent answer in this run
    const userIds = [...new Set(top.map((r) => r.userId).concat(userId))];
    const recentAnswers = await prisma.quizRunAnswer.findMany({
      where: { quizRunId, userId: { in: userIds } },
      orderBy: { createdAt: "desc" },
      take: Math.max(50, userIds.length * 3),
      select: { userId: true, score: true },
    });
    const lastGainByUser = new Map();
    for (const a of recentAnswers) {
      if (!lastGainByUser.has(a.userId)) {
        lastGainByUser.set(a.userId, Number(a.score) || 0);
      }
    }

    const mapRow = (row, position) => ({
      userId: row.userId,
      score: row.score,
      lastGain: lastGainByUser.get(row.userId) ?? 0,
      position,
      user: row.user,
    });

    const rankedTop = top.map((row, i) => mapRow(row, i + 1));

    let me = null;
    const myScore = await prisma.quizScore.findUnique({
      where: {
        quizRunId_userId: { quizRunId, userId },
      },
      include: {
        user: { select: { id: true, username: true } },
      },
    });

    if (myScore) {
      const better = await prisma.quizScore.count({
        where: {
          quizRunId,
          OR: [
            { score: { gt: myScore.score } },
            { score: myScore.score, userId: { lt: userId } },
          ],
        },
      });
      me = mapRow(myScore, better + 1);
    }

    res.json({ top: rankedTop, me, ranking: rankedTop });
  } catch (err) {
    console.error("Error ranking:", err);
    res.status(500).json({ error: "Error interno" });
  }
});

// --------------------
// 🏁 Resultados
// --------------------
router.get("/:quizRunId/results", auth, async (req, res) => {
  try {
    const quizRunId = Number(req.params.quizRunId);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 10));
    const userId = req.user.id;

    const run = await prisma.quizRun.findUnique({
      where: { id: quizRunId },
      select: { phase: true, finishedAt: true },
    });

    if (!run) {
      return res.status(404).json({ error: "Quiz no encontrado" });
    }

    const winners = await prisma.quizWinner.findMany({
      where: { quizRunId },
      include: {
        user: { select: { id: true, username: true } },
      },
    });

    const ranking = await prisma.quizScore.findMany({
      where: { quizRunId },
      orderBy: [{ score: "desc" }, { userId: "asc" }],
      take: limit,
      include: {
        user: { select: { id: true, username: true } },
      },
    });

    const creditsByUser = new Map(
      winners.map((w) => [w.userId, Number(w.creditsWon) || 0])
    );

    const rankingWithPrizes = ranking.map((row, i) => ({
      userId: row.userId,
      score: row.score,
      position: i + 1,
      user: row.user,
      creditsWon: creditsByUser.get(row.userId) ?? 0,
    }));

    const myWinner = winners.find((w) => w.userId === userId);
    const myScore = await prisma.quizScore.findUnique({
      where: {
        quizRunId_userId: { quizRunId, userId },
      },
      include: {
        user: { select: { id: true, username: true } },
      },
    });

    let me = null;
    if (myScore) {
      const better = await prisma.quizScore.count({
        where: {
          quizRunId,
          OR: [
            { score: { gt: myScore.score } },
            { score: myScore.score, userId: { lt: userId } },
          ],
        },
      });
      me = {
        userId,
        score: myScore.score,
        position: better + 1,
        user: myScore.user,
        creditsWon: creditsByUser.get(userId) ?? myWinner?.creditsWon ?? 0,
      };
    }

    const prizesReady =
      run.phase === "FINISHED" &&
      (winners.length > 0 || Boolean(run.finishedAt));

    res.json({
      winners,
      isWinner: Boolean(myWinner),
      ranking: rankingWithPrizes,
      me,
      myPrize: myWinner?.creditsWon ?? 0,
      prizesReady,
    });
  } catch (err) {
    console.error("Error results:", err);
    res.status(500).json({ error: "Error interno" });
  }
});

// --------------------
// 👥 Participantes actuales
// --------------------
router.get("/:quizRunId/participants", async (req, res) => {
  try {
    const quizRunId = Number(req.params.quizRunId);

    const run = await prisma.quizRun.findUnique({
      where: { id: quizRunId },
    });

    if (!run) return res.status(404).json({ error: "Quiz no encontrado" });

    const participantsCount = await prisma.quizParticipant.count({
      where: { quizRunId },
    });

    const nextPosition = participantsCount + 1;
    const earlyJoinBonus = getEarlyJoinBonus(nextPosition);

    res.json({
      participantsCount,
      nextPosition,
      earlyJoinBonus,
      maxParticipants: null, // sin límite de producto; escala por infra
    });
  } catch (err) {
    console.error("Error fetching participants:", err);
    res.status(500).json({ error: "Error interno" });
  }
});

export default router;

