import { z } from 'zod';

const booleanString = z
  .enum(['true', 'false', '1', '0'])
  .transform((value) => value === 'true' || value === '1');

/** `.env`'de boş bırakılan değişken (ör. `AI_MODE=`) tanımsız sayılır. */
function emptyAsUndefined<T extends z.ZodType>(schema: T) {
  return z.preprocess((value) => (value === '' ? undefined : value), schema);
}

const aiModel = emptyAsUndefined(
  z
    .string()
    .regex(/^claude-[a-z0-9-]+$/, 'Claude model kimliği olmalı, ör. claude-opus-5-5')
    .default('claude-opus-5-5'),
);

const configSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL tanımlı olmalı'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:8081')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
  TRUST_PROXY: booleanString.default(false),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(30),
  // Giriş/kayıt: kullanıcı adından bağımsız, IP başına 15 dakikadaki deneme sınırı.
  AUTH_IP_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(100),
  // Yapay zekâ (A2). Anahtar yalnızca sunucuda durur; uygulamaya ve loglara asla gitmez.
  ANTHROPIC_API_KEY: emptyAsUndefined(z.string().trim().min(1).optional()),
  // live: gerçek API çağrısı; mock: ağsız, sabit sahte yanıt. Boşsa anahtar varsa live, yoksa
  // mock. Testlerde her zaman mock.
  AI_MODE: emptyAsUndefined(z.enum(['live', 'mock']).optional()),
  AI_MONTHLY_BUDGET_USD: z.coerce.number().positive().default(25),
  // Bir öğrencinin bir günde (Türkiye saati) yapabileceği canlı yapay zekâ çağrısı sayısı.
  AI_LIVE_DAILY_PER_USER: z.coerce.number().int().positive().default(20),
  // Görev grubu başına model (bkz. src/ai/tasks.ts). Maliyet gerekirse görev görev düşürülür.
  AI_MODEL_CONTENT: aiModel,
  AI_MODEL_PLAN: aiModel,
  AI_MODEL_REPORT: aiModel,
  AI_MODEL_PIRIL: aiModel,
  AI_MODEL_FEEDBACK: aiModel,
  AI_MODEL_QA: aiModel,
  AI_MODEL_EXPLAIN: aiModel,
});

type ParsedConfig = z.infer<typeof configSchema>;
export type Config = Omit<ParsedConfig, 'AI_MODE'> & { AI_MODE: 'live' | 'mock' };
export type AiModelSetting = Extract<keyof Config, `AI_MODEL_${string}`>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = configSchema.safeParse(env);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Geçersiz ortam değişkenleri:\n${details}`);
  }
  const data = result.data;
  const aiMode =
    data.NODE_ENV === 'test'
      ? 'mock'
      : (data.AI_MODE ?? (data.ANTHROPIC_API_KEY ? 'live' : 'mock'));
  if (aiMode === 'live' && !data.ANTHROPIC_API_KEY) {
    throw new Error(
      'Geçersiz ortam değişkenleri:\nAI_MODE: live için ANTHROPIC_API_KEY tanımlı olmalı',
    );
  }
  return { ...data, AI_MODE: aiMode };
}
