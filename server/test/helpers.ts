import 'dotenv/config';

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach } from 'vitest';

import {
  seedExerciseItemRows,
  seedGlossaryRows,
  seedLessonRows,
  seedLessonTextRows,
  seedPlacementQuestionRows,
  seedPlacementRows,
  seedPlacementTexts,
  seedQuestionRows,
  seedTexts,
} from '../prisma/seed-data/index.js';
import { buildApp } from '../src/app.js';
import { GradeBand, LessonKind } from '../src/generated/prisma/enums.js';
import { toApiCity, type ApiCityId } from '../src/lib/city.js';
import { loadConfig } from '../src/config.js';
import { createPrismaClient, type PrismaClient } from '../src/db.js';
import { periodStarts } from '../src/lib/periods.js';
import { createTeacher } from '../src/modules/teacher/create-teacher.js';
import { getTestDatabaseUrl } from './test-db.js';

export type TestContext = {
  app: FastifyInstance;
  prisma: PrismaClient;
};

/**
 * Her test dosyası için uygulama kurar; her testten önce veritabanını temizleyip içeriği (metinler,
 * dersler, sorular, kelime anlamları) yükler. Rate limit sayaçları bellekte olduğundan her test
 * yeni bir uygulama örneği kullanır.
 */
export function useTestContext(): TestContext {
  const databaseUrl = getTestDatabaseUrl();
  const prisma = createPrismaClient(databaseUrl);
  const config = loadConfig({
    ...process.env,
    DATABASE_URL: databaseUrl,
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
  });
  const context = { prisma } as TestContext;

  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE lokum_entries, lesson_completions, question_attempts, glossary_entries, ' +
        'questions, lessons, reading_sessions, exercise_sessions, exercise_items, auth_sessions, ' +
        'users, texts, ai_requests, ai_batch_items, ai_batches CASCADE',
    );
    await prisma.text.createMany({ data: [...seedTexts, ...seedPlacementTexts] });
    await prisma.lesson.createMany({ data: seedLessonRows });
    await prisma.lessonText.createMany({ data: seedLessonTextRows });
    await prisma.placementText.createMany({ data: seedPlacementRows });
    await prisma.question.createMany({ data: [...seedQuestionRows, ...seedPlacementQuestionRows] });
    await prisma.glossaryEntry.createMany({ data: seedGlossaryRows });
    await prisma.exerciseItem.createMany({ data: seedExerciseItemRows });
    await context.app?.close();
    context.app = await buildApp({ config, prisma, logger: false });
  });

  afterAll(async () => {
    await context.app?.close();
    await prisma.$disconnect();
  });

  return context;
}

export type RegisterInput = {
  username?: string;
  password?: string;
  name?: string;
  grade?: number;
};

export async function registerUser(app: FastifyInstance, input: RegisterInput = {}) {
  const payload = { username: 'ayse', password: '1234', name: 'Ayşe', grade: 3, ...input };
  const response = await app.inject({ method: 'POST', url: '/auth/register', payload });
  if (response.statusCode !== 201) {
    throw new Error(`Kayıt başarısız: ${response.statusCode} ${response.body}`);
  }
  return response.json<{ token: string; user: { id: string; username: string } }>();
}

/** Öğretmen hesabı açar (CLI ile aynı yol) ve giriş yapar. */
export async function loginTeacher(
  { app, prisma }: TestContext,
  input: { username?: string; name?: string } = {},
) {
  const username = input.username ?? 'ogretmen';
  const password = 'ogretmen123';
  await createTeacher(prisma, { username, name: input.name ?? 'Ayten Öğretmen', password });
  const response = await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { username, password },
  });
  if (response.statusCode !== 200) {
    throw new Error(`Öğretmen girişi başarısız: ${response.statusCode} ${response.body}`);
  }
  return response.json<{ token: string; user: { id: string; username: string; role: string } }>();
}

export function bearer(token: string) {
  return { authorization: `Bearer ${token}` };
}

/**
 * Yolculuktaki bir hikâye dersi ve G2 metni (içerikten bağımsız test yazmak için). Ders kimliği ile
 * metin kimliği farklıdır: `istanbul-03-minik-serce` / `minik-serce`.
 */
export function storyAt(city: ApiCityId, position: number) {
  const lesson = seedLessonRows.find(
    (row) => toApiCity(row.city) === city && row.position === position,
  );
  const text = seedLessonTextRows.find(
    (row) => row.lessonId === lesson?.id && row.gradeBand === GradeBand.G2,
  );
  if (!lesson || !text) throw new Error(`${city} ${position}. ders bir hikâye değil`);
  return { id: lesson.id, textId: text.textId, title: lesson.title };
}

/**
 * Yolculuk sırasıyla ilk `count` dersi doğrudan veritabanında bitirilmiş yapar (3 yıldız, lokum
 * yazılmaz). Testlerde kullanıcıyı yolculuğun ileri bir noktasına taşımak içindir.
 */
export async function completeLessonsDirectly(prisma: PrismaClient, userId: string, count: number) {
  await prisma.lessonCompletion.createMany({
    data: seedLessonRows.slice(0, count).map((lesson) => ({
      userId,
      lessonId: lesson.id,
      stars: lesson.kind === LessonKind.STORY ? 3 : null,
      bestStars: lesson.kind === LessonKind.STORY ? 3 : null,
    })),
  });
}

/** Bugünden (Türkiye günü) `offset` gün sonrası, "YYYY-MM-DD" (geçmiş için negatif). */
export function dayFromToday(offset: number): string {
  const today = Date.parse(`${periodStarts('day', new Date()).current}T00:00:00Z`);
  return new Date(today + offset * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Doğrudan veritabanına bir okuma ve ölçümü yazar (API'den bağımsız, bilinen veriyle test için).
 * `questions` verilmezse kitaplık okuması gibi anlamasızdır; `completed: false` ise ölçüm yazılmaz.
 */
export async function insertReading(
  prisma: PrismaClient,
  input: {
    userId: string;
    textId: string;
    startedAt: Date;
    wpm?: number;
    questions?: { total: number; firstTryCorrect: number };
    rushed?: boolean;
    completed?: boolean;
  },
) {
  const wordCount = 120;
  const wpm = input.wpm ?? 100;
  const durationSeconds = Math.round((wordCount * 60) / wpm);
  const completed = input.completed ?? true;
  const session = await prisma.readingSession.create({
    data: {
      userId: input.userId,
      textId: input.textId,
      startedAt: input.startedAt,
      endedAt: new Date(input.startedAt.getTime() + durationSeconds * 1000),
      durationSeconds,
      progress: completed ? 1 : 0.5,
      completed,
    },
    select: { id: true },
  });
  if (completed) {
    const q = input.questions;
    await prisma.readingMetric.create({
      data: {
        readingSessionId: session.id,
        gradeBand: GradeBand.G2,
        wordCount,
        durationSeconds,
        wordsPerMinute: wpm,
        questionsTotal: q?.total ?? null,
        firstTryCorrect: q?.firstTryCorrect ?? null,
        comprehension: q ? Math.round((q.firstTryCorrect / q.total) * 100) / 100 : null,
        rushed: input.rushed ?? false,
      },
    });
  }
  return session.id;
}
