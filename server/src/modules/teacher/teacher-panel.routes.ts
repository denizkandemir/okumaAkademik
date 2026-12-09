import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import type { PrismaClient } from '../../db.js';
import { Prisma } from '../../generated/prisma/client.js';
import { LessonKind, type QuestionType } from '../../generated/prisma/enums.js';
import { toApiCity } from '../../lib/city.js';
import { gradeBandOf } from '../../lib/grade-band.js';
import { compareLessons, streakFrom } from '../../lib/journey.js';
import { periodStarts } from '../../lib/periods.js';
import { toQuestionTypeLabel } from '../../lib/question-type.js';
import { parse } from '../../lib/validation.js';
import { requireTeacher } from '../../plugins/auth.js';
import {
  assignmentSelect,
  loadProgressRows,
  studentProgress,
  toApiAssignment,
} from '../assignments/assignment-progress.js';
import { findOwnClass, findOwnMember } from '../classes/teacher-classes.routes.js';
import { loadJourneyState, loadReadingDates, lokumBalance } from '../journey/journey-state.js';
import { latestBaseline } from '../placement/placement.routes.js';

/**
 * Öğretmen paneli (Ö1): sınıf özeti, öğrenci ayrıntısı ve hikâye kataloğu. Öğretmen yalnızca kendi
 * sınıfının şu anki üyelerini görür. Ölçüler görünümlerden (v_student_*, v_reading_results_by_type,
 * v_daily_reading, v_exercise_sessions) okunur; burada yalnızca sınıf düzeyinde toplanır. Hız her
 * zaman anlamayla birlikte döner.
 */

const summaryQuerySchema = z.object({
  period: z.enum(['week', 'month'], { error: 'Dönem week ya da month olmalı.' }).default('week'),
});
const classParamsSchema = z.object({ id: z.string().min(1) });
const studentParamsSchema = z.object({ id: z.string().min(1), userId: z.string().min(1) });

/** Zayıf soru türü listesine girmek için dönemdeki en az cevap sayısı. */
export const WEAK_TYPE_MIN_ANSWERS = 5;
/** Öğrenci ayrıntısındaki hafta sayısı. */
const DETAIL_WEEKS = 8;
const RECENT_READINGS = 10;

type ClassPeriod = 'week' | 'month';

/** Dönemin görünümü ve dönem başı kolonu (sabit adlar; kullanıcı girdisi değil). */
const PERIOD_VIEWS = {
  week: { view: 'v_student_weekly', column: 'week_start', interval: '1 week' },
  month: { view: 'v_student_monthly', column: 'month_start', interval: '1 month' },
} as const satisfies Record<ClassPeriod, { view: string; column: string; interval: string }>;

type ClassPeriodRow = {
  member_count: number;
  active_count: number;
  read_minutes: number;
  texts_read: number;
  median_wpm: number | null;
  comprehension: number | null;
  rushed_count: number;
  inactive_count: number;
};

/**
 * Sınıfın bir dönemi, şu anki üyelerle. Ortanca hız ve ortalama anlama öğrencilerin dönem
 * satırlarından hesaplanır (çok okuyan bir öğrenci sonucu tek başına belirlemesin).
 * - aktif: dönemde bitmiş bir okuması (v_student_*) ya da bitmiş egzersizi olan üye
 * - girmeyen: dönemde hiç okuma ya da egzersiz açmamış üye (v_daily_reading satırı yok)
 */
async function loadClassPeriod(
  prisma: PrismaClient,
  classId: string,
  period: ClassPeriod,
  start: string,
) {
  const { view, column, interval } = PERIOD_VIEWS[period];
  const end = Prisma.sql`(${start}::date + ${Prisma.raw(`interval '${interval}'`)})::date`;
  const [row] = await prisma.$queryRaw<ClassPeriodRow[]>`
    WITH members AS (
      SELECT u.id, u.username
      FROM class_members cm JOIN users u ON u.id = cm.user_id
      WHERE cm.class_id = ${classId}
    ),
    period_rows AS (
      SELECT m.id, s.read_minutes, s.text_count, s.median_wpm, s.comprehension, s.rushed_count
      FROM members m
      JOIN ${Prisma.raw(`"${view}"`)} s
        ON s.username = m.username AND s.${Prisma.raw(`"${column}"`)} = ${start}::date
    ),
    exercised AS (
      SELECT DISTINCT m.id
      FROM members m JOIN v_exercise_sessions e ON e.username = m.username
      WHERE e.finished_at IS NOT NULL
        AND e.exercise_date >= ${start}::date AND e.exercise_date < ${end}
    ),
    seen AS (
      SELECT DISTINCT m.id
      FROM members m JOIN v_daily_reading d ON d.username = m.username
      WHERE d.reading_date >= ${start}::date AND d.reading_date < ${end}
    )
    SELECT
      (SELECT count(*) FROM members)::integer AS member_count,
      (SELECT count(*) FROM members m
        WHERE m.id IN (SELECT id FROM period_rows) OR m.id IN (SELECT id FROM exercised))::integer
        AS active_count,
      COALESCE((SELECT sum(read_minutes) FROM period_rows), 0)::float8 AS read_minutes,
      COALESCE((SELECT sum(text_count) FROM period_rows), 0)::integer AS texts_read,
      (SELECT round((percentile_cont(0.5) WITHIN GROUP (ORDER BY median_wpm))::numeric, 1)
        FROM period_rows)::float8 AS median_wpm,
      (SELECT round(avg(comprehension), 2) FROM period_rows)::float8 AS comprehension,
      COALESCE((SELECT sum(rushed_count) FROM period_rows), 0)::integer AS rushed_count,
      (SELECT count(*) FROM members m WHERE m.id NOT IN (SELECT id FROM seen))::integer
        AS inactive_count`;
  return {
    memberCount: row?.member_count ?? 0,
    numbers: {
      start,
      activeCount: row?.active_count ?? 0,
      readMinutes: row?.read_minutes ?? 0,
      textsRead: row?.texts_read ?? 0,
      medianWpm: row?.median_wpm ?? null,
      comprehension: row?.comprehension ?? null,
      rushedCount: row?.rushed_count ?? 0,
      inactiveCount: row?.inactive_count ?? 0,
    },
  };
}

/** Dönemde hiç okuma ya da egzersiz açmamış üyeler (ad sırasıyla). */
async function loadInactive(
  prisma: PrismaClient,
  classId: string,
  period: ClassPeriod,
  start: string,
) {
  const end = Prisma.sql`(${start}::date + ${Prisma.raw(`interval '${PERIOD_VIEWS[period].interval}'`)})::date`;
  return prisma.$queryRaw<{ id: string; name: string }[]>`
    SELECT u.id, u.name
    FROM class_members cm JOIN users u ON u.id = cm.user_id
    WHERE cm.class_id = ${classId}
      AND NOT EXISTS (
        SELECT 1 FROM v_daily_reading d
        WHERE d.username = u.username
          AND d.reading_date >= ${start}::date AND d.reading_date < ${end}
      )
    ORDER BY u.name, u.id`;
}

type StudentPeriodRow = {
  id: string;
  name: string;
  last_activity_at: Date | null;
  median_wpm: number | null;
  comprehension: number | null;
  rushed_count: number;
};

/**
 * Üyelerin dönem satırları (Öğrenciler listesi): hız ve anlama v_student_* görünümünden, son
 * etkinlik son okuma ya da egzersizden. Dönemde okuması olmayan üyede değerler boş döner.
 */
async function loadStudents(
  prisma: PrismaClient,
  classId: string,
  period: ClassPeriod,
  start: string,
) {
  const { view, column } = PERIOD_VIEWS[period];
  const rows = await prisma.$queryRaw<StudentPeriodRow[]>`
    SELECT u.id, u.name,
      GREATEST(
        (SELECT max(COALESCE(r.ended_at, r.started_at)) FROM reading_sessions r
          WHERE r.user_id = u.id),
        (SELECT max(COALESCE(e.finished_at, e.started_at)) FROM exercise_sessions e
          WHERE e.user_id = u.id)
      ) AS last_activity_at,
      s.median_wpm::float8 AS median_wpm, s.comprehension::float8 AS comprehension,
      COALESCE(s.rushed_count, 0)::integer AS rushed_count
    FROM class_members cm
    JOIN users u ON u.id = cm.user_id
    LEFT JOIN ${Prisma.raw(`"${view}"`)} s
      ON s.username = u.username AND s.${Prisma.raw(`"${column}"`)} = ${start}::date
    WHERE cm.class_id = ${classId}
    ORDER BY u.name, u.id`;
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    lastActivityAt: row.last_activity_at?.toISOString() ?? null,
    medianWpm: row.median_wpm,
    comprehension: row.comprehension,
    rushedCount: row.rushed_count,
  }));
}

type TypeRow = { question_type: QuestionType; answered: number; first_try_correct: number };

function toTypeResult(row: TypeRow) {
  return {
    type: row.question_type,
    label: toQuestionTypeLabel(row.question_type),
    answered: row.answered,
    firstTryCorrect: row.first_try_correct,
    rate: row.answered > 0 ? Math.round((row.first_try_correct / row.answered) * 100) / 100 : null,
  };
}

/** Dönemde ilk deneme oranı en düşük 3 soru türü (en az 5 cevaplı türler; seviye belirleme hariç). */
async function loadWeakestTypes(
  prisma: PrismaClient,
  classId: string,
  period: ClassPeriod,
  start: string,
) {
  const end = Prisma.sql`(${start}::date + ${Prisma.raw(`interval '${PERIOD_VIEWS[period].interval}'`)})::date`;
  const rows = await prisma.$queryRaw<TypeRow[]>`
    SELECT r.question_type, sum(r.questions_answered)::integer AS answered,
      sum(r.first_try_correct)::integer AS first_try_correct
    FROM v_reading_results_by_type r
    JOIN users u ON u.username = r.username
    JOIN class_members cm ON cm.user_id = u.id AND cm.class_id = ${classId}
    WHERE NOT r.is_placement AND r.reading_date >= ${start}::date AND r.reading_date < ${end}
    GROUP BY r.question_type
    HAVING sum(r.questions_answered) >= ${WEAK_TYPE_MIN_ANSWERS}
    ORDER BY sum(r.first_try_correct)::numeric / sum(r.questions_answered), r.question_type
    LIMIT 3`;
  return rows.map(toTypeResult);
}

/** `start` gününden `weeks` hafta geriye pazartesiler, eskiden yeniye. */
function weekStartsBack(start: string, weeks: number): string[] {
  const base = Date.parse(`${start}T00:00:00Z`);
  return Array.from({ length: weeks }, (_, index) =>
    new Date(base - (weeks - 1 - index) * 7 * 86_400_000).toISOString().slice(0, 10),
  );
}

type WeekRow = {
  week_start: string;
  read_minutes: number;
  reading_count: number;
  median_wpm: number | null;
  comprehension: number | null;
  rushed_count: number;
};

export async function teacherPanelRoutes(app: FastifyInstance) {
  const { prisma } = app;
  app.addHook('preHandler', app.authenticate);

  /** Sınıf özeti: şu anki ve önceki dönem (hafta ya da ay, Türkiye saati). */
  app.get('/teacher/classes/:id/summary', async (request) => {
    const { user } = requireTeacher(request);
    const { id } = parse(classParamsSchema, request.params);
    const { period } = parse(summaryQuerySchema, request.query);
    await findOwnClass(prisma, user.id, id);
    const starts = periodStarts(period, new Date());

    const [current, previous, inactive, weakestTypes, students] = await Promise.all([
      loadClassPeriod(prisma, id, period, starts.current),
      loadClassPeriod(prisma, id, period, starts.previous),
      loadInactive(prisma, id, period, starts.current),
      loadWeakestTypes(prisma, id, period, starts.current),
      loadStudents(prisma, id, period, starts.current),
    ]);
    return {
      period,
      memberCount: current.memberCount,
      current: { ...current.numbers, weakestTypes, inactive, students },
      previous: previous.numbers,
    };
  });

  /** Öğrenci ayrıntısı; yalnızca sınıfın şu anki üyesi (değilse 404). */
  app.get('/teacher/classes/:id/students/:userId', async (request) => {
    const { user } = requireTeacher(request);
    const { id, userId } = parse(studentParamsSchema, request.params);
    const member = await findOwnMember(prisma, user.id, id, userId);
    const student = member.user;
    const now = new Date();
    const weekStarts = weekStartsBack(periodStarts('week', now).current, DETAIL_WEEKS);

    const [
      state,
      dates,
      lokum,
      baseline,
      lastReading,
      lastExercise,
      weekRows,
      typeRows,
      recent,
      assignments,
    ] = await Promise.all([
      loadJourneyState(prisma, student.id, gradeBandOf(student.grade)),
      loadReadingDates(prisma, student.id),
      lokumBalance(prisma, student.id),
      latestBaseline(prisma, student.id),
      prisma.readingSession.findFirst({
        where: { userId: student.id },
        orderBy: { startedAt: 'desc' },
        select: { startedAt: true, endedAt: true },
      }),
      prisma.exerciseSession.findFirst({
        where: { userId: student.id },
        orderBy: { startedAt: 'desc' },
        select: { startedAt: true, finishedAt: true },
      }),
      prisma.$queryRaw<WeekRow[]>`
        SELECT week_start::text AS week_start, read_minutes::float8 AS read_minutes, reading_count,
          median_wpm::float8 AS median_wpm, comprehension::float8 AS comprehension, rushed_count
        FROM v_student_weekly
        WHERE username = ${student.username} AND week_start = ANY(${weekStarts}::date[])`,
      prisma.$queryRaw<TypeRow[]>`
        SELECT question_type, sum(questions_answered)::integer AS answered,
          sum(first_try_correct)::integer AS first_try_correct
        FROM v_reading_results_by_type
        WHERE username = ${student.username} AND NOT is_placement
        GROUP BY question_type
        ORDER BY question_type`,
      // Son biten okumalar (seviye belirleme hariç); kitaplık okumasında anlama boştur.
      prisma.readingMetric.findMany({
        where: { readingSession: { userId: student.id, text: { placementText: { is: null } } } },
        orderBy: { readingSession: { startedAt: 'desc' } },
        take: RECENT_READINGS,
        select: {
          wordsPerMinute: true,
          comprehension: true,
          rushed: true,
          readingSession: { select: { startedAt: true, text: { select: { title: true } } } },
        },
      }),
      prisma.assignment.findMany({
        where: { classId: id, deletedAt: null },
        orderBy: [{ dueOn: 'desc' }, { createdAt: 'desc' }],
        select: assignmentSelect,
      }),
    ]);

    const progress = await loadProgressRows(prisma, {
      assignmentIds: assignments.map((assignment) => assignment.id),
      userId: student.id,
    });
    const byWeek = new Map(weekRows.map((row) => [row.week_start, row]));
    const activity = [
      lastReading ? (lastReading.endedAt ?? lastReading.startedAt) : null,
      lastExercise ? (lastExercise.finishedAt ?? lastExercise.startedAt) : null,
    ].filter((date): date is Date => date !== null);
    const lastActivity = activity.sort((a, b) => b.getTime() - a.getTime())[0] ?? null;

    return {
      student: {
        id: student.id,
        name: student.name,
        grade: student.grade,
        level: state.level,
        city: toApiCity(state.currentCity),
        streak: streakFrom(dates, now).streak,
        lokum,
        joinedAt: member.joinedAt.toISOString(),
        lastActivityAt: lastActivity?.toISOString() ?? null,
      },
      baseline,
      weeks: weekStarts.map((start) => {
        const row = byWeek.get(start);
        return {
          start,
          readMinutes: row?.read_minutes ?? 0,
          readingCount: row?.reading_count ?? 0,
          medianWpm: row?.median_wpm ?? null,
          comprehension: row?.comprehension ?? null,
          rushedCount: row?.rushed_count ?? 0,
        };
      }),
      questionTypes: typeRows.map(toTypeResult),
      recentReadings: recent.map((reading) => ({
        title: reading.readingSession.text.title,
        startedAt: reading.readingSession.startedAt.toISOString(),
        wordsPerMinute: reading.wordsPerMinute,
        comprehension: reading.comprehension,
        rushed: reading.rushed,
      })),
      // Yalnızca öğrenciye düşen (hedeflendiği) ödevler.
      assignments: assignments.flatMap((assignment) => {
        const rows = progress.filter((row) => row.assignmentId === assignment.id);
        if (rows.length === 0) return [];
        return [{ ...toApiAssignment(assignment), ...studentProgress(assignment, rows) }];
      }),
    };
  });

  /** Ödev verilebilecek hikâyeler, yolculuk sırasıyla; sandıklar yok. */
  app.get('/teacher/lessons', async (request) => {
    requireTeacher(request);
    const lessons = await prisma.lesson.findMany({
      where: { kind: LessonKind.STORY },
      select: {
        id: true,
        city: true,
        position: true,
        title: true,
        summary: true,
        texts: { select: { gradeBand: true } },
      },
    });
    return {
      lessons: lessons.sort(compareLessons).map((lesson) => ({
        id: lesson.id,
        city: toApiCity(lesson.city),
        position: lesson.position,
        title: lesson.title,
        summary: lesson.summary,
        gradeBands: lesson.texts.map((text) => text.gradeBand).sort(),
      })),
    };
  });
}
