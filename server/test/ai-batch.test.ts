import { describe, expect, it } from 'vitest';

import { pollBatches, submitBatch } from '../src/ai/batch.js';
import type { AiBatchResult } from '../src/ai/client.js';
import { fakeClient, fakeMessage, SAMPLE_INPUTS, testDeps } from './ai-fixtures.js';
import { useTestContext } from './helpers.js';

/** Toplu yapay zekâ çağrıları: custom_id eşlemesi (sırasız sonuçlar), tek tekrar, sahte mod. */
const ctx = useTestContext();

const BASE = SAMPLE_INPUTS['explain.wrong_answer'];
const item = (key: string, question: string) => ({ key, input: { ...BASE, question } });
const validOutput = JSON.stringify({
  explanations: [
    { optionIndex: 1, text: 'Göl metinde geçmiyor.' },
    { optionIndex: 2, text: 'Ev metinde geçmiyor.' },
  ],
});

function succeeded(customId: string, text?: string, stopReason?: string): AiBatchResult {
  return {
    custom_id: customId,
    result: { type: 'succeeded', message: fakeMessage({ text, stopReason }) },
  } as unknown as AiBatchResult;
}

describe('toplu iş: sahte mod', () => {
  it('sonuçlar hemen yazılır; her öğe için mode=mock kaydı', async () => {
    const deps = testDeps(ctx.prisma, null);
    const result = await submitBatch(deps, 'explain.wrong_answer', [
      item('q:1', 'Bir?'),
      item('q:2', 'İki?'),
    ]);
    expect(result).toMatchObject({ ok: true, itemCount: 2, rejected: [] });

    const items = await ctx.prisma.aiBatchItem.findMany();
    expect(items.every((row) => row.status === 'ok' && row.output !== null)).toBe(true);
    const batch = await ctx.prisma.aiBatch.findFirstOrThrow();
    expect(batch).toMatchObject({ status: 'collected', requestCount: 2 });
    expect(await ctx.prisma.aiRequest.count({ where: { mode: 'mock', batchId: batch.id } })).toBe(
      2,
    );
  });
});

describe('toplu iş: canlı', () => {
  it('sırasız sonuçlar custom_id ile eşlenir; başarısızlar bir kez tekrar denenir', async () => {
    let ids: string[] = [];
    const client = fakeClient({
      batchResults: (batchId, requests) => {
        // Öğeler ilk işteki sıralarıyla tanınır (tekrar denemede istek sırası farklıdır).
        if (batchId === 'msgbatch_test1') ids = requests.map((request) => request.custom_id);
        const [first, second, third] = ids;
        if (batchId === 'msgbatch_test1') {
          // Ters sırada: üçüncü başarılı, ikinci ret, birinci hata.
          return [
            succeeded(third!, validOutput),
            succeeded(second!, undefined, 'refusal'),
            {
              custom_id: first!,
              result: {
                type: 'errored',
                error: { type: 'error', error: { type: 'api_error', message: 'x' } },
              },
            } as unknown as AiBatchResult,
          ];
        }
        // Tekrar denemede: biri başarılı, diğerinin süresi doldu.
        return [
          { custom_id: second!, result: { type: 'expired' } } as unknown as AiBatchResult,
          succeeded(first!, validOutput),
        ];
      },
    });
    const deps = testDeps(ctx.prisma, client);
    const submitted = await submitBatch(deps, 'explain.wrong_answer', [
      item('q:1', 'Bir?'),
      item('q:2', 'İki?'),
      item('q:3', 'Üç?'),
    ]);
    expect(submitted).toMatchObject({ ok: true, batchId: 'msgbatch_test1', itemCount: 3 });

    // Toplu işte ret yedeği (fallbacks) gönderilmez; custom_id API kurallarına uyar.
    const sent = client.batchCalls[0]!;
    expect(sent).toHaveLength(3);
    for (const request of sent) {
      expect(request.custom_id).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
      expect(request.params).not.toHaveProperty('fallbacks');
      expect(request.params).not.toHaveProperty('betas');
    }

    const firstPoll = await pollBatches(deps);
    expect(firstPoll).toHaveLength(1);
    const byKey = Object.fromEntries(firstPoll[0]!.collected!.map((row) => [row.key, row]));
    expect(byKey['q:3']).toMatchObject({ status: 'ok', attempt: 1 });
    expect(byKey['q:3']?.output).toEqual(JSON.parse(validOutput));
    expect(byKey['q:2']).toMatchObject({ status: 'refused', errorCode: 'refusal' });
    expect(byKey['q:1']).toMatchObject({ status: 'error', errorCode: 'api_error' });

    // Başarısız iki öğe ikinci toplu işe taşındı.
    expect(client.batchCalls).toHaveLength(2);
    expect(client.batchCalls[1]!.map((request) => request.custom_id).sort()).toEqual(
      [sent[0]!.custom_id, sent[1]!.custom_id].sort(),
    );
    const retryBatch = await ctx.prisma.aiBatch.findUniqueOrThrow({
      where: { id: 'msgbatch_test2' },
    });
    expect(retryBatch).toMatchObject({ attempt: 2, requestCount: 2, status: 'in_progress' });

    await pollBatches(deps);
    const items = await ctx.prisma.aiBatchItem.findMany({ orderBy: { key: 'asc' } });
    expect(items.map((row) => [row.key, row.status, row.attempt, row.errorCode])).toEqual([
      ['q:1', 'ok', 2, null],
      ['q:2', 'error', 2, 'expired'],
      ['q:3', 'ok', 1, null],
    ]);
    // Üçüncü bir deneme yok.
    expect(client.batchCalls).toHaveLength(2);

    // Her sonuç için bir kayıt; başarılı olanın maliyeti toplu iş indirimli.
    const rows = await ctx.prisma.aiRequest.findMany({ where: { mode: 'batch' } });
    expect(rows).toHaveLength(5);
    const ok = rows.find((row) => row.subject === 'q:3')!;
    expect(Number(ok.costUsd)).toBeCloseTo(((1000 * 4 + 500 * 20) / 1_000_000) * 0.5, 6);
    expect(ok.batchId).toBe('msgbatch_test1');
  });

  it('kişisel veri içeren öğe gönderilmez, ret listesinde döner', async () => {
    const client = fakeClient({});
    const deps = testDeps(ctx.prisma, client);
    const result = await submitBatch(deps, 'explain.wrong_answer', [
      {
        ...item('q:1', 'demo.istanbul nereye gitti?'),
        person: { name: 'Işıl', username: 'demo.istanbul' },
      },
      item('q:2', 'İki?'),
    ]);
    expect(result).toMatchObject({
      ok: true,
      itemCount: 1,
      rejected: [{ key: 'q:1', errorCode: 'personal_data' }],
    });
    expect(client.batchCalls[0]).toHaveLength(1);
  });

  it('bütçe yetmezse toplu iş gönderilmez', async () => {
    const client = fakeClient({});
    const deps = testDeps(ctx.prisma, client, { AI_MONTHLY_BUDGET_USD: 0.001 });
    const result = await submitBatch(deps, 'explain.wrong_answer', [item('q:1', 'Bir?')]);
    expect(result).toEqual({ ok: false, reason: 'budget_exceeded', errorCode: 'monthly_budget' });
    expect(client.batchCalls).toHaveLength(0);
    expect(await ctx.prisma.aiBatch.count()).toBe(0);
  });
});
