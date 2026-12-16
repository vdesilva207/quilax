/**
 * Soft-launch demo bots for App Review (~150).
 * - Rich profiles + season points + FINISHED history
 * - Safe lobby presence on live join-start quizzes (no debit, no prize pool bump)
 */
import bcrypt from 'bcryptjs';
import prisma from '../lib/prisma.js';
import { getEarlyJoinBonus } from '../constants/earlyJoinBonus.js';
import { isJoinStartQuiz } from './softlaunchSeedService.js';
import {
  DEFAULT_DEMO_SOFTBOT_COUNT,
  DEMO_SOFTBOT_PASSWORD,
  isDemoSoftbotEmail,
  isLegacySoftbotUsername,
  softbotEmail,
  softbotUsername,
} from '../utils/demoSoftbots.js';

const FIRST = [
  'Ana', 'Luis', 'María', 'Carlos', 'Laura', 'Pedro', 'Sofía', 'Diego', 'Elena', 'Javier',
  'Paula', 'Miguel', 'Lucía', 'Andrés', 'Carmen', 'Hugo', 'Irene', 'Pablo', 'Clara', 'Raúl',
  'Nora', 'Óscar', 'Inés', 'Tomás', 'Vera', 'Álvaro', 'Nuria', 'Iván', 'Celia', 'Bruno',
];
const LAST = [
  'García', 'López', 'Martínez', 'Sánchez', 'Pérez', 'Gómez', 'Ruiz', 'Díaz', 'Hernández', 'Moreno',
  'Muñoz', 'Álvarez', 'Romero', 'Navarro', 'Torres', 'Domínguez', 'Vázquez', 'Ramos', 'Gil', 'Serrano',
];
const BIOS = [
  'Quiz addict. Velocidad > suerte.',
  'Aquí a por el top de temporada.',
  'Cultura general y cafés.',
  'Solo partidas serias… y memes.',
  'Geografía + mates = mi combo.',
];

const HISTORY_TIP = 'softbot-history';
const HISTORY_TITLES = [
  'Archivo · Capitales Express',
  'Archivo · Mente Rápida',
  'Archivo · Cultura Pop',
];

function seasonLabel(now = new Date()) {
  const months = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
  ];
  return `Temporada ${months[now.getMonth()]} ${now.getFullYear()}`;
}

async function ensureSoftbots(count) {
  const hash = await bcrypt.hash(DEMO_SOFTBOT_PASSWORD, 8);
  const users = [];
  for (let i = 1; i <= count; i++) {
    const email = softbotEmail(i);
    const username = softbotUsername(i);
    const first = FIRST[(i - 1) % FIRST.length];
    const last = LAST[(i * 5) % LAST.length];
    const fullName = `${first} ${last}`;
    const points = 80 + ((i * 17) % 420);
    const balance = 15 + (i % 35);
    const data = {
      fullName,
      username,
      bio: BIOS[i % BIOS.length],
      country: 'ES',
      language: 'es',
      role: 'USER',
      balance,
      points,
      currency: 'EUR',
      isOver18: true,
      emailVerified: true,
      profilePublic: true,
      showQuizHistory: true,
      showPrizes: true,
      isBanned: false,
    };

    let user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      // Username may collide — fall back with index suffix.
      try {
        user = await prisma.user.create({
          data: {
            email,
            password: hash,
            ...data,
          },
        });
      } catch (err) {
        if (err?.code === 'P2002') {
          user = await prisma.user.create({
            data: {
              email,
              password: hash,
              ...data,
              username: `${username}${i}`,
            },
          });
        } else {
          throw err;
        }
      }
    } else {
      // Force rename away from softbot001-style handles for App Review.
      const nextUsername = isLegacySoftbotUsername(user.username)
        ? username
        : (user.username || username);
      try {
        user = await prisma.user.update({
          where: { id: user.id },
          data: {
            ...data,
            password: hash,
            username: nextUsername,
          },
        });
      } catch (err) {
        if (err?.code === 'P2002') {
          user = await prisma.user.update({
            where: { id: user.id },
            data: {
              ...data,
              password: hash,
              username: `${username}${i}`,
            },
          });
        } else {
          throw err;
        }
      }
    }
    users.push(user);
  }
  return users;
}

async function ensureActiveSeason(bots) {
  const now = new Date();
  let season = await prisma.season.findFirst({
    where: { startsAt: { lte: now }, endsAt: { gte: now } },
    orderBy: { startsAt: 'desc' },
  });

  if (!season) {
    season = await prisma.season.create({
      data: {
        name: seasonLabel(now),
        startsAt: now,
        endsAt: new Date(now.getTime() + 45 * 24 * 60 * 60 * 1000),
        jackpotPool: 500,
        color: '#EF4444',
      },
    });
  } else if ((season.jackpotPool ?? 0) < 100) {
    season = await prisma.season.update({
      where: { id: season.id },
      data: { jackpotPool: 500 },
    });
  }

  // Rank ~ top of list with descending points so Home looks lively.
  for (let i = 0; i < bots.length; i++) {
    const points = Math.max(50, 2400 - i * 11 + (i % 7) * 13);
    await prisma.seasonUser.upsert({
      where: {
        userId_seasonId: { userId: bots[i].id, seasonId: season.id },
      },
      update: { points },
      create: { seasonId: season.id, userId: bots[i].id, points },
    });
  }

  return season;
}

async function ensureHostForHistory() {
  const email = (process.env.SEED_EMAIL || 'quilax@appquilax.com').toLowerCase();
  let host = await prisma.user.findUnique({ where: { email } });
  if (!host) {
    host = await prisma.user.findFirst({ where: { role: 'ADMIN' } });
  }
  if (!host) {
    host = await prisma.user.findFirst({ where: { role: 'USER' } });
  }
  if (!host) throw new Error('No host user for softbot history quizzes');
  return host;
}

async function ensureFinishedHistory(bots, hostId) {
  const created = [];
  for (let q = 0; q < HISTORY_TITLES.length; q++) {
    const title = HISTORY_TITLES[q];
    let quiz = await prisma.quiz.findFirst({
      where: { title, tips: HISTORY_TIP },
      orderBy: { id: 'desc' },
    });

    if (!quiz) {
      const finishedAt = new Date(Date.now() - (q + 2) * 24 * 60 * 60 * 1000);
      quiz = await prisma.quiz.create({
        data: {
          title,
          status: 'FINISHED',
          difficulty: 2,
          credits: 5,
          creatorId: hostId,
          category: q === 0 ? 'Geografía' : q === 1 ? 'Matemáticas' : 'Cultura',
          language: 'es',
          tips: HISTORY_TIP,
          description: 'Partida archivada de demo (App Review). No jugable.',
          questions: {
            create: [
              {
                text: `Demo Q${q + 1}A`,
                maxPoints: 1000,
                readTime: 3,
                answerTime: 10,
                answers: {
                  create: [
                    { text: 'Sí', isCorrect: true },
                    { text: 'No', isCorrect: false },
                  ],
                },
              },
              {
                text: `Demo Q${q + 1}B`,
                maxPoints: 1000,
                readTime: 3,
                answerTime: 10,
                answers: {
                  create: [
                    { text: 'A', isCorrect: true },
                    { text: 'B', isCorrect: false },
                  ],
                },
              },
            ],
          },
        },
      });

      const run = await prisma.quizRun.create({
        data: {
          quizId: quiz.id,
          phase: 'FINISHED',
          currentIndex: 2,
          totalPrizeCredits: 0,
          startedAt: finishedAt,
          finishedAt,
          phaseStartedAt: finishedAt,
          phaseEndsAt: finishedAt,
        },
      });

      const participants = bots.map((b, idx) => {
        const score = 900 - idx * 3 + (idx % 9) * 7 + q * 11;
        return {
          quizRunId: run.id,
          userId: b.id,
          status: 'ACTIVE',
          score: Math.max(40, score),
          joinedAt: new Date(finishedAt.getTime() - 60_000),
        };
      });
      await prisma.quizParticipant.createMany({ data: participants, skipDuplicates: true });
      await prisma.quizScore.createMany({
        data: participants.map((p) => ({
          quizRunId: p.quizRunId,
          userId: p.userId,
          score: p.score,
          lastAnswerAt: finishedAt,
          answeredAt: finishedAt,
        })),
        skipDuplicates: true,
      });

      // Cosmetic winners for profile history (no prize-pool txn — creditsWon display only).
      const top = [...participants].sort((a, b) => b.score - a.score).slice(0, 3);
      for (let w = 0; w < top.length; w++) {
        const exists = await prisma.quizWinner.findFirst({
          where: { quizRunId: run.id, userId: top[w].userId },
        });
        if (!exists) {
          await prisma.quizWinner.create({
            data: {
              quizId: quiz.id,
              quizRunId: run.id,
              userId: top[w].userId,
              percent: w === 0 ? 40 : w === 1 ? 20 : 12,
              creditsWon: w === 0 ? 8 : w === 1 ? 4 : 2,
              type: 'TOP',
            },
          });
        }
      }

      created.push({ quizId: quiz.id, runId: run.id, title });
    } else {
      created.push({ quizId: quiz.id, skipped: true, title });
    }
  }
  return created;
}

async function attachBotsToLiveSoftlaunch(bots) {
  const published = await prisma.quiz.findMany({
    where: { status: 'PUBLISHED' },
    select: {
      id: true,
      title: true,
      tips: true,
      description: true,
      creatorId: true,
    },
    take: 40,
  });
  const live = published.filter((q) => isJoinStartQuiz(q));
  const attached = [];

  for (const quiz of live) {
    let run = await prisma.quizRun.findFirst({
      where: {
        quizId: quiz.id,
        phase: { not: 'FINISHED' },
      },
      orderBy: { id: 'desc' },
    });

    if (!run) {
      // Far PRE_START — bots must NOT start the 90s join-start clock.
      const holdUntil = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      run = await prisma.quizRun.create({
        data: {
          quizId: quiz.id,
          phase: 'PRE_START',
          currentIndex: 0,
          totalPrizeCredits: 0,
          phaseStartedAt: new Date(),
          phaseEndsAt: holdUntil,
        },
      });
    }

    const existing = await prisma.quizParticipant.findMany({
      where: { quizRunId: run.id },
      select: { userId: true },
    });
    const have = new Set(existing.map((e) => e.userId));
    const toAdd = bots.filter((b) => !have.has(b.id));

    if (toAdd.length) {
      const basePos = existing.length;
      const participantRows = toAdd.map((b, i) => {
        const joinPosition = basePos + i + 1;
        const bonus = getEarlyJoinBonus(joinPosition);
        return {
          quizRunId: run.id,
          userId: b.id,
          status: 'ACTIVE',
          score: bonus,
        };
      });
      await prisma.quizParticipant.createMany({
        data: participantRows,
        skipDuplicates: true,
      });
      await prisma.quizScore.createMany({
        data: participantRows.map((p) => ({
          quizRunId: p.quizRunId,
          userId: p.userId,
          score: p.score,
        })),
        skipDuplicates: true,
      });
    }

    // Enrollments for Home hottest — do NOT bump totalPrizeCredits.
    await prisma.quizEnrollment.createMany({
      data: bots.map((b) => ({ quizId: quiz.id, userId: b.id })),
      skipDuplicates: true,
    });

    const count = await prisma.quizParticipant.count({ where: { quizRunId: run.id } });
    attached.push({
      quizId: quiz.id,
      title: quiz.title,
      runId: run.id,
      participants: count,
      prizePool: run.totalPrizeCredits,
    });
  }

  return attached;
}

/**
 * @param {{ count?: number, force?: boolean }} [opts]
 */
export async function seedSoftlaunchDemoBots(opts = {}) {
  const count = Math.max(
    10,
    Math.min(500, Number(opts.count) || DEFAULT_DEMO_SOFTBOT_COUNT),
  );

  const bots = await ensureSoftbots(count);
  const season = await ensureActiveSeason(bots);
  const host = await ensureHostForHistory();
  const history = await ensureFinishedHistory(bots, host.id);
  const live = await attachBotsToLiveSoftlaunch(bots);

  return {
    skipped: false,
    count: bots.length,
    seasonId: season.id,
    seasonName: season.name,
    history,
    live,
    emailDomain: 'demo.appquilax.com',
    note: 'Demo bots excluded from prize payouts; live attach does not inflate prize pool.',
  };
}

export { isDemoSoftbotEmail };
