import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import type { PrismaClient } from '../../db.js';
import { LessonKind } from '../../generated/prisma/enums.js';
import { Errors } from '../../lib/errors.js';
import { parse } from '../../lib/validation.js';
import { requireTeacher } from '../../plugins/auth.js';
import { findOwnClass } from '../classes/teacher-classes.routes.js';
import {
  assignmentSelect,
  dateKeyOf,
  loadProgressRows,
  meanOf,
  studentProgress,
  todayKey,
  toApiAssignment,
  type AssignmentRecord,
  type ProgressRow,
} from './assignment-progress.js';

/**
 * Öğretmenin hikâye ödevleri (Ö1). Durum elle işaretlenmez; okumalardan hesaplanır
 * (v_assignment_progress). Başka öğretmenin ya da silinmiş ödev yokmuş gibi 404 döner.
 */

export const MAX_ASSIGNMENT_LESSONS = 5;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const dateSchema = z
  .string({ error: 'Tarih seçin.' })
  .regex(DATE_PATTERN, { error: 'Tarih YYYY-AA-GG biçiminde olmalı.' })
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && dateKey(value) === value, {
    error: 'Geçerli bir tarih seçin.',
  });

function dateKey(value: string) {
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isNaN(time) ? '' : new Date(time).toISOString().slice(0, 10);
}

/** Boş metin "yok" sayılır. */
const titleSchema = z
  .string({ error: 'Başlık metin olmalı.' })
  .trim()
  .max(60, { error: 'Başlık en fazla 60 karakter olabilir.' })
  .transform((value) => value || null)
  .nullish();

const noteSchema = z
  .string({ error: 'Not metin olmalı.' })
  .trim()
  .max(200, { error: 'Not en fazla 200 karakter olabilir.' })
  .transform((value) => value || null)
  .nullish();

const isUnique = (values: string[]) => new Set(values).size === values.length;

const createSchema = z
  .object({
    title: titleSchema,
    note: noteSchema,
    startsOn: dateSchema,
    dueOn: dateSchema,
    lessonIds: z
      .array(z.string().min(1).max(100), { error: 'En az bir hikâye seçin.' })
      .min(1, { error: 'En az bir hikâye seçin.' })
      .max(MAX_ASSIGNMENT_LESSONS, {
        error: `En fazla ${MAX_ASSIGNMENT_LESSONS} hikâye seçebilirsiniz.`,
      })
      .refine(isUnique, { error: 'Aynı hikâye iki kez seçilemez.' }),
    studentIds: z
      .array(z.string().min(1).max(100), { error: 'Öğrenci listesi geçersiz.' })
      .min(1, { error: 'En az bir öğrenci seçin ya da ödevi bütün sınıfa verin.' })
      .refine(isUnique, { error: 'Aynı öğrenci iki kez seçilemez.' })
      .optional(),
  })
  .refine((input) => input.dueOn >= input.startsOn, {
    error: 'Bitiş tarihi başlangıçtan önce olamaz.',
    path: ['dueOn'],
  });

const updateSchema = z.object({
  title: titleSchema,
  note: noteSchema,
  dueOn: dateSchema.optional(),
});

const classParamsSchema = z.object({ id: z.string().min(1) });
const assignmentParamsSchema = z.object({ id: z.string().min(1).max(100) });

const toDbDate = (value: string) => new Date(`${value}T00:00:00.000Z`);

/** Öğretmenin silinmemiş ödevi; değilse 404. */
async function findOwnAssignment(prisma: PrismaClient, teacherId: string, id: string) {
  const found = await prisma.assignment.findFirst({
    where: { id, deletedAt: null, class: { teacherId } },
    select: assignmentSelect,
  });
  if (!found) throw Errors.notFound('Ödev bulunamadı.');
  return found;
}

/** Ödev özeti: hedeflenen (şu anki) öğrenci sayısı, öğrenci başına durum sayıları, ortalama anlama. */
function summarize(assignment: AssignmentRecord, rows: readonly ProgressRow[]) {
  const byStudent = new Map<string, ProgressRow[]>();
  for (const row of rows) byStudent.set(row.userId, [...(byStudent.get(row.userId) ?? []), row]);
  const counts = { done: 0, started: 0, notStarted: 0 };
  for (const studentRows of byStudent.values()) {
    const { status } = studentProgress(assignment, studentRows);
    if (status === 'DONE') counts.done++;
    else if (status === 'STARTED') counts.started++;
    else counts.notStarted++;
  }
  return {
    ...toApiAssignment(assignment),
    studentCount: byStudent.size,
    counts,
    // Ödevdeki anlama: biten derslerin ilk okumalarının ilk deneme anlamalarının ortalaması.
    comprehension: meanOf(rows.filter((row) => row.status === 'DONE').map((r) => r.comprehension)),
  };
}

export async function teacherAssignmentsRoutes(app: FastifyInstance) {
  const { prisma } = app;
  app.addHook('preHandler', app.authenticate);

  /** Sınıfın ödevleri: etkin (bitişi bugün ya da sonra) ve geçmiş. */
  app.get('/teacher/classes/:id/assignments', async (request) => {
    const { user } = requireTeacher(request);
    const { id } = parse(classParamsSchema, request.params);
    await findOwnClass(prisma, user.id, id);

    const assignments = await prisma.assignment.findMany({
      where: { classId: id, deletedAt: null },
      orderBy: [{ dueOn: 'asc' }, { createdAt: 'asc' }],
      select: assignmentSelect,
    });
    const rows = await loadProgressRows(prisma, { assignmentIds: assignments.map((a) => a.id) });
    const summaries = assignments.map((assignment) =>
      summarize(
        assignment,
        rows.filter((row) => row.assignmentId === assignment.id),
      ),
    );
    const today = todayKey();
    return {
      active: summaries.filter((summary) => summary.dueOn >= today),
      past: summaries.filter((summary) => summary.dueOn < today).reverse(),
    };
  });

  app.post('/teacher/classes/:id/assignments', async (request, reply) => {
    const { user } = requireTeacher(request);
    const { id } = parse(classParamsSchema, request.params);
    // Sahiplik önce: başka öğretmenin sınıfı, gövde ne olursa olsun 404.
    await findOwnClass(prisma, user.id, id);
    const input = parse(createSchema, request.body);

    const lessons = await prisma.lesson.findMany({
      where: { id: { in: input.lessonIds } },
      select: { id: true, kind: true },
    });
    if (lessons.length !== input.lessonIds.length) {
      throw Errors.validation({ lessonIds: 'Seçilen hikâyelerden biri bulunamadı.' });
    }
    if (lessons.some((lesson) => lesson.kind !== LessonKind.STORY)) {
      throw Errors.validation({
        lessonIds: 'Sandık ödev olarak verilemez; yalnızca hikâye seçin.',
      });
    }
    if (input.studentIds) {
      const members = await prisma.classMember.count({
        where: { classId: id, userId: { in: input.studentIds } },
      });
      if (members !== input.studentIds.length) {
        throw Errors.validation({ studentIds: 'Seçilen öğrencilerin hepsi bu sınıfta olmalı.' });
      }
    }

    // Ödev, dersleri ve hedefleri tek işlemde yazılır (iç içe create).
    const created = await prisma.assignment.create({
      data: {
        classId: id,
        teacherId: user.id,
        title: input.title ?? null,
        note: input.note ?? null,
        startsOn: toDbDate(input.startsOn),
        dueOn: toDbDate(input.dueOn),
        lessons: {
          create: input.lessonIds.map((lessonId, index) => ({ lessonId, position: index + 1 })),
        },
        targets: { create: (input.studentIds ?? []).map((userId) => ({ userId })) },
      },
      select: assignmentSelect,
    });
    const rows = await loadProgressRows(prisma, { assignmentIds: [created.id] });
    return reply.status(201).send({ assignment: summarize(created, rows) });
  });

  /** Ödev ve hedeflenen her öğrencinin ders başına durumu (ad sırasıyla). */
  app.get('/teacher/assignments/:id', async (request) => {
    const { user } = requireTeacher(request);
    const { id } = parse(assignmentParamsSchema, request.params);
    const assignment = await findOwnAssignment(prisma, user.id, id);
    const rows = await loadProgressRows(prisma, { assignmentIds: [id] });
    const users = await prisma.user.findMany({
      where: { id: { in: [...new Set(rows.map((row) => row.userId))] } },
      select: { id: true, name: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    return {
      assignment: summarize(assignment, rows),
      students: users.map((student) => ({
        id: student.id,
        name: student.name,
        ...studentProgress(
          assignment,
          rows.filter((row) => row.userId === student.id),
        ),
      })),
    };
  });

  /** Başlık, not ve bitiş tarihi değişebilir; dersler ve hedefler değişmez (silip yeniden verilir). */
  app.patch('/teacher/assignments/:id', async (request) => {
    const { user } = requireTeacher(request);
    const { id } = parse(assignmentParamsSchema, request.params);
    const current = await findOwnAssignment(prisma, user.id, id);
    const input = parse(updateSchema, request.body);
    if (input.dueOn !== undefined && input.dueOn < dateKeyOf(current.startsOn)) {
      throw Errors.validation({ dueOn: 'Bitiş tarihi başlangıçtan önce olamaz.' });
    }

    const updated = await prisma.assignment.update({
      where: { id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.note !== undefined ? { note: input.note } : {}),
        ...(input.dueOn !== undefined ? { dueOn: toDbDate(input.dueOn) } : {}),
      },
      select: assignmentSelect,
    });
    const rows = await loadProgressRows(prisma, { assignmentIds: [id] });
    return { assignment: summarize(updated, rows) };
  });

  /** Ödevi siler (gizler); satır ve öğrencilerin okumaları kalır. */
  app.delete('/teacher/assignments/:id', async (request, reply) => {
    const { user } = requireTeacher(request);
    const { id } = parse(assignmentParamsSchema, request.params);
    await findOwnAssignment(prisma, user.id, id);
    await prisma.assignment.update({ where: { id }, data: { deletedAt: new Date() } });
    return reply.status(204).send();
  });
}
