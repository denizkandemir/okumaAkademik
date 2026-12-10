import { describe, expect, it } from 'vitest';

import { seedLessonRows } from '../prisma/seed-data/index.js';
import { studentAssignmentStatus } from '../src/modules/assignments/assignment-progress.js';
import {
  bearer,
  completeLessonsDirectly,
  dayFromToday,
  insertReading,
  loginTeacher,
  registerUser,
  storyAt,
  useTestContext,
} from './helpers.js';

const ctx = useTestContext();
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

const STORY_A = storyAt('istanbul', 3);
const STORY_B = storyAt('istanbul', 4);
const CHEST = seedLessonRows.find((lesson) => lesson.kind === 'CHEST')!.id;

function call(
  token: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  payload?: object,
) {
  return ctx.app.inject({ method, url, headers: bearer(token), payload });
}

/** Öğretmen, sınıfı ve doğrudan üye yapılan öğrenciler. */
async function setupClass(studentNames: string[] = ['ayse', 'ali'], teacherUsername = 'ogretmen') {
  const teacher = await loginTeacher(ctx, { username: teacherUsername });
  const created = await call(teacher.token, 'POST', '/teacher/classes', { name: '4-A Okuma' });
  const classId = created.json<{ class: { id: string } }>().class.id;
  const students: { token: string; id: string; username: string }[] = [];
  for (const username of studentNames) {
    const { token, user } = await registerUser(ctx.app, { username, name: username });
    await ctx.prisma.classMember.create({ data: { classId, userId: user.id } });
    students.push({ token, id: user.id, username });
  }
  return { teacher: teacher.token, classId, students };
}

type CreatedAssignment = {
  id: string;
  studentCount: number;
  wholeClass: boolean;
  counts: { done: number; started: number; notStarted: number };
  comprehension: number | null;
};

async function createAssignment(token: string, classId: string, payload: object = {}) {
  const response = await call(token, 'POST', `/teacher/classes/${classId}/assignments`, {
    startsOn: dayFromToday(0),
    dueOn: dayFromToday(7),
    lessonIds: [STORY_A.id, STORY_B.id],
    ...payload,
  });
  expect(response.statusCode, response.body).toBe(201);
  return response.json<{ assignment: CreatedAssignment }>().assignment;
}

async function detail(token: string, id: string) {
  const response = await call(token, 'GET', `/teacher/assignments/${id}`);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<{
    assignment: CreatedAssignment;
    students: {
      id: string;
      status: string;
      late: boolean;
      comprehension: number | null;
      lessons: { id: string; status: string; late: boolean; comprehension: number | null }[];
    }[];
  }>();
}

describe('studentAssignmentStatus', () => {
  it('hepsi bittiyse DONE, biri bile başladıysa STARTED, hiç yoksa NOT_STARTED', () => {
    expect(studentAssignmentStatus(['DONE', 'DONE'])).toBe('DONE');
    expect(studentAssignmentStatus(['DONE', 'NOT_STARTED'])).toBe('STARTED');
    expect(studentAssignmentStatus(['STARTED', 'NOT_STARTED'])).toBe('STARTED');
    expect(studentAssignmentStatus(['NOT_STARTED', 'NOT_STARTED'])).toBe('NOT_STARTED');
    expect(studentAssignmentStatus([])).toBe('NOT_STARTED');
  });
});

describe('ödev doğrulama', () => {
  it('tarihleri, 1-5 hikâyeyi, sandığı ve hedeflerin üyeliğini denetler', async () => {
    const { teacher, classId } = await setupClass(['ayse']);
    const { user: outsider } = await registerUser(ctx.app, { username: 'disaridan' });
    const base = {
      startsOn: dayFromToday(0),
      dueOn: dayFromToday(7),
      lessonIds: [STORY_A.id],
    };
    const url = `/teacher/classes/${classId}/assignments`;
    const cases: [object, string][] = [
      [{ startsOn: '2026-13-01' }, 'startsOn'],
      [{ dueOn: '09.12.2026' }, 'dueOn'],
      [{ startsOn: dayFromToday(3), dueOn: dayFromToday(2) }, 'dueOn'],
      [{ lessonIds: [] }, 'lessonIds'],
      [
        {
          lessonIds: [1, 2, 3, 4, 6, 7].map((position) => storyAt('istanbul', position).id),
        },
        'lessonIds',
      ],
      [{ lessonIds: [STORY_A.id, STORY_A.id] }, 'lessonIds'],
      [{ lessonIds: [CHEST] }, 'lessonIds'],
      [{ lessonIds: ['yok-boyle-ders'] }, 'lessonIds'],
      [{ studentIds: [] }, 'studentIds'],
      [{ studentIds: [outsider.id] }, 'studentIds'],
      [{ title: 'x'.repeat(61) }, 'title'],
      [{ note: 'x'.repeat(201) }, 'note'],
    ];
    for (const [change, field] of cases) {
      const response = await call(teacher, 'POST', url, { ...base, ...change });
      expect(response.statusCode, JSON.stringify(change)).toBe(400);
      expect(response.json().fieldErrors, JSON.stringify(change)).toHaveProperty(field);
    }
    expect(await ctx.prisma.assignment.count()).toBe(0);

    // 5 hikâye ve boş başlık (yok sayılır) kabul edilir.
    const ok = await call(teacher, 'POST', url, {
      ...base,
      title: '  ',
      lessonIds: [1, 2, 3, 4, 6].map((position) => storyAt('istanbul', position).id),
    });
    expect(ok.statusCode).toBe(201);
    expect(ok.json().assignment).toMatchObject({ title: null, wholeClass: true });
  });

  it('PATCH yalnızca başlık, not ve bitişi değiştirir; bitiş başlangıçtan önce olamaz', async () => {
    const { teacher, classId } = await setupClass(['ayse']);
    const created = await createAssignment(teacher, classId, { title: 'İlk', note: 'Not' });

    const bad = await call(teacher, 'PATCH', `/teacher/assignments/${created.id}`, {
      dueOn: dayFromToday(-1),
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().fieldErrors).toHaveProperty('dueOn');

    const ok = await call(teacher, 'PATCH', `/teacher/assignments/${created.id}`, {
      title: 'Yeni başlık',
      note: null,
      dueOn: dayFromToday(10),
      lessonIds: [CHEST],
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().assignment).toMatchObject({
      title: 'Yeni başlık',
      note: null,
      dueOn: dayFromToday(10),
      lessons: [{ id: STORY_A.id }, { id: STORY_B.id }],
    });
  });
});

describe('ödev sahipliği ve silme', () => {
  it('başka öğretmen ödevi ve sınıfın ödevlerini göremez (404); silinen ödev gizlenir', async () => {
    const { teacher, classId, students } = await setupClass(['ayse']);
    const other = await loginTeacher(ctx, { username: 'baska' });
    const created = await createAssignment(teacher, classId);

    for (const [method, url] of [
      ['GET', `/teacher/assignments/${created.id}`],
      ['PATCH', `/teacher/assignments/${created.id}`],
      ['DELETE', `/teacher/assignments/${created.id}`],
      ['GET', `/teacher/classes/${classId}/assignments`],
      ['POST', `/teacher/classes/${classId}/assignments`],
    ] as const) {
      const response = await call(other.token, method, url, {});
      expect(response.statusCode, `${method} ${url}`).toBe(404);
    }

    const removed = await call(teacher, 'DELETE', `/teacher/assignments/${created.id}`);
    expect(removed.statusCode).toBe(204);
    expect((await call(teacher, 'GET', `/teacher/assignments/${created.id}`)).statusCode).toBe(404);
    const list = await call(teacher, 'GET', `/teacher/classes/${classId}/assignments`);
    expect(list.json()).toEqual({ active: [], past: [] });
    const mine = await call(students[0]!.token, 'GET', '/me/assignments');
    expect(mine.json()).toEqual({ assignments: [] });
    // Satır kalır (yalnızca gizlenir).
    expect(await ctx.prisma.assignment.count({ where: { deletedAt: { not: null } } })).toBe(1);
  });
});

describe('ödev durumu (v_assignment_progress)', () => {
  it('başlangıçtan önceki okuma sayılmaz; yarım okuma STARTED; sorulu okuma DONE ve anlaması', async () => {
    const { teacher, classId, students } = await setupClass(['ayse', 'ali', 'can']);
    const [ayse, ali, can] = students;
    const created = await createAssignment(teacher, classId);

    // Ayşe: dünkü okuma (başlangıçtan önce) sayılmaz, bugünkü iki hikâye de sorulu → DONE.
    await insertReading(ctx.prisma, {
      userId: ayse!.id,
      textId: STORY_A.textId,
      startedAt: new Date(Date.now() - 2 * DAY),
      questions: { total: 3, firstTryCorrect: 3 },
    });
    await insertReading(ctx.prisma, {
      userId: ayse!.id,
      textId: STORY_A.textId,
      startedAt: new Date(Date.now() - MINUTE),
      questions: { total: 4, firstTryCorrect: 2 },
    });
    await insertReading(ctx.prisma, {
      userId: ayse!.id,
      textId: STORY_B.textId,
      startedAt: new Date(Date.now() - MINUTE),
      questions: { total: 3, firstTryCorrect: 3 },
    });
    // Ali: yarım okuma ve sorusuz (kitaplık gibi) bitmiş okuma → STARTED.
    await insertReading(ctx.prisma, {
      userId: ali!.id,
      textId: STORY_A.textId,
      startedAt: new Date(Date.now() - MINUTE),
      completed: false,
    });
    await insertReading(ctx.prisma, {
      userId: ali!.id,
      textId: STORY_B.textId,
      startedAt: new Date(Date.now() - MINUTE),
    });
    // Can: yalnızca başlangıçtan önce okudu → NOT_STARTED.
    await insertReading(ctx.prisma, {
      userId: can!.id,
      textId: STORY_A.textId,
      startedAt: new Date(Date.now() - 2 * DAY),
      questions: { total: 3, firstTryCorrect: 3 },
    });

    const body = await detail(teacher, created.id);
    expect(body.assignment).toMatchObject({
      studentCount: 3,
      counts: { done: 1, started: 1, notStarted: 1 },
      comprehension: 0.75, // (0.5 + 1) / 2
    });
    const byId = new Map(body.students.map((student) => [student.id, student]));
    expect(byId.get(ayse!.id)).toMatchObject({
      status: 'DONE',
      late: false,
      comprehension: 0.75,
      lessons: [
        { id: STORY_A.id, status: 'DONE', comprehension: 0.5 },
        { id: STORY_B.id, status: 'DONE', comprehension: 1 },
      ],
    });
    expect(byId.get(ali!.id)).toMatchObject({
      status: 'STARTED',
      lessons: [
        { status: 'STARTED', comprehension: null },
        { status: 'STARTED', comprehension: null },
      ],
    });
    expect(byId.get(can!.id)?.status).toBe('NOT_STARTED');

    const list = await call(teacher, 'GET', `/teacher/classes/${classId}/assignments`);
    expect(list.json().active).toHaveLength(1);
    expect(list.json().past).toHaveLength(0);
  });

  it('bitişten sonra biten ders geç sayılır; geçmiş ödev listede ayrı', async () => {
    const { teacher, classId, students } = await setupClass(['ayse']);
    const created = await createAssignment(teacher, classId, {
      startsOn: dayFromToday(-10),
      dueOn: dayFromToday(-3),
      lessonIds: [STORY_A.id],
    });
    await insertReading(ctx.prisma, {
      userId: students[0]!.id,
      textId: STORY_A.textId,
      startedAt: new Date(Date.now() - MINUTE),
      questions: { total: 3, firstTryCorrect: 3 },
    });
    const body = await detail(teacher, created.id);
    expect(body.students[0]).toMatchObject({
      status: 'DONE',
      late: true,
      lessons: [{ status: 'DONE', late: true }],
    });
    const list = await call(teacher, 'GET', `/teacher/classes/${classId}/assignments`);
    expect(list.json().active).toHaveLength(0);
    expect(list.json().past).toHaveLength(1);
  });

  it('bütün sınıf ya da seçilen öğrenciler; sınıftan çıkarılan öğrenci düşer', async () => {
    const { teacher, classId, students } = await setupClass(['ayse', 'ali']);
    const [ayse, ali] = students;
    const whole = await createAssignment(teacher, classId);
    const targeted = await createAssignment(teacher, classId, { studentIds: [ali!.id] });
    expect(whole).toMatchObject({ wholeClass: true, studentCount: 2 });
    expect(targeted).toMatchObject({ wholeClass: false, studentCount: 1 });

    const ayseSees = await call(ayse!.token, 'GET', '/me/assignments');
    expect(ayseSees.json().assignments.map((a: { id: string }) => a.id)).toEqual([whole.id]);
    const aliSees = await call(ali!.token, 'GET', '/me/assignments');
    expect(aliSees.json().assignments).toHaveLength(2);

    await call(teacher, 'DELETE', `/teacher/classes/${classId}/members/${ali!.id}`);
    expect((await detail(teacher, targeted.id)).students).toEqual([]);
    expect((await detail(teacher, whole.id)).students.map((s) => s.id)).toEqual([ayse!.id]);
    expect((await call(ali!.token, 'GET', '/me/assignments')).json().assignments).toEqual([]);
  });
});

describe('kilitli ödev hikâyesini okumak', () => {
  it('ölçüm yazılır, ders tamamlanmaz, ödev lokumu bir kez; sonra yolculukta normal', async () => {
    const { teacher, classId, students } = await setupClass(['ayse']);
    const ayse = students[0]!;

    // Ödev yokken kilitli ders açılamaz.
    expect((await call(ayse.token, 'GET', `/lessons/${STORY_A.id}`)).statusCode).toBe(403);
    expect(
      (await call(ayse.token, 'POST', '/reading-sessions', { textId: STORY_A.textId })).statusCode,
    ).toBe(403);

    await createAssignment(teacher, classId, { lessonIds: [STORY_A.id] });
    const lesson = await call(ayse.token, 'GET', `/lessons/${STORY_A.id}`);
    expect(lesson.statusCode).toBe(200);
    expect(lesson.json().lesson).toMatchObject({
      status: 'locked',
      mode: 'assignment',
      maxLokum: 5,
    });
    // Ödevde olmayan kilitli ders hâlâ kilitli.
    expect((await call(ayse.token, 'GET', `/lessons/${STORY_B.id}`)).statusCode).toBe(403);

    const play = async (wrongFirst: number) => {
      const start = await call(ayse.token, 'POST', '/reading-sessions', {
        textId: STORY_A.textId,
      });
      expect(start.statusCode).toBe(201);
      const { id } = start.json<{ id: string }>();
      await ctx.prisma.readingSession.update({
        where: { id },
        data: { startedAt: new Date(Date.now() - 2 * MINUTE) },
      });
      await call(ayse.token, 'PATCH', `/reading-sessions/${id}`, {
        progress: 1,
        durationSeconds: 100,
        completed: true,
      });
      const questions = await ctx.prisma.question.findMany({
        where: { textId: STORY_A.textId },
        orderBy: { position: 'asc' },
      });
      for (const [index, question] of questions.entries()) {
        if (index < wrongFirst) {
          const wrong = await call(ayse.token, 'POST', `/lessons/${STORY_A.id}/answers`, {
            readingSessionId: id,
            questionId: question.id,
            choiceIndex: (question.correctIndex + 1) % question.options.length,
          });
          expect(wrong.json()).toMatchObject({ correct: false, lokum: 0 });
        }
        const right = await call(ayse.token, 'POST', `/lessons/${STORY_A.id}/answers`, {
          readingSessionId: id,
          questionId: question.id,
          choiceIndex: question.correctIndex,
        });
        // Ödev modunda soru lokumu gösterilmez.
        expect(right.json()).toMatchObject({ correct: true, lokum: 0 });
      }
      return {
        id,
        complete: await call(ayse.token, 'POST', `/lessons/${STORY_A.id}/complete`, {
          readingSessionId: id,
        }),
      };
    };

    const first = await play(1);
    expect(first.complete.statusCode).toBe(200);
    expect(first.complete.json()).toMatchObject({
      mode: 'assignment',
      firstTime: true,
      stars: null,
      firstTryCorrect: 2,
      lokum: { lesson: 0, levelUp: 0, cityUnlock: 0, assignment: 5, total: 5, balance: 5 },
      level: { before: 1, after: 1, leveledUp: false },
      nextLessonId: storyAt('istanbul', 1).id,
    });
    const metric = await ctx.prisma.readingMetric.findUniqueOrThrow({
      where: { readingSessionId: first.id },
    });
    expect(metric).toMatchObject({ questionsTotal: 3, firstTryCorrect: 2, comprehension: 0.67 });
    expect(await ctx.prisma.lessonCompletion.count({ where: { userId: ayse.id } })).toBe(0);

    // İkinci okuma: ödev lokumu yeniden verilmez.
    const second = await play(0);
    expect(second.complete.json()).toMatchObject({
      mode: 'assignment',
      firstTime: false,
      lokum: { assignment: 0, total: 0, balance: 5 },
    });
    expect(
      await ctx.prisma.lokumEntry.count({ where: { userId: ayse.id, reason: 'ASSIGNMENT' } }),
    ).toBe(1);
    const journey = await call(ayse.token, 'GET', '/me/journey');
    expect(journey.json().level).toBe(1);

    // Ödev durumu ilk sorulu okumadan.
    const [assignment] = (await call(ayse.token, 'GET', '/me/assignments')).json().assignments;
    expect(assignment).toMatchObject({
      status: 'DONE',
      lessons: [{ id: STORY_A.id, status: 'DONE', late: false }],
    });

    // Yolculukta derse gelince normal akış: ders lokumu ve tamamlama. İlk deneme, ödevdeki ilk
    // cevaplardır (mevcut kural).
    await completeLessonsDirectly(ctx.prisma, ayse.id, 2);
    const normal = await call(ayse.token, 'GET', `/lessons/${STORY_A.id}`);
    expect(normal.json().lesson).toMatchObject({ status: 'current', mode: 'journey' });
    const third = await play(0);
    expect(third.complete.json()).toMatchObject({
      mode: 'journey',
      firstTime: true,
      firstTryCorrect: 2,
      lokum: { lesson: 15, assignment: 0 },
    });
    expect(await ctx.prisma.lessonCompletion.count({ where: { userId: ayse.id } })).toBe(3);
  });

  it('başlamamış ödevin ve arşivli sınıfın kilitli dersi açılmaz', async () => {
    const { teacher, classId, students } = await setupClass(['ayse']);
    await createAssignment(teacher, classId, {
      startsOn: dayFromToday(1),
      dueOn: dayFromToday(5),
      lessonIds: [STORY_A.id],
    });
    expect((await call(students[0]!.token, 'GET', `/lessons/${STORY_A.id}`)).statusCode).toBe(403);

    await createAssignment(teacher, classId, { lessonIds: [STORY_B.id] });
    expect((await call(students[0]!.token, 'GET', `/lessons/${STORY_B.id}`)).statusCode).toBe(200);
    await call(teacher, 'PATCH', `/teacher/classes/${classId}`, { archived: true });
    expect((await call(students[0]!.token, 'GET', `/lessons/${STORY_B.id}`)).statusCode).toBe(403);
    expect((await call(students[0]!.token, 'GET', '/me/assignments')).json().assignments).toEqual(
      [],
    );
  });
});

describe('GET /me/assignments', () => {
  it('iki sınıfın ödevleri; pencere bugün etkin ya da 7 gün içinde bitmiş; çıkarılınca görünmez', async () => {
    const first = await setupClass(['ayse'], 'ogretmen1');
    const ayse = first.students[0]!;
    const second = await setupClass([], 'ogretmen2');
    await ctx.prisma.classMember.create({ data: { classId: second.classId, userId: ayse.id } });

    const a1 = await createAssignment(first.teacher, first.classId, {
      title: 'Hafta ödevi',
      note: 'Sesli oku.',
      lessonIds: [STORY_A.id],
    });
    const a2 = await createAssignment(second.teacher, second.classId, {
      startsOn: dayFromToday(-10),
      dueOn: dayFromToday(-7),
      lessonIds: [STORY_B.id],
    });
    // 8 gün önce bitmiş ve henüz başlamamış ödevler görünmez.
    await createAssignment(second.teacher, second.classId, {
      startsOn: dayFromToday(-12),
      dueOn: dayFromToday(-8),
    });
    await createAssignment(second.teacher, second.classId, {
      startsOn: dayFromToday(2),
      dueOn: dayFromToday(9),
    });

    const response = await call(ayse.token, 'GET', '/me/assignments');
    expect(response.statusCode).toBe(200);
    const { assignments } = response.json();
    expect(assignments.map((a: { id: string }) => a.id)).toEqual([a2.id, a1.id]);
    expect(assignments[1]).toEqual({
      id: a1.id,
      title: 'Hafta ödevi',
      note: 'Sesli oku.',
      startsOn: dayFromToday(0),
      dueOn: dayFromToday(7),
      className: '4-A Okuma',
      teacherName: 'Ayten Öğretmen',
      status: 'NOT_STARTED',
      lessons: [
        {
          id: STORY_A.id,
          title: STORY_A.title,
          city: 'istanbul',
          status: 'NOT_STARTED',
          late: false,
        },
      ],
    });

    await call(second.teacher, 'DELETE', `/teacher/classes/${second.classId}/members/${ayse.id}`);
    const after = await call(ayse.token, 'GET', '/me/assignments');
    expect(after.json().assignments.map((a: { id: string }) => a.id)).toEqual([a1.id]);
  });
});
