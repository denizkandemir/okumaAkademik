import { randomInt } from 'node:crypto';

import { z } from 'zod';

import { Prisma } from '../../generated/prisma/client.js';
import type { PrismaClient } from '../../db.js';
import { Errors } from '../../lib/errors.js';
import { nameSchema, parse, passwordSchema, usernameSchema } from '../../lib/validation.js';
import { hashPassword } from '../auth/password.js';
import { publicUserSelect, type PublicUser } from '../auth/user.js';

/** Geçici şifrede karışan karakterler yok (0/o, 1/l/i). */
const PASSWORD_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/** Okunaklı geçici şifre, ör. "kmtp-7x3r": telefonda ve kâğıtta kolay yazılır. */
export function generateTemporaryPassword(): string {
  const group = () =>
    Array.from({ length: 4 }, () => PASSWORD_ALPHABET[randomInt(PASSWORD_ALPHABET.length)]).join(
      '',
    );
  return `${group()}-${group()}`;
}

const createTeacherSchema = z.object({
  username: usernameSchema,
  name: nameSchema,
  password: passwordSchema.optional(),
});

export type CreateTeacherInput = { username: string; name: string; password?: string };

/**
 * Öğretmen hesabı açar (herkese açık kayıt yoktur). Şifre verilmezse geçici şifre üretilir;
 * dönen `password` yalnızca bir kez gösterilmek içindir, hiçbir yerde saklanmaz.
 */
export async function createTeacher(
  prisma: PrismaClient,
  input: CreateTeacherInput,
): Promise<{ user: PublicUser; password: string }> {
  const data = parse(createTeacherSchema, input);
  const password = data.password ?? generateTemporaryPassword();
  try {
    const user = await prisma.user.create({
      data: {
        username: data.username,
        name: data.name,
        passwordHash: await hashPassword(password),
        role: 'TEACHER',
        grade: null,
      },
      select: publicUserSelect,
    });
    return { user, password };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw Errors.usernameTaken();
    }
    throw error;
  }
}
