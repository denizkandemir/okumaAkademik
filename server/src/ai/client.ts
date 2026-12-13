/**
 * Anthropic SDK istemcisi. Sunucuda tek örnek; anahtar yalnızca config'den gelir.
 * Kodun geri kalanı SDK'yı bu dar arayüz üzerinden kullanır, böylece testler sahte istemci verir.
 */
import Anthropic from '@anthropic-ai/sdk';

export type AiMessageParams = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;
export type AiMessage = Anthropic.Beta.Messages.BetaMessage;
export type AiBatchRequest = Anthropic.Messages.Batches.BatchCreateParams.Request;
export type AiBatchInfo = Anthropic.Messages.Batches.MessageBatch;
export type AiBatchResult = Anthropic.Messages.Batches.MessageBatchIndividualResponse;

export interface AiClient {
  createMessage(params: AiMessageParams): Promise<AiMessage>;
  createBatch(requests: AiBatchRequest[]): Promise<AiBatchInfo>;
  retrieveBatch(batchId: string): Promise<AiBatchInfo>;
  batchResults(batchId: string): Promise<AsyncIterable<AiBatchResult>>;
}

/** Tek çağrının süre sınırı; SDK zaman aşımını ve 429/5xx hatalarını kendisi tekrar dener. */
const TIMEOUT_MS = 120_000;
const MAX_RETRIES = 2;

export function createAiClient(apiKey: string): AiClient {
  const sdk = new Anthropic({ apiKey, timeout: TIMEOUT_MS, maxRetries: MAX_RETRIES });
  return {
    createMessage: (params) => sdk.beta.messages.create(params),
    createBatch: (requests) => sdk.messages.batches.create({ requests }),
    retrieveBatch: (batchId) => sdk.messages.batches.retrieve(batchId),
    batchResults: (batchId) => sdk.messages.batches.results(batchId),
  };
}

/** Hatanın kaydedilecek kısa kodu, ör. "http_429", "connection", "timeout". Mesaj kaydedilmez. */
export function errorCodeOf(error: unknown): string {
  if (error instanceof Anthropic.APIConnectionTimeoutError) return 'timeout';
  if (error instanceof Anthropic.APIConnectionError) return 'connection';
  if (error instanceof Anthropic.APIError) return `http_${error.status ?? 'unknown'}`;
  return 'internal';
}
