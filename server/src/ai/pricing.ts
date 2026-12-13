/**
 * Model fiyatları ve `usage` → USD hesabı. Kaynak: docs/yapay-zeka/04-teknoloji-ve-maliyet.md §3.
 * Fiyat değişince bu tabloyu, tarihini ve belgeyi birlikte güncelle.
 */

/** Tablonun geçerli olduğu tarih. */
export const PRICES_AS_OF = '2026-12-13';

/** 1 milyon token başına USD. */
type ModelPrice = { input: number; output: number; cacheRead: number };

export const MODEL_PRICES: Readonly<Record<string, ModelPrice>> = {
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 },
  // Önbellekten okuma fiyatı doğrulanmadı (girdinin onda biri varsayıldı).
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01 },
  // Ret yedeği (fallbacks: "default") bu modellere düşebilir. Önbellekten okuma girdinin onda biri.
  'claude-opus-5': { input: 5, output: 25, cacheRead: 0.5 },
  'claude-opus-4-8': { input: 5, output: 25, cacheRead: 0.5 },
};

/** Önbelleğe yazma, girdi fiyatının katı: 5 dakikalık 1,25×, 1 saatlik 2×. */
const CACHE_WRITE_5M = 1.25;
const CACHE_WRITE_1H = 2;
/** Toplu işlem (Message Batches) indirimi: bütün token türlerinde %50. */
const BATCH_FACTOR = 0.5;

/** Tabloda olmayan model en pahalı satırla hesaplanır (bütçe korumasında eksik kalmasın). */
const MOST_EXPENSIVE: ModelPrice = Object.values(MODEL_PRICES).reduce((max, price) =>
  price.output > max.output ? price : max,
);

export type TokenUsage = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWrite5mTokens: number;
  cacheWrite1hTokens: number;
};

export const ZERO_USAGE: TokenUsage = {
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWrite5mTokens: 0,
  cacheWrite1hTokens: 0,
};

export function priceOf(model: string): { price: ModelPrice; known: boolean } {
  const price = MODEL_PRICES[model];
  return price ? { price, known: true } : { price: MOST_EXPENSIVE, known: false };
}

/** Bir modelin bir denemesinin maliyeti (USD). */
export function costUsd(model: string, usage: TokenUsage, options: { batch: boolean }): number {
  const { price } = priceOf(model);
  const perToken =
    usage.inputTokens * price.input +
    usage.outputTokens * price.output +
    usage.cacheReadTokens * price.cacheRead +
    usage.cacheWrite5mTokens * price.input * CACHE_WRITE_5M +
    usage.cacheWrite1hTokens * price.input * CACHE_WRITE_1H;
  return (perToken / 1_000_000) * (options.batch ? BATCH_FACTOR : 1);
}

export function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWrite5mTokens: a.cacheWrite5mTokens + b.cacheWrite5mTokens,
    cacheWrite1hTokens: a.cacheWrite1hTokens + b.cacheWrite1hTokens,
  };
}

/** API'nin `usage` nesnesinin (beta ve normal) burada kullanılan kısmı. */
type ApiUsageFields = {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens: number | null;
  cache_creation_input_tokens: number | null;
  cache_creation?: { ephemeral_5m_input_tokens: number; ephemeral_1h_input_tokens: number } | null;
};

type ApiIteration = ApiUsageFields & { type: string; model?: string | null };

export type ApiUsage = ApiUsageFields & { iterations?: ApiIteration[] | null };

function toTokenUsage(usage: ApiUsageFields): TokenUsage {
  const write = usage.cache_creation_input_tokens ?? 0;
  const write1h = usage.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  return {
    inputTokens: usage.input_tokens,
    outputTokens: usage.output_tokens,
    cacheReadTokens: usage.cache_read_input_tokens ?? 0,
    cacheWrite5mTokens: usage.cache_creation
      ? usage.cache_creation.ephemeral_5m_input_tokens
      : write,
    cacheWrite1hTokens: write1h,
  };
}

export type ResponseCost = {
  usage: TokenUsage;
  costUsd: number;
  /** Fiyatı tabloda olmayan ve en pahalı satırla hesaplanan modeller. */
  unknownModels: string[];
};

/**
 * Bir yanıtın toplam maliyeti. Ret yedeği devreye girdiyse `usage.iterations` her denemeyi kendi
 * modeliyle verir (üst düzey `usage` yalnızca son denemeyi kapsar); yoksa üst düzey `usage`.
 */
export function responseCost(
  requestedModel: string,
  usage: ApiUsage,
  options: { batch: boolean },
): ResponseCost {
  const attempts = (usage.iterations ?? []).filter(
    (entry) => entry.type === 'message' || entry.type === 'fallback_message',
  );
  const parts =
    attempts.length > 0
      ? attempts.map((entry) => ({
          model: entry.model ?? requestedModel,
          usage: toTokenUsage(entry),
        }))
      : [{ model: requestedModel, usage: toTokenUsage(usage) }];
  return {
    usage: parts.reduce((sum, part) => addUsage(sum, part.usage), ZERO_USAGE),
    costUsd: parts.reduce((sum, part) => sum + costUsd(part.model, part.usage, options), 0),
    unknownModels: [...new Set(parts.map((part) => part.model))].filter(
      (model) => !priceOf(model).known,
    ),
  };
}

/** İstek öncesi kaba tahmin: Türkçe metinde ≈3 karakter/token, çıktı `max_tokens` kadar (üst sınır). */
export function estimateCostUsd(
  model: string,
  promptChars: number,
  maxTokens: number,
  options: { batch: boolean },
): number {
  return costUsd(
    model,
    { ...ZERO_USAGE, inputTokens: Math.ceil(promptChars / 3), outputTokens: maxTokens },
    options,
  );
}
