import { describe, expect, it } from 'vitest';

import { createPrismaClient } from '../src/db.js';
import { startOfDayInTimeZone } from '../src/lib/time.js';
import {
  bearer,
  completeLessonsDirectly,
  loginTeacher,
  registerUser,
  useTestContext,
} from './helpers.js';
import { getTestDatabaseUrl } from './test-db.js';

/** Veritabanının SQL araçlarından okunabilirliği: açıklamalar ve rapor görünümleri. */
const ctx = useTestContext();

const TABLES = [
  'users',
  'auth_sessions',
  'texts',
  'reading_sessions',
  'lessons',
  'questions',
  'glossary_entries',
  'question_attempts',
  'lesson_completions',
  'lokum_entries',
  'lesson_texts',
  'reading_metrics',
  'placement_texts',
  'user_baselines',
  'exercise_items',
  'exercise_sessions',
  'classes',
  'class_members',
  'assignments',
  'assignment_lessons',
  'assignment_targets',
  'ai_requests',
  'ai_batches',
  'ai_batch_items',
];
const VIEWS = [
  'v_user_summary',
  'v_daily_reading',
  'v_reading_history',
  'v_user_journey',
  'v_reading_metrics',
  'v_reading_results_by_type',
  'v_student_daily',
  'v_student_weekly',
  'v_student_monthly',
  'v_exercise_sessions',
  'v_assignment_progress',
  'v_ai_cost_monthly',
];
const DAY = 24 * 60 * 60 * 1000;

describe('saat dilimi', () => {
  it('veritabanının varsayılan saat dilimi UTC olmasa da zamanlar kaymaz', async () => {
    const databaseName = new URL(getTestDatabaseUrl()).pathname.slice(1);
    await ctx.prisma.$executeRawUnsafe(
      `ALTER DATABASE "${databaseName}" SET timezone TO 'Europe/Istanbul'`,
    );
    // Ayar yalnızca yeni bağlantılarda geçerli olur.
    const client = createPrismaClient(getTestDatabaseUrl());
    try {
      const [row] = await client.$queryRaw<{ timezone: string; now: Date }[]>`
        SELECT current_setting('TimeZone') AS timezone, now() AS now`;
      expect(row?.timezone).toBe('UTC');
      expect(Math.abs((row?.now.getTime() ?? 0) - Date.now())).toBeLessThan(5000);
    } finally {
      await client.$disconnect();
      await ctx.prisma.$executeRawUnsafe(`ALTER DATABASE "${databaseName}" RESET timezone`);
    }
  });
});

describe('veritabanı şeması', () => {
  it('her tablo ve kolonun açıklaması (COMMENT) vardır', async () => {
    const missing = await ctx.prisma.$queryRaw<{ name: string }[]>`
      SELECT c.relname AS name
      FROM pg_class c
      WHERE c.relname = ANY(${TABLES}) AND obj_description(c.oid, 'pg_class') IS NULL
      UNION ALL
      SELECT table_name || '.' || column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = ANY(${TABLES})
        AND col_description(format('%I', table_name)::regclass, ordinal_position) IS NULL`;
    expect(missing).toEqual([]);
  });

  it("görünümlerde şifre veya token hash'i yoktur", async () => {
    const columns = await ctx.prisma.$queryRaw<{ table_name: string; column_name: string }[]>`
      SELECT table_name, column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = ANY(${VIEWS})`;

    expect(new Set(columns.map((column) => column.table_name))).toEqual(new Set(VIEWS));
    // Token sayıları (ör. v_ai_cost_monthly.input_tokens) gizli değildir.
    const secret = (name: string) => /hash|token|password/i.test(name) && !/_tokens$/.test(name);
    expect(columns.filter((column) => secret(column.column_name))).toEqual([]);
  });

  it('görünümler okuma verisini özetler', async () => {
    const { token, user } = await registerUser(ctx.app, { username: 'ayse' });
    await completeLessonsDirectly(ctx.prisma, user.id, 22);
    const start = await ctx.app.inject({
      method: 'POST',
      url: '/reading-sessions',
      headers: bearer(token),
      payload: { textId: 'kayip-anahtar' },
    });
    const { id } = start.json<{ id: string }>();
    await ctx.prisma.readingSession.update({
      where: { id },
      data: { startedAt: new Date(Date.now() - 10 * 60 * 1000) },
    });
    await ctx.app.inject({
      method: 'PATCH',
      url: `/reading-sessions/${id}`,
      headers: bearer(token),
      payload: { progress: 0.5, durationSeconds: 330, completed: false },
    });

    const [summary] = await ctx.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT username, total_reading_minutes::float AS minutes, completed_text_count::int AS completed
      FROM v_user_summary`;
    expect(summary).toEqual({ username: 'ayse', minutes: 5.5, completed: 0 });

    const [daily] = await ctx.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT username, read_minutes, daily_goal_minutes, goal_reached FROM v_daily_reading`;
    expect(daily).toEqual({
      username: 'ayse',
      read_minutes: 5,
      daily_goal_minutes: 10,
      goal_reached: false,
    });

    const [history] = await ctx.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT text_title, level_name, progress_percent, completed FROM v_reading_history`;
    expect(history).toEqual({
      text_title: 'Kayıp Anahtar',
      level_name: 'Orta',
      progress_percent: 50,
      completed: false,
    });
  });

  it('v_user_journey seviye, şehir, lokum ve seriyi kodla aynı kuralla türetir', async () => {
    const { user } = await registerUser(ctx.app, { username: 'ayse' });
    await completeLessonsDirectly(ctx.prisma, user.id, 11);
    await ctx.prisma.lokumEntry.createMany({
      data: [
        { userId: user.id, amount: 20, reason: 'LESSON' },
        { userId: user.id, amount: 50, reason: 'LEVEL_UP', level: 2 },
      ],
    });
    // Dün ve evvelsi gün biten okumalar: bugün okunmadığı için seri dünden sayılır → 2.
    const today = startOfDayInTimeZone(new Date()).getTime();
    for (const daysAgo of [1, 2]) {
      const endedAt = new Date(today - daysAgo * DAY + 12 * 60 * 60 * 1000);
      await ctx.prisma.readingSession.create({
        data: {
          userId: user.id,
          textId: 'minik-serce',
          startedAt: new Date(endedAt.getTime() - 60_000),
          endedAt,
          durationSeconds: 60,
          progress: 1,
          completed: true,
        },
      });
    }

    const [row] = await ctx.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT username, completed_lesson_count AS completed, level, current_city,
             lokum_balance AS lokum, current_streak AS streak
      FROM v_user_journey`;
    expect(row).toEqual({
      username: 'ayse',
      completed: 11,
      level: 6,
      current_city: 'İzmir',
      lokum: 70,
      streak: 2,
    });
  });

  it('öğretmenler v_user_summary ve v_user_journey görünümlerinde yer almaz (Ö1)', async () => {
    await registerUser(ctx.app, { username: 'ayse' });
    await loginTeacher(ctx, { username: 'ogretmen' });
    const summary = await ctx.prisma.$queryRaw<
      { username: string }[]
    >`SELECT username FROM v_user_summary`;
    const journey = await ctx.prisma.$queryRaw<
      { username: string }[]
    >`SELECT username FROM v_user_journey`;
    expect(summary.map((row) => row.username)).toEqual(['ayse']);
    expect(journey.map((row) => row.username)).toEqual(['ayse']);
  });
});

describe('egzersizler (görünümler)', () => {
  it('günlük okumaya ve seriye sayılır; öğrenci özetlerine girmez', async () => {
    const { user } = await registerUser(ctx.app, { username: 'ayse' });
    const now = Date.now();
    const today = startOfDayInTimeZone(new Date(now)).getTime();
    // Dün biten bir okuma ve bugün biten bir egzersiz: seri 2.
    const yesterday = new Date(today - DAY + 12 * 60 * 60 * 1000);
    await ctx.prisma.readingSession.create({
      data: {
        userId: user.id,
        textId: 'vapurda-simit',
        startedAt: new Date(yesterday.getTime() - 60_000),
        endedAt: yesterday,
        durationSeconds: 60,
        progress: 1,
        completed: true,
      },
    });
    const startedAt = new Date(Math.max(today, now - 6 * 60 * 1000));
    await ctx.prisma.exerciseSession.create({
      data: {
        userId: user.id,
        itemId: 'e1-g2-istanbul-01-vapurda-simit',
        paramsUsed: { repeatCount: 3, goalPercent: 15 },
        startedAt,
        finishedAt: new Date(startedAt.getTime() + 5 * 60 * 1000),
        durationSeconds: 300,
        wpmFirst: 80,
        wpmLast: 92,
        comprehension: 1,
        score: 15,
      },
    });

    const [daily] = await ctx.prisma.$queryRaw<{ read_minutes: number }[]>`
      SELECT read_minutes FROM v_daily_reading
      WHERE reading_date = (now() AT TIME ZONE 'Europe/Istanbul')::date`;
    expect(daily).toEqual({ read_minutes: 5 });

    const [journey] = await ctx.prisma.$queryRaw<{ current_streak: number }[]>`
      SELECT current_streak FROM v_user_journey`;
    expect(journey).toEqual({ current_streak: 2 });

    const students = await ctx.prisma.$queryRaw<unknown[]>`SELECT * FROM v_student_daily`;
    expect(students).toEqual([]);

    const [exercise] = await ctx.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT username, exercise_type::text AS type, text_title, wpm_first, comprehension, lokum
      FROM v_exercise_sessions`;
    expect(exercise).toEqual({
      username: 'ayse',
      type: 'TEKRARLI_OKUMA',
      text_title: 'Vapurda Simit',
      wpm_first: 80,
      comprehension: 1,
      lokum: 0,
    });
  });
});
