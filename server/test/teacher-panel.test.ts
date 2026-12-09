import { describe, expect, it } from 'vitest';

import { seedLessonRows, seedPlacementRows } from '../prisma/seed-data/index.js';
import type { QuestionType } from '../src/generated/prisma/enums.js';
import {
  bearer,
  insertReading,
  loginTeacher,
  registerUser,
  storyAt,
  useTestContext,
} from './helpers.js';

const ctx = useTestContext();
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

function get(token: string, url: string) {
  return ctx.app.inject({ method: 'GET', url, headers: bearer(token) });
}

async function setupClass(studentNames: string[]) {
  const teacher = await loginTeacher(ctx);
  const created = await ctx.app.inject({
    method: 'POST',
    url: '/teacher/classes',
    headers: bearer(teacher.token),
    payload: { name: '4-A Okuma' },
  });
  const classId = created.json<{ class: { id: string } }>().class.id;
  const students: { id: string; name: string }[] = [];
  for (const name of studentNames) {
    const username = name.toLowerCase().replace('ş', 's').replace('ç', 'c');
    const { user } = await registerUser(ctx.app, { username, name });
    await ctx.prisma.classMember.create({ data: { classId, userId: user.id } });
    students.push({ id: user.id, name });
  }
  return { teacher: teacher.token, classId, students };
}

/** Okumaya, verilen türden `count` farklı soru için ilk cevabı `correct` olan cevaplar ekler. */
async function addAttempts(
  userId: string,
  readingSessionId: string,
  type: QuestionType,
  answers: boolean[],
) {
  const questions = await ctx.prisma.question.findMany({
    where: { type },
    orderBy: { id: 'asc' },
    take: answers.length,
    select: { id: true, correctIndex: true },
  });
  expect(questions).toHaveLength(answers.length);
  await ctx.prisma.questionAttempt.createMany({
    data: questions.map((question, index) => ({
      userId,
      questionId: question.id,
      readingSessionId,
      choiceIndex: question.correctIndex,
      correct: answers[index]!,
    })),
  });
}

describe('GET /teacher/classes/:id/summary', () => {
  it('bilinen küçük veride sayılar, zayıf türler, girmeyenler ve önceki hafta', async () => {
    const { teacher, classId, students } = await setupClass(['Ayşe', 'Burak', 'Cem', 'Deniz']);
    const [ayse, burak, cem, deniz] = students;
    const text = storyAt('istanbul', 1).textId;
    const otherText = storyAt('istanbul', 2).textId;
    const now = Date.now() - MINUTE;

    // Bu hafta: Ayşe iki okuma (100 ve 120 k/dk; 3/3 ve 2/3 → anlama 0,83), Burak bir acele okuma
    // (80 k/dk, 1/3). Deniz yalnızca egzersiz bitirdi. Cem hiç girmedi.
    const ayse1 = await insertReading(ctx.prisma, {
      userId: ayse!.id,
      textId: text,
      startedAt: new Date(now),
      wpm: 100,
      questions: { total: 3, firstTryCorrect: 3 },
    });
    await insertReading(ctx.prisma, {
      userId: ayse!.id,
      textId: otherText,
      startedAt: new Date(now),
      wpm: 120,
      questions: { total: 3, firstTryCorrect: 2 },
    });
    await insertReading(ctx.prisma, {
      userId: burak!.id,
      textId: text,
      startedAt: new Date(now),
      wpm: 80,
      questions: { total: 3, firstTryCorrect: 1 },
      rushed: true,
    });
    await ctx.prisma.exerciseSession.create({
      data: {
        userId: deniz!.id,
        itemId: (await ctx.prisma.exerciseItem.findFirstOrThrow()).id,
        paramsUsed: {},
        startedAt: new Date(now - 5 * MINUTE),
        finishedAt: new Date(now),
        durationSeconds: 300,
      },
    });
    // Geçen hafta: yalnızca Ayşe, 90 k/dk, 3/3.
    await insertReading(ctx.prisma, {
      userId: ayse!.id,
      textId: text,
      startedAt: new Date(now - 7 * DAY),
      wpm: 90,
      questions: { total: 3, firstTryCorrect: 3 },
    });

    // Soru türleri: BILGI 5 cevap (2 doğru) ve DUYGU_KARAKTER 5 cevap (5 doğru) listede;
    // NEDEN_SONUC 4 cevapla eşiğin altında. Seviye belirleme okumasındaki cevaplar sayılmaz.
    await addAttempts(ayse!.id, ayse1, 'BILGI', [true, true, false, false, false]);
    await addAttempts(ayse!.id, ayse1, 'DUYGU_KARAKTER', [true, true, true, true, true]);
    await addAttempts(ayse!.id, ayse1, 'NEDEN_SONUC', [false, false, false, false]);
    const placement = await insertReading(ctx.prisma, {
      userId: burak!.id,
      textId: seedPlacementRows[0]!.textId,
      startedAt: new Date(now),
      wpm: 300,
      questions: { total: 3, firstTryCorrect: 0 },
    });
    await addAttempts(burak!.id, placement, 'SOZCUK_ANLAMI', [false, false, false, false, false]);

    const response = await get(teacher, `/teacher/classes/${classId}/summary`);
    expect(response.statusCode, response.body).toBe(200);
    const body = response.json();
    expect(body.period).toBe('week');
    expect(body.memberCount).toBe(4);
    expect(body.current).toMatchObject({
      activeCount: 3, // Ayşe ve Burak (okuma), Deniz (egzersiz)
      textsRead: 3, // seviye belirleme metni sayılmaz
      medianWpm: 95, // öğrenci ortancaları 110 ve 80
      comprehension: 0.58, // (0,83 + 0,33) / 2
      rushedCount: 1,
      inactiveCount: 1,
      inactive: [{ id: cem!.id, name: 'Cem' }],
    });
    expect(body.current.weakestTypes).toEqual([
      { type: 'BILGI', label: 'Bilgi', answered: 5, firstTryCorrect: 2, rate: 0.4 },
      {
        type: 'DUYGU_KARAKTER',
        label: 'Duygu ve karakter',
        answered: 5,
        firstTryCorrect: 5,
        rate: 1,
      },
    ]);
    expect(body.previous).toMatchObject({
      activeCount: 1,
      textsRead: 1,
      medianWpm: 90,
      comprehension: 1,
      rushedCount: 0,
      inactiveCount: 3,
    });
    expect(body.previous).not.toHaveProperty('inactive');
    expect(body.previous).not.toHaveProperty('students');

    // Öğrenciler listesi: dönem satırları; okuması olmayanda değerler boş, egzersiz son etkinliktir.
    expect(body.current.students).toEqual([
      {
        id: ayse!.id,
        name: 'Ayşe',
        lastActivityAt: expect.any(String),
        medianWpm: 110,
        comprehension: 0.83,
        rushedCount: 0,
      },
      {
        id: burak!.id,
        name: 'Burak',
        lastActivityAt: expect.any(String),
        medianWpm: 80,
        comprehension: 0.33,
        rushedCount: 1,
      },
      {
        id: cem!.id,
        name: 'Cem',
        lastActivityAt: null,
        medianWpm: null,
        comprehension: null,
        rushedCount: 0,
      },
      {
        id: deniz!.id,
        name: 'Deniz',
        lastActivityAt: new Date(now).toISOString(),
        medianWpm: null,
        comprehension: null,
        rushedCount: 0,
      },
    ]);
  });

  it('sınıftan çıkarılan öğrenci Öğrenciler listesinde yok', async () => {
    const { teacher, classId, students } = await setupClass(['Ayşe', 'Burak']);
    await ctx.app.inject({
      method: 'DELETE',
      url: `/teacher/classes/${classId}/members/${students[0]!.id}`,
      headers: bearer(teacher),
    });
    const body = (await get(teacher, `/teacher/classes/${classId}/summary?period=month`)).json();
    expect(body.period).toBe('month');
    expect(body.current.students.map((s: { id: string }) => s.id)).toEqual([students[1]!.id]);
  });

  it('başka öğretmenin sınıfı 404', async () => {
    const { classId } = await setupClass([]);
    const other = await loginTeacher(ctx, { username: 'baska' });
    expect((await get(other.token, `/teacher/classes/${classId}/summary`)).statusCode).toBe(404);
  });
});

describe('GET /teacher/classes/:id/students/:userId', () => {
  it('yeni öğrenci: 8 boş hafta (null), seviye belirleme yok, okuma yok', async () => {
    const { teacher, classId, students } = await setupClass(['Ayşe']);
    const response = await get(teacher, `/teacher/classes/${classId}/students/${students[0]!.id}`);
    expect(response.statusCode, response.body).toBe(200);
    const body = response.json();
    expect(body.student).toMatchObject({
      id: students[0]!.id,
      name: 'Ayşe',
      grade: 3,
      level: 1,
      city: 'istanbul',
      streak: 0,
      lokum: 0,
      lastActivityAt: null,
    });
    expect(body.baseline).toBeNull();
    expect(body.weeks).toHaveLength(8);
    for (const week of body.weeks) {
      expect(week).toMatchObject({ readMinutes: 0, medianWpm: null, comprehension: null });
    }
    expect(body.weeks.map((week: { start: string }) => week.start)).toEqual(
      [...body.weeks.map((week: { start: string }) => week.start)].sort(),
    );
    expect(body.questionTypes).toEqual([]);
    expect(body.recentReadings).toEqual([]);
    expect(body.assignments).toEqual([]);
  });

  it('haftalar, soru türleri ve son okumalar; seviye belirleme hariç', async () => {
    const { teacher, classId, students } = await setupClass(['Ayşe']);
    const ayse = students[0]!;
    const reading = await insertReading(ctx.prisma, {
      userId: ayse.id,
      textId: storyAt('istanbul', 1).textId,
      startedAt: new Date(Date.now() - 14 * DAY),
      wpm: 88,
      questions: { total: 3, firstTryCorrect: 2 },
    });
    await addAttempts(ayse.id, reading, 'ANA_FIKIR', [true, false]);
    await insertReading(ctx.prisma, {
      userId: ayse.id,
      textId: seedPlacementRows[0]!.textId,
      startedAt: new Date(Date.now() - MINUTE),
      wpm: 70,
      questions: { total: 3, firstTryCorrect: 3 },
    });

    const body = (await get(teacher, `/teacher/classes/${classId}/students/${ayse.id}`)).json();
    expect(
      body.weeks.filter((week: { medianWpm: number | null }) => week.medianWpm !== null),
    ).toEqual([expect.objectContaining({ medianWpm: 88, comprehension: 0.67, readingCount: 1 })]);
    expect(body.questionTypes).toEqual([
      { type: 'ANA_FIKIR', label: 'Ana fikir', answered: 2, firstTryCorrect: 1, rate: 0.5 },
    ]);
    expect(body.recentReadings).toEqual([
      expect.objectContaining({ wordsPerMinute: 88, comprehension: 0.67, rushed: false }),
    ]);
    expect(body.student.lastActivityAt).not.toBeNull();
  });

  it('başka öğretmen, başka sınıfın öğrencisi ve çıkarılan öğrenci 404', async () => {
    const { teacher, classId, students } = await setupClass(['Ayşe']);
    const url = `/teacher/classes/${classId}/students/${students[0]!.id}`;
    const other = await loginTeacher(ctx, { username: 'baska' });
    expect((await get(other.token, url)).statusCode).toBe(404);

    const { user: outsider } = await registerUser(ctx.app, { username: 'disaridan' });
    expect(
      (await get(teacher, `/teacher/classes/${classId}/students/${outsider.id}`)).statusCode,
    ).toBe(404);

    await ctx.app.inject({
      method: 'DELETE',
      url: `/teacher/classes/${classId}/members/${students[0]!.id}`,
      headers: bearer(teacher),
    });
    expect((await get(teacher, url)).statusCode).toBe(404);
  });
});

describe('GET /teacher/lessons', () => {
  it('hikâyeler yolculuk sırasıyla ve grup metinleriyle; sandık yok', async () => {
    const { token } = await loginTeacher(ctx);
    const response = await get(token, '/teacher/lessons');
    expect(response.statusCode).toBe(200);
    const { lessons } = response.json();
    const stories = seedLessonRows.filter((lesson) => lesson.kind === 'STORY');
    expect(lessons.map((lesson: { id: string }) => lesson.id)).toEqual(stories.map((s) => s.id));
    expect(lessons[0]).toMatchObject({ city: 'istanbul', position: 1 });
    expect(lessons[0].gradeBands).toContain('G2');
    expect(lessons[0].summary).toEqual(expect.any(String));
  });
});
