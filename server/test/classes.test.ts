import { describe, expect, it } from 'vitest';

import { JOIN_CODE_ALPHABET, generateJoinCode, normalizeJoinCode } from '../src/lib/join-code.js';
import { bearer, loginTeacher, registerUser, storyAt, useTestContext } from './helpers.js';

const ctx = useTestContext();

type ApiClass = {
  id: string;
  name: string;
  gradeLevel: number | null;
  joinCode: string;
  archived: boolean;
  memberCount: number;
};

function call(
  token: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  payload?: object,
) {
  return ctx.app.inject({ method, url, headers: bearer(token), payload });
}

async function createClass(token: string, payload: object = { name: '4-A Okuma', gradeLevel: 4 }) {
  const response = await call(token, 'POST', '/teacher/classes', payload);
  expect(response.statusCode).toBe(201);
  return response.json<{ class: ApiClass }>().class;
}

/** `extra` gövdeye eklenir; varsayılanı onay verilmiş katılmadır. */
function join(token: string, code: string, extra: object = { consent: true }) {
  return call(token, 'POST', '/me/classes/join', { code, ...extra });
}

describe('katılım kodu', () => {
  it('6 karakter, benzer görünen karakter yok', () => {
    for (let i = 0; i < 200; i++) {
      const code = generateJoinCode();
      expect(code).toMatch(/^[A-HJKMNP-Z2-9]{6}$/);
    }
    expect(JOIN_CODE_ALPHABET).not.toMatch(/[01OIL]/);
  });

  it('büyük/küçük harfe duyarsız; boşluk ve tire yok sayılır', () => {
    expect(normalizeJoinCode(' ktp-4aa ')).toBe('KTP4AA');
    expect(normalizeJoinCode('ktp 4 a a')).toBe('KTP4AA');
  });
});

describe('öğretmenin sınıfları', () => {
  it('sınıf açar, listeler, adını değiştirir ve arşivler', async () => {
    const { token } = await loginTeacher(ctx);
    const created = await createClass(token);
    expect(created).toMatchObject({
      name: '4-A Okuma',
      gradeLevel: 4,
      archived: false,
      memberCount: 0,
    });
    expect(created.joinCode).toMatch(/^[A-HJKMNP-Z2-9]{6}$/);
    await createClass(token, { name: 'Kurs grubu' });

    const list = await call(token, 'GET', '/teacher/classes');
    expect(
      list
        .json()
        .classes.map((item: ApiClass) => item.name)
        .sort(),
    ).toEqual(['4-A Okuma', 'Kurs grubu']);

    const renamed = await call(token, 'PATCH', `/teacher/classes/${created.id}`, {
      name: '4-B Okuma',
    });
    expect(renamed.json().class).toMatchObject({ name: '4-B Okuma', archived: false });

    const archived = await call(token, 'PATCH', `/teacher/classes/${created.id}`, {
      archived: true,
    });
    expect(archived.json().class.archived).toBe(true);

    const visible = await call(token, 'GET', '/teacher/classes');
    expect(visible.json().classes.map((item: ApiClass) => item.name)).toEqual(['Kurs grubu']);
    const all = await call(token, 'GET', '/teacher/classes?archived=1');
    expect(all.json().classes).toHaveLength(2);

    const restored = await call(token, 'PATCH', `/teacher/classes/${created.id}`, {
      archived: false,
    });
    expect(restored.json().class.archived).toBe(false);
  });

  it('geçersiz adı ve sınıf düzeyini reddeder', async () => {
    const { token } = await loginTeacher(ctx);
    for (const payload of [{ name: '' }, { name: 'x'.repeat(41) }, { name: 'A', gradeLevel: 9 }]) {
      const response = await call(token, 'POST', '/teacher/classes', payload);
      expect(response.statusCode).toBe(400);
    }
  });

  it('başka öğretmenin sınıfı 404 döner', async () => {
    const owner = await loginTeacher(ctx, { username: 'hoca.a' });
    const other = await loginTeacher(ctx, { username: 'hoca.b' });
    const created = await createClass(owner.token);

    const requests = [
      call(other.token, 'GET', `/teacher/classes/${created.id}`),
      call(other.token, 'PATCH', `/teacher/classes/${created.id}`, { name: 'Benim' }),
      call(other.token, 'POST', `/teacher/classes/${created.id}/code`),
      call(other.token, 'DELETE', `/teacher/classes/${created.id}/members/x`),
    ];
    for (const response of await Promise.all(requests)) expect(response.statusCode).toBe(404);

    const otherList = await call(other.token, 'GET', '/teacher/classes?archived=1');
    expect(otherList.json().classes).toEqual([]);
    const unchanged = await call(owner.token, 'GET', `/teacher/classes/${created.id}`);
    expect(unchanged.json().class.name).toBe('4-A Okuma');
  });

  it('kod yenilenince eski kod çalışmaz, yenisi çalışır; üyeler sınıfta kalır', async () => {
    const teacher = await loginTeacher(ctx);
    const created = await createClass(teacher.token);
    const ayse = await registerUser(ctx.app);
    expect((await join(ayse.token, created.joinCode)).statusCode).toBe(200);

    const regenerated = await call(teacher.token, 'POST', `/teacher/classes/${created.id}/code`);
    const newCode = regenerated.json<{ class: ApiClass }>().class.joinCode;
    expect(newCode).not.toBe(created.joinCode);
    expect(regenerated.json().class.memberCount).toBe(1);

    const ali = await registerUser(ctx.app, { username: 'ali', name: 'Ali' });
    const oldCode = await join(ali.token, created.joinCode);
    expect(oldCode.statusCode).toBe(404);
    expect(oldCode.json().code).toBe('INVALID_JOIN_CODE');
    expect((await join(ali.token, newCode)).statusCode).toBe(200);
  });
});

describe('sınıfa katılma', () => {
  it('öğrenci kodla katılır; öğretmen onu üye listesinde görür', async () => {
    const teacher = await loginTeacher(ctx);
    const created = await createClass(teacher.token);
    const ayse = await registerUser(ctx.app);
    const readAt = new Date('2026-12-01T10:00:00Z');
    await ctx.prisma.readingSession.create({
      data: { userId: ayse.user.id, textId: storyAt('istanbul', 1).textId, startedAt: readAt },
    });

    const code = `${created.joinCode.slice(0, 3).toLowerCase()}-${created.joinCode.slice(3)}`;
    const response = await join(ayse.token, ` ${code} `);
    expect(response.statusCode).toBe(200);
    expect(response.json().class).toMatchObject({
      id: created.id,
      name: '4-A Okuma',
      teacherName: 'Ayten Öğretmen',
    });

    const detail = await call(teacher.token, 'GET', `/teacher/classes/${created.id}`);
    expect(detail.json().class.memberCount).toBe(1);
    expect(detail.json().members).toEqual([
      {
        id: ayse.user.id,
        name: 'Ayşe',
        username: 'ayse',
        grade: 3,
        joinedAt: expect.any(String),
        lastReadAt: readAt.toISOString(),
      },
    ]);

    const mine = await call(ayse.token, 'GET', '/me/classes');
    expect(mine.json().classes).toEqual([
      {
        id: created.id,
        name: '4-A Okuma',
        teacherName: 'Ayten Öğretmen',
        joinedAt: expect.any(String),
      },
    ]);
  });

  it('yanlış kod 404 döner', async () => {
    const ayse = await registerUser(ctx.app);
    for (const code of ['ZZZZZZ', 'abc', '0O1IL0']) {
      const response = await join(ayse.token, code);
      expect(response.statusCode).toBe(404);
      expect(response.json().code).toBe('INVALID_JOIN_CODE');
    }
  });

  it('arşivlenmiş sınıfa katılınamaz', async () => {
    const teacher = await loginTeacher(ctx);
    const created = await createClass(teacher.token);
    await call(teacher.token, 'PATCH', `/teacher/classes/${created.id}`, { archived: true });
    const ayse = await registerUser(ctx.app);

    const response = await join(ayse.token, created.joinCode);
    expect(response.statusCode).toBe(409);
    expect(response.json().code).toBe('CLASS_ARCHIVED');
  });

  it('aynı sınıfa ikinci kez katılmak hata vermez, tek üyelik kalır', async () => {
    const teacher = await loginTeacher(ctx);
    const created = await createClass(teacher.token);
    const ayse = await registerUser(ctx.app);

    const first = await join(ayse.token, created.joinCode);
    const second = await join(ayse.token, created.joinCode);
    expect(second.statusCode).toBe(200);
    expect(second.json().class).toEqual(first.json().class);
    expect(await ctx.prisma.classMember.count()).toBe(1);
  });

  it('onay verilmeden katılınamaz', async () => {
    const teacher = await loginTeacher(ctx);
    const created = await createClass(teacher.token);
    const ayse = await registerUser(ctx.app);

    for (const extra of [{ consent: false }, {}, { consent: 'true' }]) {
      const response = await join(ayse.token, created.joinCode, extra);
      expect(response.statusCode).toBe(400);
      expect(response.json().fieldErrors.consent).toMatch(/onay/);
    }
    expect(await ctx.prisma.classMember.count()).toBe(0);
  });

  it('öğrenci başına 15 dakikada 10 deneme; sonra 429', async () => {
    const ayse = await registerUser(ctx.app);
    for (let i = 0; i < 10; i++) expect((await join(ayse.token, 'ZZZZZZ')).statusCode).toBe(404);
    const blocked = await join(ayse.token, 'ZZZZZZ');
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().code).toBe('RATE_LIMITED');

    // Sayaç kullanıcıya özeldir: başka öğrenci etkilenmez.
    const ali = await registerUser(ctx.app, { username: 'ali', name: 'Ali' });
    expect((await join(ali.token, 'ZZZZZZ')).statusCode).toBe(404);
  });

  it('öğretmen hiçbir sınıfa üye olamaz', async () => {
    const owner = await loginTeacher(ctx, { username: 'hoca.a' });
    const other = await loginTeacher(ctx, { username: 'hoca.b' });
    const created = await createClass(owner.token);

    const response = await join(other.token, created.joinCode);
    expect(response.statusCode).toBe(403);
    expect(await ctx.prisma.classMember.count()).toBe(0);
  });
});

describe('üye çıkarma', () => {
  it('öğrenciyi sınıftan çıkarır; öğrencinin verisi silinmez', async () => {
    const teacher = await loginTeacher(ctx);
    const created = await createClass(teacher.token);
    const ayse = await registerUser(ctx.app);
    await join(ayse.token, created.joinCode);
    await ctx.prisma.readingSession.create({
      data: { userId: ayse.user.id, textId: storyAt('istanbul', 1).textId },
    });

    const removed = await call(
      teacher.token,
      'DELETE',
      `/teacher/classes/${created.id}/members/${ayse.user.id}`,
    );
    expect(removed.statusCode).toBe(204);

    const detail = await call(teacher.token, 'GET', `/teacher/classes/${created.id}`);
    expect(detail.json().members).toEqual([]);
    expect((await call(ayse.token, 'GET', '/me/classes')).json().classes).toEqual([]);
    expect(await ctx.prisma.user.count({ where: { id: ayse.user.id } })).toBe(1);
    expect(await ctx.prisma.readingSession.count({ where: { userId: ayse.user.id } })).toBe(1);
  });

  it('öğretmen silinince sınıfları, öğrenci silinince üyelikleri silinir (cascade)', async () => {
    const teacher = await loginTeacher(ctx);
    const created = await createClass(teacher.token);
    const ayse = await registerUser(ctx.app);
    const ali = await registerUser(ctx.app, { username: 'ali', name: 'Ali' });
    await join(ayse.token, created.joinCode);
    await join(ali.token, created.joinCode);

    await ctx.prisma.user.delete({ where: { id: ayse.user.id } });
    expect(await ctx.prisma.classMember.count()).toBe(1);

    await ctx.prisma.user.delete({ where: { id: teacher.user.id } });
    expect(await ctx.prisma.class.count()).toBe(0);
    expect(await ctx.prisma.classMember.count()).toBe(0);
    expect(await ctx.prisma.user.count({ where: { id: ali.user.id } })).toBe(1);
  });
});
