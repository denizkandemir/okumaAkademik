/**
 * Toplu yapay zekâ çağrıları (Message Batches API, %50 indirimli):
 * - `submitBatch(deps, görev, öğeler)`: öğeleri denetler, gönderir, ai_batches ve ai_batch_items'a yazar.
 * - `pollBatches(deps)`: süren işlerin durumunu günceller, bitenlerin sonuçlarını toplar.
 * - `collectResults(deps, batchId)`: sonuçları `custom_id` (= ai_batch_items.id) ile eşler; sonuçlar
 *   sırasız gelir. Her öğe için ai_requests'e bir kayıt yazar. Başarısız, reddedilen ya da şemaya
 *   uymayan öğeler bir kez yeni bir toplu işle tekrar gönderilir.
 *
 * Toplu işte ret yedeği (`fallbacks`) kullanılamaz; reddedilen öğe tekrar denemeye kalır.
 * Zamanlayıcı yok: pollBatches'i çağıran aşama (A3, A5) bağlar.
 */
import { randomUUID } from 'node:crypto';

import type { Prisma } from '../generated/prisma/client.js';
import { errorCodeOf } from './client.js';
import { checkMonthlyBudget, recordAiRequest, type AiRequestRecord } from './ledger.js';
import { mockOutput } from './mock.js';
import { estimateCostUsd, responseCost } from './pricing.js';
import type { PersonIdentity } from './privacy.js';
import { buildMessageParams, prepareInput, promptChars, validateReply } from './request.js';
import type { AiDeps } from './run.js';
import { AI_TASKS, modelFor, type AiTaskInput, type AiTaskName } from './tasks.js';

export type AiBatchItemInput<N extends AiTaskName> = {
  /** Çağıranın anahtarı, ör. "question:istanbul-03-q2"; kişisel veri içermez. */
  key: string;
  input: AiTaskInput<N>;
  /** Kişiye özel öğede (ör. rapor) kişisel veri koruması için; yapay zekâya gitmez. */
  person?: PersonIdentity;
};

export type AiSubmitResult =
  | { ok: true; batchId: string; itemCount: number; rejected: { key: string; errorCode: string }[] }
  | { ok: false; reason: 'budget_exceeded' | 'error'; errorCode: string };

export type AiItemStatus = 'ok' | 'refused' | 'invalid_output' | 'error';

export type AiCollectedItem = {
  itemId: string;
  key: string;
  status: AiItemStatus;
  attempt: number;
  output: unknown;
  errorCode: string | null;
};

type PendingItem = { id: string; key: string; input: unknown };

const MAX_ATTEMPTS = 2;

function newId(prefix = ''): string {
  return `${prefix}${randomUUID().replaceAll('-', '')}`;
}

function baseRecord(taskName: AiTaskName, model: string, mode: 'batch' | 'mock') {
  const task = AI_TASKS[taskName];
  return {
    task: taskName,
    promptVersion: task.promptVersion,
    model: mode === 'mock' ? 'mock' : model,
    effort: task.effort,
    mode,
  } satisfies Partial<AiRequestRecord>;
}

export async function submitBatch<N extends AiTaskName>(
  deps: AiDeps,
  taskName: N,
  items: AiBatchItemInput<N>[],
): Promise<AiSubmitResult> {
  const task = AI_TASKS[taskName];
  const live = deps.config.AI_MODE === 'live' && deps.client !== null;
  const model = modelFor(task, deps.config);
  const base = baseRecord(taskName, model, live ? 'batch' : 'mock');
  try {
    if (!task.modes.includes('batch')) {
      await recordAiRequest(deps.prisma, {
        ...base,
        subject: `batch:${taskName}`,
        status: 'error',
        errorCode: 'not_batch_task',
      });
      return { ok: false, reason: 'error', errorCode: 'not_batch_task' };
    }

    const rejected: { key: string; errorCode: string }[] = [];
    const pending: PendingItem[] = [];
    for (const item of items) {
      const prepared = prepareInput(taskName, item.input, item.person);
      if (prepared.ok) {
        pending.push({ id: newId(), key: item.key, input: prepared.input });
      } else {
        rejected.push({ key: item.key, errorCode: prepared.errorCode });
        await recordAiRequest(deps.prisma, {
          ...base,
          subject: item.key,
          status: 'error',
          errorCode: prepared.errorCode,
        });
      }
    }
    if (pending.length === 0) return { ok: false, reason: 'error', errorCode: 'no_valid_items' };

    const sent = await sendBatch(deps, taskName, pending, 1, 'create');
    if (!sent.ok) return sent;
    return { ok: true, batchId: sent.batchId, itemCount: pending.length, rejected };
  } catch (error) {
    deps.logger.warn(`Toplu yapay zekâ görevi ${taskName} gönderilemedi: ${errorCodeOf(error)}`);
    return { ok: false, reason: 'error', errorCode: 'internal' };
  }
}

/**
 * Öğeleri bir toplu işle gönderir ve kaydeder. İlk gönderimde öğeler oluşturulur; tekrar
 * denemede var olan öğeler yeni işe taşınır. Sahte modda sonuçlar hemen yazılır.
 */
async function sendBatch(
  deps: AiDeps,
  taskName: AiTaskName,
  items: PendingItem[],
  attempt: number,
  persist: 'create' | 'move',
): Promise<
  | { ok: true; batchId: string }
  | { ok: false; reason: 'budget_exceeded' | 'error'; errorCode: string }
> {
  const task = AI_TASKS[taskName];
  const live = deps.config.AI_MODE === 'live' && deps.client !== null;
  const model = modelFor(task, deps.config);
  const base = baseRecord(taskName, model, live ? 'batch' : 'mock');
  const requests = items.map((item) => ({
    custom_id: item.id,
    params: buildMessageParams(taskName, model, item.input),
  }));

  const estimateUsd = requests.reduce(
    (sum, request) =>
      sum + estimateCostUsd(model, promptChars(request.params), task.maxTokens, { batch: true }),
    0,
  );
  const budget = await checkMonthlyBudget(deps.prisma, {
    budgetUsd: deps.config.AI_MONTHLY_BUDGET_USD,
    estimateUsd,
    now: deps.now?.() ?? new Date(),
    logger: deps.logger,
  });
  if (!budget.allowed) {
    await recordAiRequest(deps.prisma, {
      ...base,
      subject: `batch:${taskName}`,
      status: 'budget_exceeded',
      errorCode: budget.errorCode,
    });
    return { ok: false, reason: 'budget_exceeded', errorCode: budget.errorCode };
  }

  let batchId: string;
  if (live && deps.client) {
    try {
      batchId = (await deps.client.createBatch(requests)).id;
    } catch (error) {
      const errorCode = errorCodeOf(error);
      await recordAiRequest(deps.prisma, {
        ...base,
        subject: `batch:${taskName}`,
        status: 'error',
        errorCode,
      });
      return { ok: false, reason: 'error', errorCode };
    }
  } else {
    batchId = newId('mock_');
  }

  await deps.prisma.$transaction(async (tx) => {
    await tx.aiBatch.create({
      data: {
        id: batchId,
        task: taskName,
        status: live ? 'in_progress' : 'collected',
        attempt,
        requestCount: items.length,
        succeededCount: live ? 0 : items.length,
        endedAt: live ? null : new Date(),
      },
    });
    if (persist === 'create') {
      await tx.aiBatchItem.createMany({
        data: items.map((item) => ({
          id: item.id,
          batchId,
          key: item.key,
          input: item.input as Prisma.InputJsonValue,
          attempt,
        })),
      });
    } else {
      await tx.aiBatchItem.updateMany({
        where: { id: { in: items.map((item) => item.id) } },
        data: { batchId, attempt, status: 'pending', errorCode: null },
      });
    }
  });

  if (!live) {
    for (const item of items) {
      const output = mockOutput(taskName, item.input as AiTaskInput<typeof taskName>);
      await deps.prisma.aiBatchItem.update({
        where: { id: item.id },
        data: { status: 'ok', output: output as Prisma.InputJsonValue, errorCode: null },
      });
      await recordAiRequest(deps.prisma, { ...base, batchId, subject: item.key, status: 'ok' });
    }
  }
  return { ok: true, batchId };
}

export type AiPollResult = { batchId: string; status: string; collected: AiCollectedItem[] | null };

/** Süren toplu işlerin durumunu günceller; bitenlerin sonuçlarını toplar. */
export async function pollBatches(deps: AiDeps): Promise<AiPollResult[]> {
  if (!deps.client) return [];
  const open = await deps.prisma.aiBatch.findMany({
    where: { status: { in: ['in_progress', 'canceling', 'ended'] } },
    orderBy: { createdAt: 'asc' },
  });
  const results: AiPollResult[] = [];
  for (const batch of open) {
    let status = batch.status;
    if (status !== 'ended') {
      const info = await deps.client.retrieveBatch(batch.id);
      status = info.processing_status;
      await deps.prisma.aiBatch.update({
        where: { id: batch.id },
        data: {
          status,
          succeededCount: info.request_counts.succeeded,
          erroredCount: info.request_counts.errored,
          canceledCount: info.request_counts.canceled,
          expiredCount: info.request_counts.expired,
          endedAt: info.ended_at ? new Date(info.ended_at) : null,
        },
      });
    }
    const collected = status === 'ended' ? await collectResults(deps, batch.id) : null;
    results.push({ batchId: batch.id, status: collected ? 'collected' : status, collected });
  }
  return results;
}

/**
 * Bitmiş bir toplu işin sonuçlarını işler ve öğelerin son durumunu döner. Başarısız öğeler bir kez
 * tekrar gönderilir (dönen listede `pending` olarak değil, bu denemenin sonucuyla görünür).
 */
export async function collectResults(deps: AiDeps, batchId: string): Promise<AiCollectedItem[]> {
  const batch = await deps.prisma.aiBatch.findUniqueOrThrow({ where: { id: batchId } });
  if (!(batch.task in AI_TASKS)) throw new Error(`Bilinmeyen yapay zekâ görevi: ${batch.task}`);
  const taskName = batch.task as AiTaskName;
  const model = modelFor(AI_TASKS[taskName], deps.config);
  const base = baseRecord(taskName, model, 'batch');

  const items = await deps.prisma.aiBatchItem.findMany({ where: { batchId } });
  const byId = new Map(items.map((item) => [item.id, item]));
  const final = new Map<string, AiCollectedItem>();

  if (batch.status !== 'collected') {
    if (!deps.client) throw new Error('Toplu iş sonuçları için canlı mod gerekir');
    for await (const result of await deps.client.batchResults(batchId)) {
      const item = byId.get(result.custom_id);
      if (!item || item.status !== 'pending') continue;

      let status: AiItemStatus;
      let errorCode: string | null = null;
      let output: unknown = null;
      const record: Partial<AiRequestRecord> = {};
      if (result.result.type === 'succeeded') {
        const message = result.result.message;
        const cost = responseCost(model, message.usage, { batch: true });
        for (const unknown of cost.unknownModels) {
          deps.logger.warn(`Fiyatı bilinmeyen model "${unknown}"; en pahalı fiyatla hesaplandı`);
        }
        Object.assign(record, { model: message.model, usage: cost.usage, costUsd: cost.costUsd });
        const reply = validateReply(taskName, message, item.input);
        if (reply.status === 'ok') {
          status = 'ok';
          output = reply.output;
        } else {
          status = reply.status;
          errorCode = reply.errorCode;
        }
      } else if (result.result.type === 'errored') {
        status = 'error';
        errorCode = result.result.error.error.type;
      } else {
        status = 'error';
        errorCode = result.result.type;
      }

      await recordAiRequest(deps.prisma, {
        ...base,
        ...record,
        batchId,
        subject: item.key,
        status,
        errorCode,
      });
      await deps.prisma.aiBatchItem.update({
        where: { id: item.id },
        data: {
          status,
          errorCode,
          output: output === null ? undefined : (output as Prisma.InputJsonValue),
        },
      });
      final.set(item.id, {
        itemId: item.id,
        key: item.key,
        status,
        attempt: item.attempt,
        output,
        errorCode,
      });
    }

    // Sonucu hiç gelmeyen öğe (beklenmez) hata sayılır.
    for (const item of items) {
      if (item.status !== 'pending' || final.has(item.id)) continue;
      await deps.prisma.aiBatchItem.update({
        where: { id: item.id },
        data: { status: 'error', errorCode: 'missing_result' },
      });
      final.set(item.id, {
        itemId: item.id,
        key: item.key,
        status: 'error',
        attempt: item.attempt,
        output: null,
        errorCode: 'missing_result',
      });
    }
    await deps.prisma.aiBatch.update({ where: { id: batchId }, data: { status: 'collected' } });

    const retry = [...final.values()].filter(
      (item) => item.status !== 'ok' && item.attempt < MAX_ATTEMPTS,
    );
    if (retry.length > 0) {
      await sendBatch(
        deps,
        taskName,
        retry.map((item) => ({
          id: item.itemId,
          key: item.key,
          input: byId.get(item.itemId)?.input,
        })),
        batch.attempt + 1,
        'move',
      );
    }
  }

  // Bu işin öğeleri (tekrar denemeye taşınanlar dahil, bu denemedeki sonuçlarıyla).
  return items.map(
    (item) =>
      final.get(item.id) ?? {
        itemId: item.id,
        key: item.key,
        status: item.status as AiItemStatus,
        attempt: item.attempt,
        output: item.output,
        errorCode: item.errorCode,
      },
  );
}
