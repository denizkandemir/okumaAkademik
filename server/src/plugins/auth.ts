import type { FastifyInstance, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';

import { Errors } from '../lib/errors.js';
import { findValidAuthSession, type AuthenticatedSession } from '../modules/auth/auth-session.js';

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthenticatedSession | null;
  }
  interface FastifyInstance {
    /** Route'larda `preHandler: app.authenticate` olarak kullanılır. Token yoksa 401. */
    authenticate: (request: FastifyRequest) => Promise<void>;
  }
}

function readBearerToken(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (!header) return null;
  const [scheme, token] = header.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) return null;
  return token.trim();
}

/** Kimliği doğrulanmış isteklerde `request.auth` dolu olmak zorundadır. */
export function requireAuth(request: FastifyRequest): AuthenticatedSession {
  if (!request.auth) throw Errors.unauthorized();
  return request.auth;
}

/** Öğrencinin oturumu: sınıfı (`grade`) her zaman doludur. */
export type StudentSession = AuthenticatedSession & {
  user: AuthenticatedSession['user'] & { role: 'STUDENT'; grade: number };
};

/** Öğretmenin oturumu. */
export type TeacherSession = AuthenticatedSession & {
  user: AuthenticatedSession['user'] & { role: 'TEACHER' };
};

/** Öğrenciye özgü route'lar (yolculuk, okuma, egzersiz, ölçüm...). Öğretmen 403 alır. */
export function requireStudent(request: FastifyRequest): StudentSession {
  const session = requireAuth(request);
  const { user } = session;
  if (user.role !== 'STUDENT' || user.grade === null) throw Errors.studentOnly();
  return { ...session, user: { ...user, role: user.role, grade: user.grade } };
}

/** Öğretmen route'ları. Öğrenci 403 alır. */
export function requireTeacher(request: FastifyRequest): TeacherSession {
  const session = requireAuth(request);
  const { user } = session;
  if (user.role !== 'TEACHER') throw Errors.teacherOnly();
  return { ...session, user: { ...user, role: user.role } };
}

export default fp(async function authPlugin(app: FastifyInstance) {
  app.decorateRequest('auth', null);

  app.decorate('authenticate', async (request: FastifyRequest) => {
    const token = readBearerToken(request);
    if (!token) throw Errors.unauthorized();

    const session = await findValidAuthSession(app.prisma, token, app.config.SESSION_TTL_DAYS);
    if (!session) throw Errors.unauthorized();

    request.auth = session;
  });
});
