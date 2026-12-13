import { describe, expect, it } from 'vitest';

import { mockOutput } from '../src/ai/mock.js';
import { costUsd, responseCost, ZERO_USAGE } from '../src/ai/pricing.js';
import { CHILD_TEXT_MAX_CHARS, findPersonalData, foldTurkish } from '../src/ai/privacy.js';
import { buildMessageParams, prepareInput, validateReply } from '../src/ai/request.js';
import { AI_TASK_NAMES, AI_TASKS, sentenceCount } from '../src/ai/tasks.js';
import { fakeMessage, SAMPLE_INPUTS } from './ai-fixtures.js';

const M = 1_000_000;

describe('fiyat hesabı', () => {
  it('girdi, çıktı, önbellek okuma ve yazma (5 dk 1,25×, 1 saat 2×)', () => {
    expect(
      costUsd(
        'claude-opus-5-5',
        { ...ZERO_USAGE, inputTokens: M, outputTokens: M },
        { batch: false },
      ),
    ).toBeCloseTo(24);
    expect(
      costUsd('claude-opus-5-5', { ...ZERO_USAGE, cacheReadTokens: M }, { batch: false }),
    ).toBeCloseTo(0.2);
    expect(
      costUsd('claude-opus-5-5', { ...ZERO_USAGE, cacheWrite5mTokens: M }, { batch: false }),
    ).toBeCloseTo(5);
    expect(
      costUsd('claude-opus-5-5', { ...ZERO_USAGE, cacheWrite1hTokens: M }, { batch: false }),
    ).toBeCloseTo(8);
    expect(
      costUsd(
        'claude-sonnet-5-5',
        { ...ZERO_USAGE, inputTokens: M, outputTokens: M, cacheReadTokens: M },
        { batch: false },
      ),
    ).toBeCloseTo(12.1);
    expect(
      costUsd(
        'claude-haiku-5-5',
        { ...ZERO_USAGE, inputTokens: M, outputTokens: M, cacheReadTokens: M },
        { batch: false },
      ),
    ).toBeCloseTo(0.61);
  });

  it('toplu işte bütün token türleri %50 indirimli', () => {
    const usage = {
      inputTokens: M,
      outputTokens: M,
      cacheReadTokens: M,
      cacheWrite5mTokens: M,
      cacheWrite1hTokens: 0,
    };
    expect(costUsd('claude-opus-5-5', usage, { batch: true })).toBeCloseTo(
      costUsd('claude-opus-5-5', usage, { batch: false }) / 2,
    );
  });

  it('API usage: önbellek yazma ayrıntısı yoksa 5 dakikalık sayılır', () => {
    const cost = responseCost(
      'claude-opus-5-5',
      {
        input_tokens: 0,
        output_tokens: 0,
        cache_read_input_tokens: null,
        cache_creation_input_tokens: M,
      },
      { batch: false },
    );
    expect(cost.costUsd).toBeCloseTo(5);
    expect(cost.usage.cacheWrite5mTokens).toBe(M);
  });

  it('ret yedeği devreye girince her deneme kendi modelinin fiyatıyla (usage.iterations)', () => {
    const entry = {
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
      cache_creation: null,
    };
    const cost = responseCost(
      'claude-opus-5-5',
      {
        input_tokens: 1000,
        output_tokens: 1000,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 0,
        iterations: [
          {
            ...entry,
            type: 'message',
            model: 'claude-opus-5-5',
            input_tokens: 1000,
            output_tokens: 0,
          },
          {
            ...entry,
            type: 'fallback_message',
            model: 'claude-opus-4-8',
            input_tokens: 1000,
            output_tokens: 1000,
          },
        ],
      },
      { batch: false },
    );
    expect(cost.costUsd).toBeCloseTo((1000 * 4 + 1000 * 5 + 1000 * 25) / M);
    expect(cost.usage.inputTokens).toBe(2000);
    expect(cost.unknownModels).toEqual([]);
  });

  it('tabloda olmayan model en pahalı satırla hesaplanır ve bildirilir', () => {
    const cost = responseCost(
      'claude-yeni-9',
      {
        input_tokens: M,
        output_tokens: M,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 0,
      },
      { batch: false },
    );
    expect(cost.costUsd).toBeCloseTo(30);
    expect(cost.unknownModels).toEqual(['claude-yeni-9']);
  });
});

describe('kişisel veri koruması', () => {
  const person = { name: 'Işıl Ayşe', username: 'demo.istanbul' };

  it('Türkçeye uygun büyük/küçük harf', () => {
    expect(foldTurkish('IŞIL')).toBe(foldTurkish('ışıl'));
    expect(foldTurkish('İSTANBUL')).toBe('istanbul');
    expect(foldTurkish('ILKER')).toBe(foldTurkish('İlker'));
  });

  it('noktalı kullanıcı adını bütün olarak yakalar, parçasını yakalamaz', () => {
    expect(findPersonalData({ a: 'demo.istanbul okudu' }, person)).toBe('username');
    expect(findPersonalData({ a: 'Kullanıcı: DEMO.İSTANBUL.' }, person)).toBe('username');
    expect(findPersonalData({ a: 'İstanbul çok güzel' }, person)).toBeNull();
    expect(findPersonalData({ a: 'demo istanbul' }, person)).toBeNull();
    expect(findPersonalData({ a: 'xdemo.istanbul' }, person)).toBeNull();
  });

  it('adı kelime kelime, iç içe veride ve satır başında da yakalar', () => {
    expect(findPersonalData({ a: ['Merhaba\nIŞIL'] }, person)).toBe('name');
    expect(findPersonalData({ a: { b: "ayşe'nin kitabı" } }, person)).toBe('name');
    expect(findPersonalData({ ayse: 1 }, { name: 'Ayşe', username: 'x.y' })).toBeNull();
    expect(findPersonalData({ ayşe: 1 }, { name: 'Ayşe', username: 'x.y' })).toBe('name');
  });

  it('kısa adı başka kelimenin içinde yakalamaz', () => {
    const ali = { name: 'Ali', username: 'ali.k' };
    expect(findPersonalData({ a: 'Alışveriş yaptık, Kalimera' }, ali)).toBeNull();
    expect(findPersonalData({ a: "Ali'nin kedisi" }, ali)).toBe('name');
  });

  it('girdide ad geçerse personal_data; çocuk metni yalnızca izinli görevlere ve sınırlı', () => {
    const summary = {
      ...SAMPLE_INPUTS['feedback.summary'],
      childText: 'Ben Işıl, serçeyi sevdim.',
    };
    expect(prepareInput('feedback.summary', summary, person)).toEqual({
      ok: false,
      errorCode: 'personal_data',
    });

    const long = {
      ...SAMPLE_INPUTS['feedback.summary'],
      childText: 'a'.repeat(CHILD_TEXT_MAX_CHARS + 1),
    };
    expect(prepareInput('feedback.summary', long, undefined)).toEqual({
      ok: false,
      errorCode: 'invalid_input',
    });

    const report = { ...SAMPLE_INPUTS['report.weekly'], childText: 'serbest metin' };
    expect(prepareInput('report.weekly', report, undefined)).toEqual({
      ok: false,
      errorCode: 'invalid_input',
    });
    expect(
      prepareInput('report.weekly', { ...SAMPLE_INPUTS['report.weekly'], name: 'Işıl' }, undefined)
        .ok,
    ).toBe(false);

    expect(prepareInput('report.weekly', SAMPLE_INPUTS['report.weekly'], person).ok).toBe(true);
  });
});

describe('görevler ve istek', () => {
  it('her görevin sahte çıktısı şemasına ve ek kontrolüne uyar', () => {
    for (const name of AI_TASK_NAMES) {
      const input = AI_TASKS[name].input.parse(SAMPLE_INPUTS[name]);
      const reply = validateReply(
        name,
        fakeMessage({ text: JSON.stringify(mockOutput(name, input as never)) }),
        input,
      );
      expect(reply, name).toMatchObject({ status: 'ok' });
    }
  });

  it('istek: önbelleğe alınan istem, efor ve JSON şeması', () => {
    const params = buildMessageParams(
      'explain.wrong_answer',
      'claude-opus-5-5',
      SAMPLE_INPUTS['explain.wrong_answer'],
    );
    expect(params.system).toEqual([
      expect.objectContaining({ type: 'text', cache_control: { type: 'ephemeral' } }),
    ]);
    expect(params.output_config?.effort).toBe('low');
    expect(params.output_config?.format?.type).toBe('json_schema');
    expect(JSON.stringify(params)).not.toMatch(/temperature|top_p|top_k|thinking/);
  });

  it('cümle sayısı', () => {
    expect(sentenceCount('Bir. İki! Üç?')).toBe(3);
    expect(sentenceCount('Tek cümle')).toBe(1);
    expect(sentenceCount('Hmm… peki.')).toBe(2);
  });
});

describe('yanıt doğrulama', () => {
  const input = SAMPLE_INPUTS['explain.wrong_answer'];
  const good = {
    explanations: [
      { optionIndex: 1, text: 'Göl metinde yok.' },
      { optionIndex: 2, text: 'Ev metinde yok.' },
    ],
  };

  it('önce ret: içerik boş da olsa refused ve kategori', () => {
    expect(
      validateReply(
        'explain.wrong_answer',
        fakeMessage({ stopReason: 'refusal', category: 'cyber' }),
        input,
      ),
    ).toEqual({
      status: 'refused',
      errorCode: 'cyber',
    });
    expect(
      validateReply('explain.wrong_answer', fakeMessage({ stopReason: 'refusal' }), input),
    ).toEqual({
      status: 'refused',
      errorCode: 'refusal',
    });
  });

  it('yarıda kesilen, JSON olmayan ve şemaya uymayan yanıt kullanılmaz', () => {
    const run = (text: string, stopReason?: string) =>
      validateReply('explain.wrong_answer', fakeMessage({ text, stopReason }), input);
    expect(run(JSON.stringify(good), 'max_tokens')).toEqual({
      status: 'invalid_output',
      errorCode: 'max_tokens',
    });
    expect(run('Açıklamalar şöyle')).toEqual({ status: 'invalid_output', errorCode: 'json' });
    expect(run(JSON.stringify({ explanations: 'yok' }))).toEqual({
      status: 'invalid_output',
      errorCode: 'schema',
    });
    expect(run(JSON.stringify({ ...good, extra: 1 }))).toEqual({
      status: 'invalid_output',
      errorCode: 'schema',
    });
    expect(run(JSON.stringify(good))).toEqual({ status: 'ok', output: good });
  });

  it('explain.wrong_answer: her yanlış şık için tam bir açıklama, en fazla 2 cümle', () => {
    const run = (output: unknown) =>
      validateReply('explain.wrong_answer', fakeMessage({ text: JSON.stringify(output) }), input);
    expect(run({ explanations: [good.explanations[0]] })).toMatchObject({ errorCode: 'check' });
    expect(
      run({ explanations: [...good.explanations, { optionIndex: 0, text: 'Doğru.' }] }),
    ).toMatchObject({ errorCode: 'check' });
    expect(run({ explanations: [good.explanations[0], good.explanations[0]] })).toMatchObject({
      errorCode: 'check',
    });
    expect(
      run({ explanations: [good.explanations[0], { optionIndex: 2, text: 'Bir. İki. Üç.' }] }),
    ).toMatchObject({ errorCode: 'check' });
  });
});
