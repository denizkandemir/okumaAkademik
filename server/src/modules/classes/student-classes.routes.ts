import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { Errors } from '../../lib/errors.js';
import { JOIN_CODE_ALPHABET, JOIN_CODE_LENGTH, normalizeJoinCode } from '../../lib/join-code.js';
import { parse } from '../../lib/validation.js';
import { requireStudent } from '../../plugins/auth.js';

/** Kod tahminini önlemek için: öğrenci başına 15 dakikada 10 katılma denemesi. */
export const JOIN_RATE_LIMIT = { max: 10, timeWindow: '15 minutes' } as const;

// Rate limit kancası route'un `authenticate` kancasından sonra çalışır; anahtar kullanıcıdır.
const joinRateLimit = {
  rateLimit: {
    ...JOIN_RATE_LIMIT,
    keyGenerator: (request: FastifyRequest) => `class-join|${request.auth?.user.id ?? request.ip}`,
  },
};

const JOIN_CODE_PATTERN = new RegExp(`^[${JOIN_CODE_ALPHABET}]{${JOIN_CODE_LENGTH}}$`);

const joinSchema = z.object({
  code: z
    .string({ error: 'Sınıf kodunu yaz.' })
    .transform(normalizeJoinCode)
    .refine((code) => code.length > 0, { error: 'Sınıf kodunu yaz.' }),
  // Çocuk ya da velisi, öğretmenin okuma istatistiklerini göreceğini onaylar (KVKK).
  consent: z.literal(true, { error: 'Devam etmek için onay kutusunu işaretle.' }),
});

export async function studentClassesRoutes(app: FastifyInstance) {
  const { prisma } = app;

  /**
   * Katılım koduyla sınıfa katılır. Kod büyük/küçük harfe duyarsızdır; boşluk ve tire yok sayılır.
   * Aynı sınıfa ikinci kez katılmak hata vermez, sınıfı döner.
   */
  app.post(
    '/me/classes/join',
    { preHandler: app.authenticate, config: joinRateLimit },
    async (request) => {
      const { user } = requireStudent(request);
      const input = parse(joinSchema, request.body);
      if (!JOIN_CODE_PATTERN.test(input.code)) throw Errors.invalidJoinCode();

      const found = await prisma.class.findUnique({
        where: { joinCode: input.code },
        select: { id: true, name: true, archivedAt: true, teacher: { select: { name: true } } },
      });
      if (!found) throw Errors.invalidJoinCode();
      if (found.archivedAt) throw Errors.classArchived();

      // Üyelik yalnızca öğrenciye açılır (requireStudent); öğretmen hiçbir sınıfa üye olamaz.
      const membership = await prisma.classMember.upsert({
        where: { classId_userId: { classId: found.id, userId: user.id } },
        create: { classId: found.id, userId: user.id },
        update: {},
        select: { joinedAt: true },
      });
      return {
        class: {
          id: found.id,
          name: found.name,
          teacherName: found.teacher.name,
          joinedAt: membership.joinedAt.toISOString(),
        },
      };
    },
  );

  /** Öğrencinin etkin sınıfları: yalnızca sınıf adı ve öğretmenin adı. */
  app.get('/me/classes', { preHandler: app.authenticate }, async (request) => {
    const { user } = requireStudent(request);
    const memberships = await prisma.classMember.findMany({
      where: { userId: user.id, class: { archivedAt: null } },
      select: {
        joinedAt: true,
        class: { select: { id: true, name: true, teacher: { select: { name: true } } } },
      },
      orderBy: { joinedAt: 'asc' },
    });
    return {
      classes: memberships.map(({ joinedAt, class: item }) => ({
        id: item.id,
        name: item.name,
        teacherName: item.teacher.name,
        joinedAt: joinedAt.toISOString(),
      })),
    };
  });
}
