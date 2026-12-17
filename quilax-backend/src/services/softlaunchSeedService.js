/**
 * Soft-launch quiz calendar seed.
 * Creates PUBLISHED join-start quizzes (lobby ~90s after first join).
 * Does NOT finish/cancel unrelated quizzes unless force / smoke refresh.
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

/** Curated live packs — product titles, not QA smoke labels. */
const QUIZ_PACKS = [
  {
    title: 'Prueba Dev · 90s',
    category: 'Cultura',
    credits: 1,
    subtitle: 'Quiz de prueba para desarrolladores: lobby ~90s tras el primer join.',
    questions: [
      {
        text: '¿Cuánto es 2 + 2?',
        correct: '4',
        wrong: ['3', '5', '22'],
        readTime: 3,
        answerTime: 8,
      },
      {
        text: '¿Capital de España?',
        correct: 'Madrid',
        wrong: ['Barcelona', 'Sevilla', 'Valencia'],
        readTime: 3,
        answerTime: 8,
      },
      {
        text: '¿Color del cielo en un día despejado?',
        correct: 'Azul',
        wrong: ['Verde', 'Rojo', 'Naranja'],
        readTime: 3,
        answerTime: 8,
      },
    ],
  },
  {
    title: 'Europa Express',
    category: 'Geografía',
    credits: 5,
    subtitle: 'Capitales, países y mares. Partida rápida lista para unirte ya.',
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
    title: 'Mente Numérica',
    category: 'Matemáticas',
    credits: 5,
    subtitle: 'Cálculo mental contra el reloj. Velocidad + precisión.',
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
    title: 'Ciencia al Instante',
    category: 'Ciencias',
    credits: 10,
    subtitle: 'Planetas, química y datos que todos creen saber.',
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
  {
    title: 'Cultura Pop Flash',
    category: 'Entretenimiento',
    credits: 5,
    subtitle: 'Cine, música y series. Ideal para compartir con amigos.',
    questions: [
      {
        text: '¿Quién dirigió Titanic (1997)?',
        correct: 'James Cameron',
        wrong: ['Steven Spielberg', 'Christopher Nolan', 'Ridley Scott'],
        readTime: 4,
        answerTime: 12,
      },
      {
        text: '¿Qué instrumento tocaba principalmente Freddie Mercury?',
        correct: 'Piano',
        wrong: ['Guitarra', 'Batería', 'Saxofón'],
        readTime: 4,
        answerTime: 11,
      },
      {
        text: 'En Star Wars, ¿cómo se llama el maestro de Luke?',
        correct: 'Yoda',
        wrong: ['Obi-Wan Kenobi', 'Darth Vader', 'Mace Windu'],
        readTime: 4,
        answerTime: 11,
      },
      {
        text: '¿Cuántos anillos tiene el logo olímpico?',
        correct: '5',
        wrong: ['4', '6', '7'],
        readTime: 3,
        answerTime: 10,
      },
      {
        text: '¿Qué película ganó el Oscar a Mejor Película en 2020 (ceremonia)?',
        correct: 'Parásitos',
        wrong: ['1917', 'Joker', 'Once Upon a Time in Hollywood'],
        readTime: 5,
        answerTime: 12,
      },
    ],
  },
  {
    title: 'Historia Express',
    category: 'Historia',
    credits: 8,
    subtitle: 'Fechas y hechos clave. Cinco preguntas, bote real.',
    questions: [
      DEFAULT_QUESTIONS[3],
      {
        text: '¿En qué año cayó el Muro de Berlín?',
        correct: '1989',
        wrong: ['1991', '1985', '1979'],
        readTime: 4,
        answerTime: 12,
      },
      {
        text: '¿Quién fue el primer emperador de Roma?',
        correct: 'Augusto',
        wrong: ['Julio César', 'Nerón', 'Constantino'],
        readTime: 5,
        answerTime: 12,
      },
      {
        text: '¿Quién pintó la Mona Lisa?',
        correct: 'Leonardo da Vinci',
        wrong: ['Miguel Ángel', 'Rafael', 'Donatello'],
        readTime: 4,
        answerTime: 11,
      },
      {
        text: 'La Revolución Francesa empezó en…',
        correct: '1789',
        wrong: ['1776', '1812', '1848'],
        readTime: 4,
        answerTime: 11,
      },
    ],
  },
  {
    title: 'Deportes Relámpago',
    category: 'Deportes',
    credits: 5,
    subtitle: 'Fútbol, olimpiadas y marcas. Entra y juega en minutos.',
    questions: [
      {
        text: '¿Cuántos jugadores hay por equipo en un partido de fútbol 11?',
        correct: '11',
        wrong: ['10', '12', '9'],
        readTime: 3,
        answerTime: 10,
      },
      {
        text: '¿En qué ciudad se celebraron los JJOO de 1992?',
        correct: 'Barcelona',
        wrong: ['Madrid', 'Seúl', 'Atlanta'],
        readTime: 4,
        answerTime: 11,
      },
      {
        text: 'Un set de tenis se gana normalmente al llegar a…',
        correct: '6 juegos (con margen)',
        wrong: ['5 juegos', '10 puntos', '4 sets'],
        readTime: 5,
        answerTime: 12,
      },
      {
        text: '¿Qué país ganó el Mundial de fútbol 2010?',
        correct: 'España',
        wrong: ['Brasil', 'Alemania', 'Holanda'],
        readTime: 4,
        answerTime: 11,
      },
      {
        text: 'En baloncesto NBA, un tiro libre vale…',
        correct: '1 punto',
        wrong: ['2 puntos', '3 puntos', '0.5 puntos'],
        readTime: 3,
        answerTime: 10,
      },
    ],
  },
];

const SMOKE_TITLE_PREFIX = 'Smoke TF';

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
      fullName: 'Quilax Oficial',
      username: 'quilax',
    },
    create: {
      email,
      password: passwordHash,
      adminPassword: passwordHash,
      role: 'ADMIN',
      fullName: 'Quilax Oficial',
      username: 'quilax',
      balance: 500,
      isOver18: true,
      emailVerified: true,
      idVerified: true,
    },
  });

  if ((user.balance || 0) < 50) {
    return prisma.user.update({
      where: { id: user.id },
      data: { balance: 100 },
    });
  }
  return user;
}

/** Soft-launch quizzes: lobby starts ~90s after first join (tips=join-start). */
export function isJoinStartQuiz(quiz) {
  if (!quiz) return false;
  return (
    quiz.tips === 'join-start' ||
    String(quiz.description || '').includes('[join-start]')
  );
}

async function countPublished() {
  return prisma.quiz.count({ where: { status: 'PUBLISHED' } });
}

async function onlySmokePublished() {
  const published = await prisma.quiz.findMany({
    where: { status: 'PUBLISHED' },
    select: { id: true, title: true, tips: true, description: true },
    take: 40,
  });
  if (published.length === 0) return false;
  return published.every(
    (q) =>
      String(q.title || '').startsWith(SMOKE_TITLE_PREFIX) ||
      String(q.description || '').includes('Smoke TestFlight'),
  );
}

async function retireCalendarQuizzes() {
  await prisma.quiz.updateMany({
    where: {
      status: 'PUBLISHED',
      OR: [
        { tips: 'join-start' },
        { title: { startsWith: SMOKE_TITLE_PREFIX } },
        { description: { contains: '[join-start]' } },
        { description: { contains: 'Smoke TestFlight' } },
        { title: { in: QUIZ_PACKS.map((p) => p.title) } },
      ],
    },
    data: { status: 'FINISHED' },
  });
  await prisma.quizRun.updateMany({
    where: {
      phase: { not: 'FINISHED' },
      OR: [
        { quiz: { title: { startsWith: SMOKE_TITLE_PREFIX } } },
        { quiz: { tips: 'join-start' } },
        { quiz: { title: { in: QUIZ_PACKS.map((p) => p.title) } } },
      ],
    },
    data: { phase: 'FINISHED', phaseEndsAt: new Date() },
  });
}

/**
 * @param {{ force?: boolean }} [opts]
 * @returns {Promise<{ created: object[], skipped: boolean, hostEmail: string|null, reason?: string }>}
 */
export async function seedSoftlaunchQuizzes(opts = {}) {
  const force = !!opts.force;
  const existing = await countPublished();
  const smokeOnly = !force && existing > 0 ? await onlySmokePublished() : false;

  if (existing > 0 && !force && !smokeOnly) {
    return {
      created: [],
      skipped: true,
      reason: `already_have_${existing}_published`,
      hostEmail: null,
    };
  }

  const host = await ensureHostUser();

  if (force || smokeOnly) {
    await retireCalendarQuizzes();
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
        description: `${spec.subtitle} [join-start]`,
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
        category: true,
        schedules: { select: { scheduledAt: true } },
      },
    });
    created.push({
      id: quiz.id,
      title: quiz.title,
      credits: quiz.credits,
      category: quiz.category,
      joinStart: true,
      scheduledAt: quiz.schedules[0]?.scheduledAt,
    });
  }

  return {
    created,
    skipped: false,
    hostEmail: host.email,
    reason: smokeOnly ? 'upgraded_smoke_to_calendar' : undefined,
  };
}

/** Always keep one join-start smoke quiz available for developers (idempotent). */
export async function ensureDevTestQuiz() {
  const host = await ensureHostUser();
  const title = 'Prueba Dev · 90s';
  const existing = await prisma.quiz.findFirst({
    where: { title, tips: 'join-start', status: 'PUBLISHED' },
    select: { id: true, title: true },
  });
  if (existing) {
    return { created: false, id: existing.id, title: existing.title };
  }
  const scheduledAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  const quiz = await prisma.quiz.create({
    data: {
      title,
      status: 'PUBLISHED',
      difficulty: 1,
      credits: 1,
      creatorId: host.id,
      category: 'Cultura',
      language: 'es',
      tips: 'join-start',
      description: 'Quiz de prueba para desarrolladores: lobby ~90s tras el primer join. [join-start]',
      schedules: { create: { scheduledAt, status: 'RESERVED' } },
      rewardRules: {
        create: [
          { type: 'POSITION', positionFrom: 1, positionTo: 1, percent: 100 },
        ],
      },
      questions: {
        create: questionCreates([
          {
            text: '¿Cuánto es 2 + 2?',
            correct: '4',
            wrong: ['3', '5', '22'],
            readTime: 3,
            answerTime: 8,
          },
          {
            text: '¿Capital de España?',
            correct: 'Madrid',
            wrong: ['Barcelona', 'Sevilla', 'Valencia'],
            readTime: 3,
            answerTime: 8,
          },
          {
            text: 'Color del cielo despejado?',
            correct: 'Azul',
            wrong: ['Verde', 'Rojo', 'Naranja'],
            readTime: 3,
            answerTime: 8,
          },
        ]),
      },
    },
    select: { id: true, title: true },
  });
  return { created: true, id: quiz.id, title: quiz.title };
}

