import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';

import { FALLBACK_BETA, runTask } from '../src/ai/run.js';
import { periodStarts } from '../src/lib/periods.js';
import { fakeClient, fakeMessage, SAMPLE_INPUTS, testDeps } from './ai-fixtures.js';
import { useTestContext } from './helpers.js';

/** Canlı yapay zekâ çağrısı: kayıt, bütçe, günlük sınır, kişisel veri, ret ve şema (ağsız). */
const ctx = useTestContext();

const PIRIL = SAMPLE_INPUTS['piril.message'];
const okPiril = () => fakeMessage({ text: JSON.stringify({ message: 'Harika gidiyorsun!' }) });

async function createStudent(name = 'Işıl', username = 'demo.istanbul') {
  return ctx.prisma.user.create({ data: { name, username, passwordHash: 'x', grade: 3 } });
}

async function insertSpend(costUsd: number, createdAt = new Date(), mode = 'live') {
  await ctx.prisma.aiRequest.create({
    data: {
      task: 'report.weekly',
      promptVersion: 'v1',
      model: 'claude-opus-5-5',
      effort: 'medium',
      mode,
      costUsd,
      status: 'ok',
      subject: 'test:spend',
      createdAt,
    },
  });
}

describe('runTask: sahte mod', () => {
  it('ağsız, şemaya uyan çıktı; mode=mock, maliyet 0, v_ai_cost_monthly dışında', async () => {
    const deps = testDeps(ctx.prisma, null);
    const result = await runTask(deps, 'piril.message', PIRIL, { subject: 'piril:streak' });
    expect(result.ok).toBe(true);

    const rows = await ctx.prisma.aiRequest.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      mode: 'mock',
      model: 'mock',
      status: 'ok',
      promptVersion: 'v1',
    });
    expect(Number(rows[0]?.costUsd)).toBe(0);
    const view = await ctx.prisma.$queryRaw<unknown[]>`SELECT * FROM "v_ai_cost_monthly"`;
    expect(view).toHaveLength(0);
  });
});

describe('runTask: canlı', () => {
  it('istek ret yedeğiyle gider; maliyet, süre ve yanıtı veren model kaydedilir', async () => {
    const client = fakeClient({
      replies: [
        fakeMessage({
          text: JSON.stringify({ message: 'Harika gidiyorsun!' }),
          model: 'claude-opus-5-5',
          usage: { input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 2000 },
        }),
      ],
    });
    const deps = testDeps(ctx.prisma, client);
    const result = await runTask(deps, 'piril.message', PIRIL, { subject: 'piril:streak' });
    expect(result).toMatchObject({ ok: true, output: { message: 'Harika gidiyorsun!' } });

    const params = client.messageCalls[0];
    expect(params?.betas).toEqual([FALLBACK_BETA]);
    expect(params?.fallbacks).toBe('default');
    expect(params?.output_config?.effort).toBe('low');

    const row = await ctx.prisma.aiRequest.findFirstOrThrow();
    expect(row).toMatchObject({
      task: 'piril.message',
      mode: 'live',
      model: 'claude-opus-5-5',
      status: 'ok',
      inputTokens: 1000,
      outputTokens: 500,
      cacheReadTokens: 2000,
      subject: 'piril:streak',
    });
    expect(Number(row.costUsd)).toBeCloseTo((1000 * 4 + 500 * 20 + 2000 * 0.2) / 1_000_000, 6);
    expect(row.latencyMs).not.toBeNull();

    const [view] = await ctx.prisma.$queryRaw<{ task: string; request_count: number }[]>`
      SELECT "task", "request_count" FROM "v_ai_cost_monthly"`;
    expect(view).toMatchObject({ task: 'piril.message', request_count: 1 });
  });

  it('ret: içerik okunmaz, refused ve kategori kaydedilir', async () => {
    const client = fakeClient({
      replies: [fakeMessage({ stopReason: 'refusal', category: 'cyber' })],
    });
    const result = await runTask(testDeps(ctx.prisma, client), 'piril.message', PIRIL, {
      subject: 's',
    });
    expect(result).toEqual({ ok: false, reason: 'refused', errorCode: 'cyber' });
    const row = await ctx.prisma.aiRequest.findFirstOrThrow();
    expect(row).toMatchObject({ status: 'refused', errorCode: 'cyber' });
    expect(Number(row.costUsd)).toBeGreaterThan(0);
  });

  it('şemaya uymayan yanıt kullanılmaz', async () => {
    const client = fakeClient({ replies: [fakeMessage({ text: '{"mesaj": "Merhaba"}' })] });
    const result = await runTask(testDeps(ctx.prisma, client), 'piril.message', PIRIL, {
      subject: 's',
    });
    expect(result).toEqual({ ok: false, reason: 'invalid_output', errorCode: 'schema' });
  });

  it('API hatası fırlatılmaz; tipli hata olarak döner ve kaydedilir', async () => {
    const client = fakeClient({
      replies: [new Anthropic.APIConnectionError({ message: 'ağ yok' }), new Error('beklenmeyen')],
    });
    const deps = testDeps(ctx.prisma, client);
    expect(await runTask(deps, 'piril.message', PIRIL, { subject: 's' })).toEqual({
      ok: false,
      reason: 'error',
      errorCode: 'connection',
    });
    expect(await runTask(deps, 'piril.message', PIRIL, { subject: 's' })).toEqual({
      ok: false,
      reason: 'error',
      errorCode: 'internal',
    });
    expect(await ctx.prisma.aiRequest.count({ where: { status: 'error' } })).toBe(2);
  });

  it('yalnızca toplu görev canlı çalışmaz', async () => {
    const client = fakeClient({});
    const result = await runTask(
      testDeps(ctx.prisma, client),
      'explain.wrong_answer',
      SAMPLE_INPUTS['explain.wrong_answer'],
      { subject: 's' },
    );
    expect(result).toEqual({ ok: false, reason: 'error', errorCode: 'not_live_task' });
    expect(client.messageCalls).toHaveLength(0);
  });
});

describe('bütçe koruması', () => {
  it('bu ayki harcama + tahmin bütçeyi aşarsa çağrı yapılmaz', async () => {
    await insertSpend(24.99);
    const client = fakeClient({ replies: [okPiril()] });
    const result = await runTask(testDeps(ctx.prisma, client), 'piril.message', PIRIL, {
      subject: 's',
    });
    expect(result).toEqual({ ok: false, reason: 'budget_exceeded', errorCode: 'monthly_budget' });
    expect(client.messageCalls).toHaveLength(0);
    expect(await ctx.prisma.aiRequest.count({ where: { status: 'budget_exceeded' } })).toBe(1);
  });

  it("%80'i geçince uyarı loglanır, çağrı yapılır", async () => {
    await insertSpend(20.5);
    const client = fakeClient({ replies: [okPiril()] });
    const deps = testDeps(ctx.prisma, client);
    expect((await runTask(deps, 'piril.message', PIRIL, { subject: 's' })).ok).toBe(true);
    expect(deps.warnings.some((warning) => warning.includes('bütçesinin'))).toBe(true);
  });

  it('geçen ayın harcaması ve sahte çağrılar sayılmaz', async () => {
    const lastMonth = new Date(`${periodStarts('month', new Date()).current}T00:00:00Z`);
    lastMonth.setUTCDate(lastMonth.getUTCDate() - 2);
    await insertSpend(100, lastMonth);
    const client = fakeClient({ replies: [okPiril()] });
    const deps = testDeps(ctx.prisma, client);
    expect((await runTask(deps, 'piril.message', PIRIL, { subject: 's' })).ok).toBe(true);
    expect(deps.warnings).toHaveLength(0);
  });
});

describe('öğrenci başına günlük sınır', () => {
  it('sınırdan sonraki canlı çağrı budget_exceeded (daily_limit); başka öğrenci etkilenmez', async () => {
    const student = await createStudent();
    const other = await createStudent('Can', 'can.k');
    const user = { id: student.id, name: student.name, username: student.username };
    const client = fakeClient({ replies: [okPiril(), okPiril(), okPiril()] });
    const deps = testDeps(ctx.prisma, client, { AI_LIVE_DAILY_PER_USER: 2 });

    expect((await runTask(deps, 'piril.message', PIRIL, { subject: 's', user })).ok).toBe(true);
    expect((await runTask(deps, 'piril.message', PIRIL, { subject: 's', user })).ok).toBe(true);
    expect(await runTask(deps, 'piril.message', PIRIL, { subject: 's', user })).toEqual({
      ok: false,
      reason: 'budget_exceeded',
      errorCode: 'daily_limit',
    });
    const otherUser = { id: other.id, name: other.name, username: other.username };
    expect(
      (await runTask(deps, 'piril.message', PIRIL, { subject: 's', user: otherUser })).ok,
    ).toBe(true);
    expect(client.messageCalls).toHaveLength(3);
    expect(await ctx.prisma.aiRequest.count({ where: { userId: student.id } })).toBe(3);
  });

  it('kullanıcı silinince kayıt kalır, user_id boşalır', async () => {
    const student = await createStudent();
    const deps = testDeps(ctx.prisma, null);
    const user = { id: student.id, name: student.name, username: student.username };
    await runTask(deps, 'piril.message', PIRIL, { subject: 's', user });
    await ctx.prisma.user.delete({ where: { id: student.id } });
    const row = await ctx.prisma.aiRequest.findFirstOrThrow();
    expect(row.userId).toBeNull();
  });
});

describe('kişisel veri koruması', () => {
  it("girdide öğrencinin adı ya da kullanıcı adı varsa API'ye gitmez", async () => {
    const student = await createStudent();
    const user = { id: student.id, name: student.name, username: student.username };
    const client = fakeClient({});
    const deps = testDeps(ctx.prisma, client);

    const withName = {
      ...SAMPLE_INPUTS['feedback.summary'],
      childText: 'Ben IŞIL, serçeyi sevdim.',
    };
    const withUsername = { ...SAMPLE_INPUTS['feedback.summary'], childText: 'adım demo.istanbul' };
    for (const input of [withName, withUsername]) {
      expect(await runTask(deps, 'feedback.summary', input, { subject: 's', user })).toEqual({
        ok: false,
        reason: 'error',
        errorCode: 'personal_data',
      });
    }
    expect(client.messageCalls).toHaveLength(0);
    const rows = await ctx.prisma.aiRequest.findMany();
    expect(
      rows.every((row) => row.errorCode === 'personal_data' && row.userId === student.id),
    ).toBe(true);
  });
});
