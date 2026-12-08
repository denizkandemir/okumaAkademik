import { describe, expect, it } from 'vitest';

import { AppError } from '../src/lib/errors.js';
import { verifyPassword } from '../src/modules/auth/password.js';
import { createTeacher, generateTemporaryPassword } from '../src/modules/teacher/create-teacher.js';
import { useTestContext } from './helpers.js';

const ctx = useTestContext();

describe('öğretmen hesabı (npm run teacher:create)', () => {
  it('geçici şifreli öğretmen açar; şifreyle giriş yapılabilir', async () => {
    const { user, password } = await createTeacher(ctx.prisma, {
      username: 'Ayten.K',
      name: 'Ayten Kaya',
    });
    expect(user).toMatchObject({ username: 'ayten.k', role: 'TEACHER', grade: null });
    expect(password).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}$/);

    const stored = await ctx.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(stored.passwordHash).not.toContain(password);
    expect(await verifyPassword(stored.passwordHash, password)).toBe(true);

    const login = await ctx.app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { username: 'ayten.k', password },
    });
    expect(login.statusCode).toBe(200);
    expect(login.json().user).toMatchObject({ role: 'TEACHER' });
  });

  it('verilen şifreyi kullanır (yalnızca demo için)', async () => {
    const { password } = await createTeacher(ctx.prisma, {
      username: 'demo.hoca',
      name: 'Demo',
      password: 'okuma123',
    });
    expect(password).toBe('okuma123');
  });

  it('alınmış kullanıcı adını ve geçersiz adı reddeder', async () => {
    await createTeacher(ctx.prisma, { username: 'hoca', name: 'Hoca' });
    await expect(createTeacher(ctx.prisma, { username: 'hoca', name: 'Hoca' })).rejects.toThrow(
      AppError,
    );
    await expect(createTeacher(ctx.prisma, { username: 'x', name: 'Hoca' })).rejects.toThrow(
      AppError,
    );
  });

  it('geçici şifrede karışan karakter yoktur', () => {
    for (let i = 0; i < 50; i++) expect(generateTemporaryPassword()).not.toMatch(/[01ilo]/);
  });
});
