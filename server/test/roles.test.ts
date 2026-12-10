import { describe, expect, it } from 'vitest';

import { hashPassword } from '../src/modules/auth/password.js';
import { bearer, loginTeacher, registerUser, useTestContext } from './helpers.js';

const ctx = useTestContext();

/** Öğrenciye özgü bütün route'lar (Ö0): öğretmen hepsinde 403 alır. */
const STUDENT_ROUTES = [
  ['GET', '/me/journey'],
  ['GET', '/me/stats'],
  ['GET', '/me/progress'],
  ['GET', '/me/metrics'],
  ['GET', '/me/training/today'],
  ['GET', '/texts'],
  ['GET', '/texts/minik-serce'],
  ['GET', '/lessons/istanbul-01'],
  ['POST', '/lessons/istanbul-01/answers'],
  ['POST', '/lessons/istanbul-01/complete'],
  ['POST', '/reading-sessions'],
  ['PATCH', '/reading-sessions/x'],
  ['GET', '/placement'],
  ['POST', '/placement/answers'],
  ['POST', '/placement/complete'],
  ['POST', '/exercises/x/sessions'],
  ['POST', '/exercise-sessions/x/answers'],
  ['PATCH', '/exercise-sessions/x'],
  ['GET', '/me/classes'],
  ['POST', '/me/classes/join'],
  ['GET', '/me/assignments'],
] as const;

const TEACHER_ROUTES = [
  ['GET', '/teacher/classes'],
  ['POST', '/teacher/classes'],
  ['GET', '/teacher/classes/x'],
  ['PATCH', '/teacher/classes/x'],
  ['POST', '/teacher/classes/x/code'],
  ['DELETE', '/teacher/classes/x/members/y'],
  ['GET', '/teacher/classes/x/summary'],
  ['GET', '/teacher/classes/x/students/y'],
  ['GET', '/teacher/lessons'],
  ['GET', '/teacher/classes/x/assignments'],
  ['POST', '/teacher/classes/x/assignments'],
  ['GET', '/teacher/assignments/x'],
  ['PATCH', '/teacher/assignments/x'],
  ['DELETE', '/teacher/assignments/x'],
] as const;

describe('roller ve korumalar', () => {
  it('öğretmen öğrenci route’larının hepsinde Türkçe mesajla 403 alır', async () => {
    const { token } = await loginTeacher(ctx);
    for (const [method, url] of STUDENT_ROUTES) {
      const response = await ctx.app.inject({ method, url, headers: bearer(token), payload: {} });
      expect(response.statusCode, `${method} ${url}`).toBe(403);
      expect(response.json()).toMatchObject({ code: 'STUDENT_ONLY' });
      expect(response.json().message).toMatch(/öğrenciler içindir/);
    }
  });

  it('öğrenci öğretmen route’larının hepsinde 403 alır', async () => {
    const { token } = await registerUser(ctx.app);
    for (const [method, url] of TEACHER_ROUTES) {
      const response = await ctx.app.inject({ method, url, headers: bearer(token), payload: {} });
      expect(response.statusCode, `${method} ${url}`).toBe(403);
      expect(response.json()).toMatchObject({ code: 'TEACHER_ONLY' });
    }
  });

  it('GET /me öğretmenin rolünü döner; seviye belirleme önerilmez', async () => {
    const { token } = await loginTeacher(ctx);
    const response = await ctx.app.inject({ method: 'GET', url: '/me', headers: bearer(token) });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      user: expect.objectContaining({ role: 'TEACHER', grade: null, name: 'Ayten Öğretmen' }),
      needsPlacement: false,
    });
  });

  it('GET /me ve giriş öğrencinin rolünü döner', async () => {
    const { token, user } = await registerUser(ctx.app);
    expect(user).toMatchObject({ role: 'STUDENT', grade: 3 });
    const me = await ctx.app.inject({ method: 'GET', url: '/me', headers: bearer(token) });
    expect(me.json()).toMatchObject({ user: { role: 'STUDENT', grade: 3 }, needsPlacement: true });
  });

  it('kayıt her zaman öğrenci açar; gövdedeki rol yok sayılır', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: { username: 'sinsi', password: '1234', name: 'Sinsi', grade: 3, role: 'TEACHER' },
    });
    expect(response.statusCode).toBe(201);
    expect(response.json().user).toMatchObject({ role: 'STUDENT', grade: 3 });
  });

  it('PATCH /me sınıfı değiştirmez: öğretmenin sınıfı boş, öğrencininki aynı kalır', async () => {
    const teacher = await loginTeacher(ctx);
    const teacherResponse = await ctx.app.inject({
      method: 'PATCH',
      url: '/me',
      headers: bearer(teacher.token),
      payload: { name: 'Ayten Hoca', grade: 4, role: 'STUDENT' },
    });
    expect(teacherResponse.statusCode).toBe(200);
    expect(teacherResponse.json().user).toMatchObject({
      name: 'Ayten Hoca',
      role: 'TEACHER',
      grade: null,
    });

    const student = await registerUser(ctx.app);
    const studentResponse = await ctx.app.inject({
      method: 'PATCH',
      url: '/me',
      headers: bearer(student.token),
      payload: { name: 'Ayşe K', grade: 7 },
    });
    expect(studentResponse.json().user).toMatchObject({ grade: 3, role: 'STUDENT' });
  });

  it('veritabanı rol ile sınıfın uyumunu zorlar (users_role_grade_check)', async () => {
    const passwordHash = await hashPassword('1234');
    await expect(
      ctx.prisma.user.create({
        data: { username: 'hoca1', passwordHash, name: 'Hoca', role: 'TEACHER', grade: 3 },
      }),
    ).rejects.toThrow(/users_role_grade_check/);
    await expect(
      ctx.prisma.user.create({
        data: { username: 'ogr1', passwordHash, name: 'Öğrenci', role: 'STUDENT', grade: null },
      }),
    ).rejects.toThrow(/users_role_grade_check/);
  });
});
