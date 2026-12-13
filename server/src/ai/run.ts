/**
 * Canlı yapay zekâ çağrısı: `runTask(deps, görev, girdi, seçenekler)`.
 *
 * Sıra: girdi şeması ve kişisel veri koruması → aylık bütçe → öğrenci başına günlük sınır →
 * çağrı (ret yedeğiyle) → ret kontrolü → şema doğrulaması → ai_requests kaydı.
 * Sonuç her zaman tiplidir; çağırana asla hata fırlatmaz. Başarısızlıkta çağıran sabit
 * (yapay zekâsız) içeriğe düşer.
 */
import type { AiModelSetting, Config } from '../config.js';
import type { PrismaClient } from '../db.js';
import { createAiClient, errorCodeOf, type AiClient } from './client.js';
import {
  checkMonthlyBudget,
  liveCallsToday,
  recordAiRequest,
  type AiLogger,
  type AiRequestRecord,
} from './ledger.js';
import { mockOutput } from './mock.js';
import { estimateCostUsd, responseCost } from './pricing.js';
import type { PersonIdentity } from './privacy.js';
import { buildMessageParams, prepareInput, promptChars, validateReply } from './request.js';
import {
  AI_TASKS,
  modelFor,
  type AiTaskInput,
  type AiTaskName,
  type AiTaskOutput,
} from './tasks.js';

/** Canlı çağrıda ret yedeği: reddedilen istek sunucuda önerilen yedek modelle yeniden çalışır. */
export const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

export type AiConfig = Pick<
  Config,
  'AI_MODE' | 'AI_MONTHLY_BUDGET_USD' | 'AI_LIVE_DAILY_PER_USER' | AiModelSetting
>;

export type AiDeps = {
  prisma: PrismaClient;
  config: AiConfig;
  /** Sahte modda null. */
  client: AiClient | null;
  logger: AiLogger;
  now?: () => Date;
};

export function createAiDeps(
  prisma: PrismaClient,
  config: Config,
  logger: AiLogger = console,
): AiDeps {
  const client =
    config.AI_MODE === 'live' && config.ANTHROPIC_API_KEY
      ? createAiClient(config.ANTHROPIC_API_KEY)
      : null;
  return { prisma, config, client, logger };
}

export type AiFailureReason = 'refused' | 'invalid_output' | 'budget_exceeded' | 'error';

export type AiRunResult<T> =
  | { ok: true; output: T; requestId: string }
  | { ok: false; reason: AiFailureReason; errorCode: string | null };

export type AiRunOptions = {
  /** Neyle ilgili olduğu, ör. "report:user-week"; kişisel veri içermez. */
  subject: string;
  /** Çağrının yapıldığı öğrenci: günlük sınır ve kişisel veri koruması için; yapay zekâya gitmez. */
  user?: PersonIdentity & { id: string };
};

export async function runTask<N extends AiTaskName>(
  deps: AiDeps,
  taskName: N,
  input: AiTaskInput<N>,
  options: AiRunOptions,
): Promise<AiRunResult<AiTaskOutput<N>>> {
  const task = AI_TASKS[taskName];
  const now = deps.now?.() ?? new Date();
  const live = deps.config.AI_MODE === 'live';
  const model = modelFor(task, deps.config);
  const base: Omit<AiRequestRecord, 'status'> = {
    task: taskName,
    promptVersion: task.promptVersion,
    model: live ? model : 'mock',
    effort: task.effort,
    mode: live ? 'live' : 'mock',
    userId: options.user?.id ?? null,
    subject: options.subject,
  };

  const fail = async (
    reason: AiFailureReason,
    errorCode: string,
    extra: Partial<AiRequestRecord> = {},
  ): Promise<AiRunResult<AiTaskOutput<N>>> => {
    await recordAiRequest(deps.prisma, { ...base, ...extra, status: reason, errorCode });
    return { ok: false, reason, errorCode };
  };

  try {
    if (!task.modes.includes('live')) return await fail('error', 'not_live_task');

    const prepared = prepareInput(taskName, input, options.user);
    if (!prepared.ok) return await fail('error', prepared.errorCode);

    const params = buildMessageParams(taskName, model, prepared.input);
    const budget = await checkMonthlyBudget(deps.prisma, {
      budgetUsd: deps.config.AI_MONTHLY_BUDGET_USD,
      estimateUsd: estimateCostUsd(model, promptChars(params), task.maxTokens, { batch: false }),
      now,
      logger: deps.logger,
    });
    if (!budget.allowed) return await fail('budget_exceeded', budget.errorCode);

    if (options.user) {
      const used = await liveCallsToday(deps.prisma, options.user.id, now);
      if (used >= deps.config.AI_LIVE_DAILY_PER_USER) {
        return await fail('budget_exceeded', 'daily_limit');
      }
    }

    if (!live || !deps.client) {
      const output = mockOutput(taskName, prepared.input as AiTaskInput<N>);
      const { id } = await recordAiRequest(deps.prisma, { ...base, latencyMs: 0, status: 'ok' });
      return { ok: true, output, requestId: id };
    }

    const started = Date.now();
    let message;
    try {
      message = await deps.client.createMessage({
        ...params,
        betas: [FALLBACK_BETA],
        fallbacks: 'default',
      });
    } catch (error) {
      return await fail('error', errorCodeOf(error), { latencyMs: Date.now() - started });
    }
    const latencyMs = Date.now() - started;

    const cost = responseCost(model, message.usage, { batch: false });
    for (const unknown of cost.unknownModels) {
      deps.logger.warn(`Fiyatı bilinmeyen model "${unknown}"; en pahalı fiyatla hesaplandı`);
    }
    const measured = {
      model: message.model,
      usage: cost.usage,
      costUsd: cost.costUsd,
      latencyMs,
    };

    const reply = validateReply(taskName, message, prepared.input);
    if (reply.status !== 'ok') return await fail(reply.status, reply.errorCode, measured);

    const { id } = await recordAiRequest(deps.prisma, { ...base, ...measured, status: 'ok' });
    return { ok: true, output: reply.output, requestId: id };
  } catch (error) {
    // Kayıt yazılamadı ya da beklenmeyen bir hata: çağıran yine de sabit içeriğe düşebilsin.
    deps.logger.warn(`Yapay zekâ görevi ${taskName} başarısız: ${errorCodeOf(error)}`);
    return { ok: false, reason: 'error', errorCode: 'internal' };
  }
}
