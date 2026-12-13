import type {
  AiBatchInfo,
  AiBatchRequest,
  AiBatchResult,
  AiClient,
  AiMessage,
  AiMessageParams,
} from '../src/ai/client.js';
import type { AiConfig, AiDeps } from '../src/ai/run.js';
import type { AiTaskInput, AiTaskName } from '../src/ai/tasks.js';
import type { PrismaClient } from '../src/db.js';

/** Her görev için geçerli bir örnek girdi (kişisel veri yok). */
export const SAMPLE_INPUTS: { [N in AiTaskName]: AiTaskInput<N> } = {
  'ai.ping': {},
  'content.generate': {
    gradeBand: 'G2',
    level: 1,
    topic: 'Kapadokya balonları',
    wordCount: 120,
    questionCount: 2,
  },
  'content.review': {
    gradeBand: 'G2',
    title: 'Minik serçe',
    body: 'Minik serçe ağaca uçtu.',
    questions: [
      { prompt: 'Serçe nereye uçtu?', options: ['Ağaca', 'Göle', 'Eve'], correctIndex: 0 },
    ],
  },
  'plan.weekly': {
    gradeBand: 'G3',
    level: 2,
    wordsPerMinute: 95,
    comprehensionPercent: 80,
    activeDays: 4,
  },
  'report.weekly': {
    gradeBand: 'G2',
    level: 1,
    readingMinutes: 70,
    wordsPerMinute: 60,
    comprehensionPercent: 75,
    activeDays: 5,
  },
  'report.monthly': {
    gradeBand: 'G4',
    level: 3,
    readingMinutes: 300,
    wordsPerMinute: 140,
    comprehensionPercent: 85,
    activeDays: 20,
  },
  'piril.message': { gradeBand: 'G1', situation: 'streak', streakDays: 3 },
  'feedback.summary': {
    gradeBand: 'G3',
    textTitle: 'Minik serçe',
    childText: 'Serçe sabah uyandı ve ağaca uçtu.',
  },
  'qa.text': {
    gradeBand: 'G2',
    textBody: 'Minik serçe ağaca uçtu.',
    childText: 'Serçe neden uçtu?',
  },
  'explain.wrong_answer': {
    gradeBand: 'G2',
    passage: 'Minik serçe sabah erkenden ağaca uçtu.',
    question: 'Serçe nereye uçtu?',
    options: ['Ağaca', 'Göle', 'Eve'],
    correctIndex: 0,
  },
};

export const TEST_AI_CONFIG: AiConfig = {
  AI_MODE: 'live',
  AI_MONTHLY_BUDGET_USD: 25,
  AI_LIVE_DAILY_PER_USER: 2,
  AI_MODEL_CONTENT: 'claude-opus-5-5',
  AI_MODEL_PLAN: 'claude-opus-5-5',
  AI_MODEL_REPORT: 'claude-opus-5-5',
  AI_MODEL_PIRIL: 'claude-opus-5-5',
  AI_MODEL_FEEDBACK: 'claude-opus-5-5',
  AI_MODEL_QA: 'claude-opus-5-5',
  AI_MODEL_EXPLAIN: 'claude-opus-5-5',
};

type ReplyShape = {
  text?: string;
  stopReason?: string;
  category?: string | null;
  model?: string;
  usage?: Partial<AiMessage['usage']>;
};

/** Yanıtın testte kullanılan kısmıyla bir API mesajı. */
export function fakeMessage(reply: ReplyShape): AiMessage {
  const stopReason = reply.stopReason ?? 'end_turn';
  return {
    id: 'msg_test',
    type: 'message',
    role: 'assistant',
    model: reply.model ?? 'claude-opus-5-5',
    content: reply.text === undefined ? [] : [{ type: 'text', text: reply.text, citations: null }],
    stop_reason: stopReason,
    stop_details:
      stopReason === 'refusal'
        ? { type: 'refusal', category: reply.category ?? null, explanation: null }
        : null,
    usage: {
      input_tokens: 1000,
      output_tokens: 500,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
      cache_creation: null,
      iterations: null,
      ...reply.usage,
    },
  } as unknown as AiMessage;
}

export type FakeClient = AiClient & {
  messageCalls: AiMessageParams[];
  batchCalls: AiBatchRequest[][];
};

/** Sahte SDK istemcisi: yanıtlar sırayla verilir; toplu iş sonuçları elle ayarlanır. */
export function fakeClient(options: {
  replies?: (AiMessage | Error)[];
  batchStatus?: (batchId: string) => AiBatchInfo['processing_status'];
  batchResults?: (batchId: string, requests: AiBatchRequest[]) => AiBatchResult[];
}): FakeClient {
  const replies = [...(options.replies ?? [])];
  const batches = new Map<string, AiBatchRequest[]>();
  const client: FakeClient = {
    messageCalls: [],
    batchCalls: [],
    async createMessage(params) {
      client.messageCalls.push(params);
      const next = replies.shift();
      if (!next) throw new Error('Beklenmeyen çağrı');
      if (next instanceof Error) throw next;
      return next;
    },
    async createBatch(requests) {
      client.batchCalls.push(requests);
      const id = `msgbatch_test${client.batchCalls.length}`;
      batches.set(id, requests);
      return batchInfo(id, 'in_progress');
    },
    async retrieveBatch(batchId) {
      return batchInfo(batchId, options.batchStatus?.(batchId) ?? 'ended');
    },
    async batchResults(batchId) {
      const results = options.batchResults?.(batchId, batches.get(batchId) ?? []) ?? [];
      return (async function* () {
        yield* results;
      })();
    },
  };
  return client;
}

function batchInfo(id: string, status: AiBatchInfo['processing_status']): AiBatchInfo {
  return {
    id,
    type: 'message_batch',
    processing_status: status,
    request_counts: { processing: 0, succeeded: 0, errored: 0, canceled: 0, expired: 0 },
    created_at: new Date().toISOString(),
    ended_at: status === 'ended' ? new Date().toISOString() : null,
    expires_at: new Date().toISOString(),
    archived_at: null,
    cancel_initiated_at: null,
    results_url: null,
  };
}

export function testDeps(
  prisma: PrismaClient,
  client: AiClient | null,
  overrides: Partial<AiConfig> = {},
): AiDeps & { warnings: string[] } {
  const warnings: string[] = [];
  return {
    prisma,
    client,
    config: { ...TEST_AI_CONFIG, ...(client ? {} : { AI_MODE: 'mock' }), ...overrides },
    logger: { warn: (message) => warnings.push(message) },
    warnings,
  };
}
