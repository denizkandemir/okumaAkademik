/**
 * Yapay zekâ görevleri. Her görevin modeli (ortam değişkeniyle değiştirilebilir), eforu,
 * `max_tokens` sınırı, sürümlü istem dosyası (src/ai/prompts/<görev>.<sürüm>.md), girdi ve çıktı
 * şeması burada durur.
 *
 * Girdi şemaları `.strict()`: girdi yalnızca bu alanlarla kurulabilir (sınıf grubu, seviye,
 * sayılar ve bizim içeriğimiz). Çocuğun yazdığı serbest metin (`childText`) yalnızca
 * `acceptsChildText` görevlerinde vardır ve uzunluğu sınırlıdır. Şemalar şimdilik en küçük
 * hâlleriyle; görevi kullanan aşama (A3-A6) genişletir ve istem sürümünü artırır.
 */
import { z } from 'zod';

import type { AiModelSetting } from '../config.js';
import { GradeBand } from '../generated/prisma/enums.js';
import { CHILD_TEXT_MAX_CHARS } from './privacy.js';

export const DEFAULT_AI_MODEL = 'claude-opus-5-5';

export type AiEffort = 'low' | 'medium' | 'high';
export type AiCallMode = 'live' | 'batch';

type TaskDefinition<I extends z.ZodType, O extends z.ZodType> = {
  /** Modeli belirleyen ayar; null ise her zaman varsayılan model. */
  modelSetting: AiModelSetting | null;
  effort: AiEffort;
  /** Opus 5.5'te düşünme kapatılamaz ve bu sınıra dahildir; kısa işlerde de pay bırakılır. */
  maxTokens: number;
  /** Görevin çalışabildiği yollar: canlı (runTask) ve/veya toplu (submitBatch). */
  modes: readonly AiCallMode[];
  acceptsChildText: boolean;
  promptVersion: string;
  input: I;
  output: O;
  /** Şemanın ifade edemediği, girdiye bağlı kontroller; sorun varsa açıklaması, yoksa null. */
  check?: (output: z.infer<O>, input: z.infer<I>) => string | null;
};

function defineTask<I extends z.ZodType, O extends z.ZodType>(
  task: TaskDefinition<I, O>,
): TaskDefinition<I, O> {
  return task;
}

const gradeBand = z.enum(GradeBand);
const level = z.number().int().min(1).max(3);
const childText = z.string().trim().min(1).max(CHILD_TEXT_MAX_CHARS);
const shortText = (max: number) => z.string().trim().min(1).max(max);

/** Cümle sayısı: . ! ? … ile biten parçalar (sondaki noktalama yoksa da bir cümle sayılır). */
export function sentenceCount(text: string): number {
  return text
    .split(/[.!?…]+/)
    .map((part) => part.trim())
    .filter(Boolean).length;
}

const question = z
  .object({
    prompt: shortText(300),
    options: z.array(shortText(160)).min(3).max(4),
    correctIndex: z.number().int().min(0).max(3),
  })
  .strict();

export const AI_TASKS = {
  /** Bağlantı denemesi (npm run ai:ping). */
  'ai.ping': defineTask({
    modelSetting: null,
    effort: 'low',
    maxTokens: 1024,
    modes: ['live'],
    acceptsChildText: false,
    promptVersion: 'v1',
    input: z.object({}).strict(),
    output: z.object({ pong: z.literal(true) }).strict(),
  }),
  /** Okuma metni ve soruları üretimi (A3). */
  'content.generate': defineTask({
    modelSetting: 'AI_MODEL_CONTENT',
    effort: 'medium',
    maxTokens: 16000,
    modes: ['batch'],
    acceptsChildText: false,
    promptVersion: 'v1',
    input: z
      .object({
        gradeBand,
        level,
        topic: shortText(120),
        wordCount: z.number().int().min(30).max(800),
        questionCount: z.number().int().min(1).max(10),
      })
      .strict(),
    output: z
      .object({
        title: shortText(80),
        body: shortText(6000),
        questions: z.array(question).min(1).max(10),
      })
      .strict(),
  }),
  /** Üretilen içeriğin ikinci yapay zekâ incelemesi (A3). Puanlar 1-5. */
  'content.review': defineTask({
    modelSetting: 'AI_MODEL_CONTENT',
    effort: 'medium',
    maxTokens: 8000,
    modes: ['batch'],
    acceptsChildText: false,
    promptVersion: 'v1',
    input: z
      .object({
        gradeBand,
        title: shortText(80),
        body: shortText(6000),
        questions: z.array(question).min(1).max(10),
      })
      .strict(),
    output: z
      .object({
        scores: z
          .object({
            ageFit: z.number().int().min(1).max(5),
            accuracy: z.number().int().min(1).max(5),
            singleAnswer: z.number().int().min(1).max(5),
            turkish: z.number().int().min(1).max(5),
            examFit: z.number().int().min(1).max(5),
          })
          .strict(),
        verdict: z.enum(['approve', 'reject']),
        notes: z.array(shortText(300)).max(10),
      })
      .strict(),
  }),
  /** Haftalık uyarlanabilir plan (A4). Önerisi koddaki kurallarla doğrulanır. */
  'plan.weekly': defineTask({
    modelSetting: 'AI_MODEL_PLAN',
    effort: 'medium',
    maxTokens: 8000,
    modes: ['live', 'batch'],
    acceptsChildText: false,
    promptVersion: 'v1',
    input: z
      .object({
        gradeBand,
        level,
        wordsPerMinute: z.number().nonnegative(),
        comprehensionPercent: z.number().min(0).max(100),
        activeDays: z.number().int().min(0).max(7),
      })
      .strict(),
    output: z
      .object({
        focus: shortText(200),
        items: z
          .array(
            z.object({ exercise: shortText(40), count: z.number().int().min(1).max(14) }).strict(),
          )
          .min(1)
          .max(10),
      })
      .strict(),
  }),
  /** Haftalık rapor (A5). */
  'report.weekly': defineTask({
    modelSetting: 'AI_MODEL_REPORT',
    effort: 'medium',
    maxTokens: 8000,
    modes: ['batch'],
    acceptsChildText: false,
    promptVersion: 'v1',
    input: z
      .object({
        gradeBand,
        level,
        readingMinutes: z.number().nonnegative(),
        wordsPerMinute: z.number().nonnegative(),
        comprehensionPercent: z.number().min(0).max(100),
        activeDays: z.number().int().min(0).max(7),
      })
      .strict(),
    output: z
      .object({
        summary: shortText(600),
        highlights: z.array(shortText(200)).max(5),
        nextStep: shortText(300),
      })
      .strict(),
  }),
  /** Aylık rapor (A5). */
  'report.monthly': defineTask({
    modelSetting: 'AI_MODEL_REPORT',
    effort: 'medium',
    maxTokens: 8000,
    modes: ['batch'],
    acceptsChildText: false,
    promptVersion: 'v1',
    input: z
      .object({
        gradeBand,
        level,
        readingMinutes: z.number().nonnegative(),
        wordsPerMinute: z.number().nonnegative(),
        comprehensionPercent: z.number().min(0).max(100),
        activeDays: z.number().int().min(0).max(31),
      })
      .strict(),
    output: z
      .object({
        summary: shortText(900),
        highlights: z.array(shortText(200)).max(6),
        nextStep: shortText(300),
      })
      .strict(),
  }),
  /** Pırıl'ın bağlama özel kısa mesajı (A6). Çocuğun adı cihazda yerine konur. */
  'piril.message': defineTask({
    modelSetting: 'AI_MODEL_PIRIL',
    effort: 'low',
    maxTokens: 4000,
    modes: ['live', 'batch'],
    acceptsChildText: false,
    promptVersion: 'v1',
    input: z
      .object({
        gradeBand,
        situation: z.enum(['lesson_done', 'streak', 'comeback', 'exercise_done']),
        streakDays: z.number().int().min(0).optional(),
      })
      .strict(),
    output: z.object({ message: shortText(200) }).strict(),
  }),
  /** Çocuğun özetine geri bildirim (A6). */
  'feedback.summary': defineTask({
    modelSetting: 'AI_MODEL_FEEDBACK',
    effort: 'low',
    maxTokens: 4000,
    modes: ['live'],
    acceptsChildText: true,
    promptVersion: 'v1',
    input: z.object({ gradeBand, textTitle: shortText(80), childText }).strict(),
    output: z.object({ feedback: shortText(300) }).strict(),
    check: (output) =>
      sentenceCount(output.feedback) > 2 ? 'Geri bildirim en fazla 2 cümle olmalı' : null,
  }),
  /** "Sen sor": Pırıl çocuğun metinle ilgili sorusunu cevaplar (A6). */
  'qa.text': defineTask({
    modelSetting: 'AI_MODEL_QA',
    effort: 'low',
    maxTokens: 4000,
    modes: ['live'],
    acceptsChildText: true,
    promptVersion: 'v1',
    input: z.object({ gradeBand, textBody: shortText(6000), childText }).strict(),
    output: z.object({ answer: shortText(400) }).strict(),
  }),
  /**
   * Yanlış şık açıklaması (A6a, toplu üretim). Soru başına tek istek; her yanlış şık için bir
   * açıklama, en fazla 2 cümle.
   */
  'explain.wrong_answer': defineTask({
    modelSetting: 'AI_MODEL_EXPLAIN',
    effort: 'low',
    maxTokens: 4000,
    modes: ['batch'],
    acceptsChildText: false,
    promptVersion: 'v1',
    input: z
      .object({
        gradeBand,
        passage: shortText(6000),
        question: shortText(300),
        options: z.array(shortText(160)).min(2).max(4),
        correctIndex: z.number().int().min(0).max(3),
      })
      .strict(),
    output: z
      .object({
        explanations: z
          .array(
            z
              .object({ optionIndex: z.number().int().min(0).max(3), text: shortText(300) })
              .strict(),
          )
          .min(1)
          .max(3),
      })
      .strict(),
    check: (output, input) => {
      const expected = input.options
        .map((_, index) => index)
        .filter((index) => index !== input.correctIndex);
      const got = output.explanations.map((item) => item.optionIndex).sort((a, b) => a - b);
      if (got.join(',') !== expected.join(',')) {
        return `Her yanlış şık için tam bir açıklama olmalı (beklenen ${expected.join(',')}, gelen ${got.join(',')})`;
      }
      if (output.explanations.some((item) => sentenceCount(item.text) > 2)) {
        return 'Açıklama en fazla 2 cümle olmalı';
      }
      return null;
    },
  }),
};

export type AiTaskName = keyof typeof AI_TASKS;
export type AiTask<N extends AiTaskName> = (typeof AI_TASKS)[N];
export type AiTaskInput<N extends AiTaskName> = z.input<AiTask<N>['input']>;
export type AiTaskOutput<N extends AiTaskName> = z.infer<AiTask<N>['output']>;

export const AI_TASK_NAMES = Object.keys(AI_TASKS) as AiTaskName[];

/** Görevin modeli: ayardaki değer, ayar yoksa varsayılan. */
export function modelFor(
  task: { modelSetting: AiModelSetting | null },
  config: Record<AiModelSetting, string>,
): string {
  return task.modelSetting ? config[task.modelSetting] : DEFAULT_AI_MODEL;
}
