import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { Prisma } from '../../generated/prisma/client.js';
import type { PrismaClient } from '../../db.js';
import { Errors } from '../../lib/errors.js';
import { generateJoinCode } from '../../lib/join-code.js';
import { parse } from '../../lib/validation.js';
import { requireTeacher } from '../../plugins/auth.js';

/**
 * Öğretmenin sınıfları (Ö0). Her sorgu öğretmenin kimliğiyle sınırlıdır: başka öğretmenin sınıfı
 * yokmuş gibi 404 döner. Öğrencinin kendi verisine (okumalar vb.) burada hiç yazılmaz.
 */

const classNameSchema = z
  .string({ error: 'Sınıfın adını yazın.' })
  .trim()
  .min(1, { error: 'Sınıfın adını yazın.' })
  .max(40, { error: 'Sınıf adı en fazla 40 karakter olabilir.' });

const createClassSchema = z.object({
  name: classNameSchema,
  gradeLevel: z
    .number({ error: 'Sınıf düzeyi 1 ile 8 arasında olmalı.' })
    .int({ error: 'Sınıf düzeyi 1 ile 8 arasında olmalı.' })
    .min(1, { error: 'Sınıf düzeyi 1 ile 8 arasında olmalı.' })
    .max(8, { error: 'Sınıf düzeyi 1 ile 8 arasında olmalı.' })
    .nullish(),
});

const updateClassSchema = z.object({
  name: classNameSchema.optional(),
  archived: z.boolean({ error: 'Geçersiz değer.' }).optional(),
});

const listQuerySchema = z.object({ archived: z.enum(['0', '1']).optional() });
const classParamsSchema = z.object({ id: z.string().min(1) });
const memberParamsSchema = z.object({ id: z.string().min(1), userId: z.string().min(1) });

/** Kod çakışması (31^6 olasılıkta) son derece seyrektir; yine de birkaç kez yeniden denenir. */
const JOIN_CODE_ATTEMPTS = 5;

function isJoinCodeConflict(error: unknown) {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002' &&
    JSON.stringify(error.meta ?? {}).includes('join_code')
  );
}

/** Benzersiz bir kodla yazar; `write` her denemede yeni kodla çağrılır. */
async function withFreshJoinCode<T>(write: (joinCode: string) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await write(generateJoinCode());
    } catch (error) {
      if (attempt >= JOIN_CODE_ATTEMPTS || !isJoinCodeConflict(error)) throw error;
    }
  }
}

const classSelect = {
  id: true,
  name: true,
  gradeLevel: true,
  joinCode: true,
  archivedAt: true,
  createdAt: true,
  _count: { select: { members: true } },
} as const;

type ClassRow = Prisma.ClassGetPayload<{ select: typeof classSelect }>;

function toApiClass(row: ClassRow) {
  return {
    id: row.id,
    name: row.name,
    gradeLevel: row.gradeLevel,
    joinCode: row.joinCode,
    archived: row.archivedAt !== null,
    memberCount: row._count.members,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function findOwnClass(prisma: PrismaClient, teacherId: string, id: string) {
  const found = await prisma.class.findFirst({ where: { id, teacherId }, select: classSelect });
  if (!found) throw Errors.notFound('Sınıf bulunamadı.');
  return found;
}

/**
 * Öğretmenin kendi sınıfının şu anki üyesi; değilse (başka öğretmenin sınıfı ya da sınıftan
 * çıkarılmış öğrenci) 404. Öğretmen yalnızca şu an sınıfında olan öğrencinin verisini görür.
 */
export async function findOwnMember(
  prisma: PrismaClient,
  teacherId: string,
  classId: string,
  userId: string,
) {
  await findOwnClass(prisma, teacherId, classId);
  const member = await prisma.classMember.findUnique({
    where: { classId_userId: { classId, userId } },
    select: {
      joinedAt: true,
      user: { select: { id: true, name: true, username: true, grade: true, createdAt: true } },
    },
  });
  if (!member || member.user.grade === null) throw Errors.notFound('Öğrenci bulunamadı.');
  return { ...member, user: { ...member.user, grade: member.user.grade } };
}

export async function teacherClassesRoutes(app: FastifyInstance) {
  const { prisma } = app;
  app.addHook('preHandler', app.authenticate);

  /** Sınıflar ve üye sayıları; arşivlenenler yalnızca `?archived=1` ile gelir. */
  app.get('/teacher/classes', async (request) => {
    const { user } = requireTeacher(request);
    const query = parse(listQuerySchema, request.query);
    const rows = await prisma.class.findMany({
      where: { teacherId: user.id, ...(query.archived === '1' ? {} : { archivedAt: null }) },
      select: classSelect,
      orderBy: { createdAt: 'desc' },
    });
    return { classes: rows.map(toApiClass) };
  });

  app.post('/teacher/classes', async (request, reply) => {
    const { user } = requireTeacher(request);
    const input = parse(createClassSchema, request.body);
    const created = await withFreshJoinCode((joinCode) =>
      prisma.class.create({
        data: {
          teacherId: user.id,
          name: input.name,
          gradeLevel: input.gradeLevel ?? null,
          joinCode,
        },
        select: classSelect,
      }),
    );
    return reply.status(201).send({ class: toApiClass(created) });
  });

  /** Ad değiştirir ve/veya arşivler (`archived: false` arşivden çıkarır). */
  app.patch('/teacher/classes/:id', async (request) => {
    const { user } = requireTeacher(request);
    const { id } = parse(classParamsSchema, request.params);
    const input = parse(updateClassSchema, request.body);
    const current = await findOwnClass(prisma, user.id, id);

    let archivedAt = current.archivedAt;
    if (input.archived === true) archivedAt ??= new Date();
    if (input.archived === false) archivedAt = null;

    const updated = await prisma.class.update({
      where: { id },
      data: { ...(input.name !== undefined ? { name: input.name } : {}), archivedAt },
      select: classSelect,
    });
    return { class: toApiClass(updated) };
  });

  /** Yeni katılım kodu; eski kod hemen geçersiz olur. Mevcut üyeler sınıfta kalır. */
  app.post('/teacher/classes/:id/code', async (request) => {
    const { user } = requireTeacher(request);
    const { id } = parse(classParamsSchema, request.params);
    await findOwnClass(prisma, user.id, id);
    const updated = await withFreshJoinCode((joinCode) =>
      prisma.class.update({ where: { id }, data: { joinCode }, select: classSelect }),
    );
    return { class: toApiClass(updated) };
  });

  /** Sınıf, kodu ve üyeleri. Ayrıntılı istatistikler Ö1'de. */
  app.get('/teacher/classes/:id', async (request) => {
    const { user } = requireTeacher(request);
    const { id } = parse(classParamsSchema, request.params);
    const found = await findOwnClass(prisma, user.id, id);

    const memberships = await prisma.classMember.findMany({
      where: { classId: id },
      select: {
        joinedAt: true,
        user: { select: { id: true, name: true, username: true, grade: true } },
      },
      orderBy: { user: { name: 'asc' } },
    });
    const lastReads = await prisma.readingSession.groupBy({
      by: ['userId'],
      where: { userId: { in: memberships.map((member) => member.user.id) } },
      _max: { startedAt: true },
    });
    const lastReadByUser = new Map(lastReads.map((row) => [row.userId, row._max.startedAt]));

    return {
      class: toApiClass(found),
      members: memberships.map(({ joinedAt, user: member }) => ({
        id: member.id,
        name: member.name,
        username: member.username,
        grade: member.grade,
        joinedAt: joinedAt.toISOString(),
        lastReadAt: lastReadByUser.get(member.id)?.toISOString() ?? null,
      })),
    };
  });

  /** Öğrenciyi sınıftan çıkarır; öğrencinin kendi verisine dokunulmaz. Zaten üye değilse de 204. */
  app.delete('/teacher/classes/:id/members/:userId', async (request, reply) => {
    const { user } = requireTeacher(request);
    const { id, userId } = parse(memberParamsSchema, request.params);
    await findOwnClass(prisma, user.id, id);
    await prisma.classMember.deleteMany({ where: { classId: id, userId } });
    return reply.status(204).send();
  });
}
