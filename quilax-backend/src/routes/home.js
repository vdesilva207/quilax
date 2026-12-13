import express from "express";
import { auth } from "../middleware/auth.js";
import prisma from "../lib/prisma.js";

const router = express.Router();

function mapHomeQuiz(q) {
  const nextSchedule = q.schedules?.[0]?.scheduledAt ?? null;
  const enrollments = q._count?.enrollments ?? 0;
  const credits = Number(q.credits) || 0;
  return {
    id: q.id,
    title: q.title,
    status: q.status,
    difficulty: q.difficulty,
    category: q.category ?? null,
    language: q.language ?? null,
    createdAt: q.createdAt,
    creator: q.creator,
    enrollmentCount: enrollments,
    playCount: q._count?.quizRuns ?? 0,
    nextScheduledAt: nextSchedule,
    estimatedPrize: credits > 0 ? credits * Math.max(enrollments, 1) : null,
  };
}

/** Consecutive calendar days (UTC) with at least one finished match. */
async function computePlayStreak(userId) {
  const rows = await prisma.quizParticipant.findMany({
    where: {
      userId,
      quizRun: { phase: "FINISHED" },
    },
    select: {
      joinedAt: true,
      quizRun: { select: { finishedAt: true } },
    },
    orderBy: { joinedAt: "desc" },
    take: 90,
  });
  if (!rows.length) return 0;

  const dayKeys = new Set();
  for (const row of rows) {
    const raw = row.quizRun?.finishedAt || row.joinedAt;
    if (!raw) continue;
    dayKeys.add(new Date(raw).toISOString().slice(0, 10));
  }
  if (!dayKeys.size) return 0;

  const cursor = new Date();
  cursor.setUTCHours(0, 0, 0, 0);
  const todayKey = cursor.toISOString().slice(0, 10);
  const yesterday = new Date(cursor);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const yesterdayKey = yesterday.toISOString().slice(0, 10);

  if (!dayKeys.has(todayKey) && !dayKeys.has(yesterdayKey)) return 0;
  if (!dayKeys.has(todayKey)) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }

  let streak = 0;
  while (dayKeys.has(cursor.toISOString().slice(0, 10))) {
    streak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return streak;
}

const quizListInclude = {
  _count: {
    select: {
      quizRuns: true,
      enrollments: true,
      questions: true,
    },
  },
  creator: {
    select: {
      id: true,
      username: true,
      fullName: true,
    },
  },
  schedules: {
    orderBy: { scheduledAt: "asc" },
    take: 1,
  },
};

// Home screen - obtener datos principales
router.get("/", auth, async (req, res) => {
  try {
    const userId = req.user.id;
    const publishedWhere = { status: "PUBLISHED" };

    const [hottestQuizzes, newestQuizzes, currentSeason] = await Promise.all([
      prisma.quiz.findMany({
        where: publishedWhere,
        include: quizListInclude,
        orderBy: {
          enrollments: { _count: "desc" },
        },
        take: 10,
      }),
      prisma.quiz.findMany({
        where: publishedWhere,
        include: quizListInclude,
        orderBy: { createdAt: "desc" },
        take: 10,
      }),
      prisma.season.findFirst({
        where: {
          startsAt: { lte: new Date() },
          endsAt: { gte: new Date() },
        },
        orderBy: { startsAt: "desc" },
      }),
    ]);

    let seasonRanking = [];
    if (currentSeason) {
      try {
        seasonRanking = await prisma.seasonUser.findMany({
          where: { seasonId: currentSeason.id },
          include: {
            user: {
              select: {
                id: true,
                username: true,
                fullName: true,
                profilePhoto: true,
              },
            },
          },
          orderBy: { points: "desc" },
          take: 10,
        });
      } catch (seasonErr) {
        console.warn("season ranking skipped:", seasonErr?.message || seasonErr);
        seasonRanking = [];
      }
    }

    const recentParticipation = await prisma.quizParticipant.findMany({
      where: { userId },
      include: {
        quizRun: {
          include: {
            quiz: {
              select: { id: true, title: true },
            },
          },
        },
      },
      orderBy: { joinedAt: "desc" },
      take: 5,
    });

    const recentActivity = recentParticipation.map((p) => ({
      id: p.quizRunId,
      quizId: p.quizRun?.quizId,
      phase: p.quizRun?.phase,
      joinedAt: p.joinedAt,
      quiz: p.quizRun?.quiz
        ? { id: p.quizRun.quiz.id, title: p.quizRun.quiz.title, category: null }
        : null,
    }));

    const enrollments = await prisma.quizEnrollment.findMany({
      where: { userId },
      include: {
        quiz: {
          include: {
            schedules: { orderBy: { scheduledAt: "asc" } },
            quizRuns: {
              where: { phase: { not: "FINISHED" } },
              orderBy: { createdAt: "desc" },
              take: 1,
            },
            _count: { select: { enrollments: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 15,
    });

    const now = new Date();
    const myUpcomingEnrollments = [];
    for (const enrollment of enrollments) {
      const quiz = enrollment.quiz;
      if (!quiz) continue;
      const futureSchedule = (quiz.schedules || []).find(
        (s) => new Date(s.scheduledAt) >= now
      );
      const activeRun = quiz.quizRuns?.[0] || null;
      const isActivePhase =
        activeRun &&
        [
          "PRE_START",
          "QUESTION_READ",
          "QUESTION_ANSWER",
          "QUESTION_CORRECTION",
          "QUESTION_RANKING",
        ].includes(activeRun.phase);

      // Only true upcoming / live matches — never finished or past enrollments.
      if (!futureSchedule && !isActivePhase) {
        continue;
      }

      myUpcomingEnrollments.push({
        enrollmentId: enrollment.id,
        quizId: quiz.id,
        title: quiz.title,
        category: quiz.category || null,
        enrollmentCount: quiz._count?.enrollments || 0,
        startsAt: futureSchedule?.scheduledAt || activeRun?.startedAt || null,
        activeRunId: activeRun?.id || null,
        phase: activeRun?.phase || null,
      });
    }

    // Quizzes the user already finished — exclude from "next" / trays recommendations.
    const finishedParts = await prisma.quizParticipant.findMany({
      where: {
        userId,
        quizRun: { phase: "FINISHED" },
      },
      select: { quizRun: { select: { quizId: true } } },
      take: 200,
    });
    const finishedQuizIds = new Set(
      finishedParts.map((p) => p.quizRun?.quizId).filter(Boolean),
    );

    const mappedNewest = newestQuizzes
      .map(mapHomeQuiz)
      .filter((q) => !finishedQuizIds.has(q.id));
    const mappedHottest = hottestQuizzes
      .map(mapHomeQuiz)
      .filter((q) => !finishedQuizIds.has(q.id));

    const [playStreak, featuredCreatorRowsRaw] = await Promise.all([
      computePlayStreak(userId),
      prisma.quiz.groupBy({
        by: ["creatorId"],
        where: { status: "PUBLISHED" },
        _count: { _all: true },
      }),
    ]);
    const featuredCreatorRows = [...featuredCreatorRowsRaw]
      .sort((a, b) => (b._count?._all || 0) - (a._count?._all || 0))
      .slice(0, 6);

    const creatorIds = featuredCreatorRows.map((r) => r.creatorId);
    const creatorUsers =
      creatorIds.length === 0
        ? []
        : await prisma.user.findMany({
            where: { id: { in: creatorIds } },
            select: {
              id: true,
              username: true,
              fullName: true,
              profilePhoto: true,
            },
          });
    const creatorById = new Map(creatorUsers.map((u) => [u.id, u]));
    const featuredCreators = featuredCreatorRows
      .map((row) => {
        const user = creatorById.get(row.creatorId);
        if (!user) return null;
        return {
          id: user.id,
          username: user.username,
          fullName: user.fullName,
          profilePhoto: user.profilePhoto,
          publishedCount: row._count?._all ?? 0,
        };
      })
      .filter(Boolean);

    const hotCategoryMap = new Map();
    for (const q of [...newestQuizzes, ...hottestQuizzes]) {
      const cat = q.category;
      if (!cat) continue;
      hotCategoryMap.set(cat, (hotCategoryMap.get(cat) || 0) + 1);
    }
    const hotCategories = [...hotCategoryMap.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([category, count]) => ({ category, count }));

    const nextFromNewest = mappedNewest[0] || mappedHottest[0] || null;

    res.json({
      success: true,
      data: {
        hottestQuizzes: mappedHottest,
        newestQuizzes: mappedNewest,
        seasonRanking,
        recentActivity,
        quickPlayQuiz: nextFromNewest,
        currentSeason: currentSeason
          ? {
              id: currentSeason.id,
              name: currentSeason.name,
              endsAt: currentSeason.endsAt,
            }
          : null,
        myUpcomingEnrollments,
        upcomingCount: myUpcomingEnrollments.length,
        hotCategories,
        playStreak,
        featuredCreators,
        nextQuiz: myUpcomingEnrollments[0]
          ? {
              id: myUpcomingEnrollments[0].quizId,
              title: myUpcomingEnrollments[0].title,
              category: myUpcomingEnrollments[0].category || null,
              nextScheduledAt: myUpcomingEnrollments[0].startsAt,
            }
          : nextFromNewest
            ? {
                id: nextFromNewest.id,
                title: nextFromNewest.title,
                category: nextFromNewest.category,
                nextScheduledAt: nextFromNewest.nextScheduledAt,
              }
            : null,
      },
    });
  } catch (error) {
    console.error("Error getting home data:", error);
    res.status(500).json({ error: "Error al obtener datos de home" });
  }
});

// Hottest quizzes específicamente
router.get("/hottest", async (req, res) => {
  try {
    const hottestQuizzes = await prisma.quiz.findMany({
      where: { status: "PUBLISHED" },
      include: quizListInclude,
      orderBy: {
        enrollments: { _count: "desc" },
      },
      take: 20,
    });

    res.json({
      success: true,
      quizzes: hottestQuizzes.map(mapHomeQuiz),
    });
  } catch (error) {
    console.error("Error getting hottest quizzes:", error);
    res.status(500).json({ error: "Error al obtener quizzes más populares" });
  }
});

// Ranking de temporada (contrato FE: GET /home/season-ranking)
router.get("/season-ranking", auth, async (req, res) => {
  try {
    const currentSeason = await prisma.season.findFirst({
      where: {
        startsAt: { lte: new Date() },
        endsAt: { gte: new Date() },
      },
      orderBy: { startsAt: "desc" },
    });

    if (!currentSeason) {
      return res.json({ success: true, ranking: [], season: null });
    }

    let ranking = [];
    try {
      ranking = await prisma.seasonUser.findMany({
        where: { seasonId: currentSeason.id },
        include: {
          user: {
            select: {
              id: true,
              username: true,
              fullName: true,
              profilePhoto: true,
            },
          },
        },
        orderBy: { points: "desc" },
        take: 50,
      });
    } catch (err) {
      console.warn("season-ranking query skipped:", err?.message || err);
    }

    res.json({
      success: true,
      season: {
        id: currentSeason.id,
        name: currentSeason.name,
        endsAt: currentSeason.endsAt,
      },
      ranking,
    });
  } catch (error) {
    console.error("Error getting season ranking:", error);
    res.status(500).json({ error: "Error al obtener ranking de temporada" });
  }
});

// Recent activity del usuario
router.get("/recent-activity", auth, async (req, res) => {
  try {
    const userId = req.user.id;
    const limit = parseInt(req.query.limit) || 10;

    const recentParticipation = await prisma.quizParticipant.findMany({
      where: { userId },
      include: {
        quizRun: {
          include: {
            quiz: {
              select: {
                id: true,
                title: true,
                creator: { select: { id: true, username: true } },
              },
            },
          },
        },
      },
      orderBy: { joinedAt: "desc" },
      take: limit,
    });

    res.json({
      success: true,
      activity: recentParticipation.map((p) => ({
        id: p.quizRunId,
        joinedAt: p.joinedAt,
        quiz: p.quizRun?.quiz
          ? { ...p.quizRun.quiz, category: null }
          : null,
      })),
    });
  } catch (error) {
    console.error("Error getting recent activity:", error);
    res.status(500).json({ error: "Error al obtener actividad reciente" });
  }
});

// Quick play (quiz aleatorio disponible)
router.get("/quick-play", async (req, res) => {
  try {
    const quickPlayQuiz = await prisma.quiz.findFirst({
      where: { status: "PUBLISHED" },
      include: {
        creator: {
          select: {
            id: true,
            username: true,
            fullName: true,
          },
        },
        _count: { select: { questions: true, enrollments: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    if (!quickPlayQuiz) {
      return res.json({
        success: true,
        quiz: null,
        message: "No hay quizzes disponibles para quick play",
      });
    }

    res.json({
      success: true,
      quiz: {
        ...mapHomeQuiz({
          ...quickPlayQuiz,
          schedules: [],
          _count: {
            ...quickPlayQuiz._count,
            quizRuns: 0,
          },
        }),
      },
    });
  } catch (error) {
    console.error("Error getting quick play quiz:", error);
    res.status(500).json({ error: "Error al obtener quiz para quick play" });
  }
});

export default router;
