/**
 * Non-destructive soft-launch quiz seed.
 * Creates 2–3 PUBLISHED quizzes with schedules in the near future.
 * Does NOT finish/cancel existing quizzes.
 */
import bcrypt from 'bcryptjs';
import prisma from '../lib/prisma.js';

const DEFAULT_QUESTIONS = [
  {
    text: '¿Cuál es la capital de España?',
    correct: 'Madrid',
    wrong: ['Barcelona', 'Valencia', 'Sevilla'],
    readTime: 4,
    answerTime: 12,
  },
  {
    text: '2 + 2 × 2 = ¿?',
    correct: '6',
    wrong: ['8', '4', '10'],
    readTime: 4,
    answerTime: 12,
  },
  {
    text: '¿Qué planeta es conocido como el Planeta Rojo?',
    correct: 'Marte',
    wrong: ['Venus', 'Júpiter', 'Mercurio'],
    readTime: 4,
    answerTime: 12,
  },
  {
    text: '¿En qué año llegó el hombre a la Luna?',
    correct: '1969',
    wrong: ['1965', '1972', '1959'],
    readTime: 5,
    answerTime: 12,
  },
  {
    text: '¿Cuál es el océano más grande?',
    correct: 'Pacífico',
    wrong: ['Atlántico', 'Índico', 'Ártico'],
    readTime: 4,
    answerTime: 12,
  },
];

const QUIZ_PACKS = [
  {
    title: 'Smoke TF · Europa Express',
    category: 'Geografía',
    credits: 5,
    subtitle:
      '5 preguntas rápidas para validar lobby, tiempos y ranking en TestFlight.',
    questions: [
      {
        text: '¿Cuál es la capital de Portugal?',
        correct: 'Lisboa',
        wrong: ['Oporto', 'Coímbra', 'Faro'],
        readTime: 4,
        answerTime: 12,
      },
      {
        text: '¿Qué país tiene forma de bota?',
        correct: 'Italia',
        wrong: ['Grecia', 'Croacia', 'Francia'],
        readTime: 4,
        answerTime: 12,
      },
      {
        text: '¿En qué ciudad está la Torre Eiffel?',
        correct: 'París',
        wrong: ['Lyon', 'Bruselas', 'Ginebra'],
        readTime: 4,
        answerTime: 11,
      },
      {
        text: '¿Cuál de estos países NO usa el euro?',
        correct: 'Suiza',
        wrong: ['España', 'Italia', 'Portugal'],
        readTime: 5,
        answerTime: 12,
      },
      {
        text: '¿Qué mar baña Barcelona?',
        correct: 'Mediterráneo',
        wrong: ['Cantábrico', 'Negro', 'Báltico'],
        readTime: 4,
        answerTime: 10,
      },
    ],
  },
  {
    title: 'Smoke TF · Mente Numérica',
    category: 'Matemáticas',
    credits: 5,
    subtitle:
      'Preguntas de cálculo simple para comprobar respuesta, score y corrección.',
    questions: [
      DEFAULT_QUESTIONS[1],
      {
        text: '¿Cuánto es 15 + 27?',
        correct: '42',
        wrong: ['41', '43', '39'],
        readTime: 3,
        answerTime: 10,
      },
      {
        text: 'La mitad de 96 es…',
        correct: '48',
        wrong: ['46', '52', '58'],
        readTime: 3,
        answerTime: 10,
      },
      {
        text: '¿Cuántos lados tiene un octógono?',
        correct: '8',
        wrong: ['6', '7', '9'],
        readTime: 4,
        answerTime: 12,
      },
      {
        text: 'Si x = 5, ¿cuánto vale 3x?',
        correct: '15',
        wrong: ['8', '10', '20'],
        readTime: 4,
        answerTime: 11,
      },
    ],
  },
  {
    title: 'Smoke TF · Ciencia al Instante',
    category: 'Ciencias',
    credits: 10,
    subtitle:
      'Contenido variado para validar una partida completa con bote mayor.',
    questions: [
      DEFAULT_QUESTIONS[2],
      {
        text: '¿Cuál es el símbolo químico del agua?',
        correct: 'H2O',
        wrong: ['CO2', 'O2', 'NaCl'],
        readTime: 4,
        answerTime: 11,
      },
      {
        text: '¿Qué gas respiramos principalmente?',
        correct: 'Oxígeno',
        wrong: ['Hidrógeno', 'Helio', 'Argón'],
        readTime: 4,
        answerTime: 11,
      },
      {
        text: '¿Cuál es el satélite natural de la Tierra?',
        correct: 'La Luna',
        wrong: ['Marte', 'Titán', 'Europa'],
        readTime: 4,
        answerTime: 10,
      },
      DEFAULT_QUESTIONS[3],
    ],
  },
];

function questionCreates(slice) {
  return slice.map((q) => ({
    text: q.text,
    maxPoints: 1000,
    readTime: q.readTime,
    answerTime: q.answerTime,
    answers: {
      create: [
        { text: q.correct, isCorrect: true },
        ...q.wrong.map((w) => ({ text: w, isCorrect: false })),
      ],
    },
  }));
}

async function ensureHostUser() {
  const email = (process.env.SEED_EMAIL || 'quilax@appquilax.com').toLowerCase();
  const passwordPlain = process.env.SEED_ADMIN_PASSWORD || 'Admin1234!';
  const passwordHash = await bcrypt.hash(passwordPlain, 10);

  const user = await prisma.user.upsert({
    where: { email },
    update: {
      role: 'ADMIN',
      isBanned: false,
      emailVerified: true,
      isOver18: true,
    },
    create: {
      email,
      password: passwordHash,
      adminPassword: passwordHash,
      role: 'ADMIN',
      fullName: 'Quilax Softlaunch',
      username: 'quilax',
      balance: 500,
      isOver18: true,
      emailVerified: true,
      idVerified: true,
    },
  });

  // Ensure playable balance for TF smoke without granting infinite credits on every seed
  if ((user.balance || 0) < 50) {
    return prisma.user.update({
      where: { id: user.id },
      data: { balance: 100 },
    });
  }
  return user;
}

/**
 * @param {{ force?: boolean }} [opts]
 * @returns {Promise<{ created: object[], skipped: boolean, hostEmail: string }>}
 */
/** Soft-launch TF quizzes: lobby starts ~90s after first join (tips=join-start). */
export function isJoinStartQuiz(quiz) {
  if (!quiz) return false;
  return (
    quiz.tips === 'join-start' ||
    String(quiz.description || '').includes('[join-start]')
  );
}

export async function seedSoftlaunchQuizzes(opts = {}) {
  const force = !!opts.force;
  const existing = await prisma.quiz.count({ where: { status: 'PUBLISHED' } });
  if (existing > 0 && !force) {
    return {
      created: [],
      skipped: true,
      reason: `already_have_${existing}_published`,
      hostEmail: null,
    };
  }

  const host = await ensureHostUser();

  // Retire previous smoke quizzes so home only shows fresh join-start ones.
  if (force) {
    await prisma.quiz.updateMany({
      where: {
        status: 'PUBLISHED',
        OR: [
          { tips: 'join-start' },
          { title: { startsWith: 'Smoke TF' } },
          { description: { contains: '[join-start]' } },
        ],
      },
      data: { status: 'FINISHED' },
    });
    await prisma.quizRun.updateMany({
      where: {
        phase: { not: 'FINISHED' },
        quiz: { title: { startsWith: 'Smoke TF' } },
      },
      data: { phase: 'FINISHED', phaseEndsAt: new Date() },
    });
  }

  const now = Date.now();
  // Placeholder schedule far ahead — first enroll rewrites to now+90s.
  const placeholderMs = 30 * 24 * 60 * 60 * 1000;
  const created = [];
  for (let i = 0; i < QUIZ_PACKS.length; i++) {
    const spec = QUIZ_PACKS[i];
    const scheduledAt = new Date(now + placeholderMs + i * 60_000);
    const quiz = await prisma.quiz.create({
      data: {
        title: spec.title,
        status: 'PUBLISHED',
        difficulty: 3,
        credits: spec.credits,
        creatorId: host.id,
        category: spec.category,
        language: 'es',
        tips: 'join-start',
        description: `Smoke TestFlight. ${spec.subtitle} [join-start]`,
        schedules: { create: { scheduledAt, status: 'RESERVED' } },
        rewardRules: {
          create: [
            { type: 'POSITION', positionFrom: 1, positionTo: 1, percent: 40 },
            { type: 'POSITION', positionFrom: 2, positionTo: 3, percent: 30 },
            { type: 'POSITION', positionFrom: 4, positionTo: 10, percent: 30 },
          ],
        },
        questions: { create: questionCreates(spec.questions) },
      },
      select: {
        id: true,
        title: true,
        credits: true,
        tips: true,
        schedules: { select: { scheduledAt: true } },
      },
    });
    created.push({
      id: quiz.id,
      title: quiz.title,
      credits: quiz.credits,
      joinStart: true,
      scheduledAt: quiz.schedules[0]?.scheduledAt,
    });
  }

  return { created, skipped: false, hostEmail: host.email };
}
