/**
 * ai_requests kayıtları ve bunlardan hesaplanan sınırlar: aylık bütçe ve öğrenci başına günlük
 * canlı çağrı. Ay ve gün Türkiye saatine göredir.
 */
import type { PrismaClient } from '../db.js';
import { periodStarts } from '../lib/periods.js';
import { startOfDayInTimeZone } from '../lib/time.js';
import { ZERO_USAGE, type TokenUsage } from './pricing.js';

export type AiStatus = 'ok' | 'refused' | 'invalid_output' | 'error' | 'budget_exceeded';
export type AiLedgerMode = 'live' | 'batch' | 'mock';

/** Bütçenin bu oranı geçilince uyarı loglanır. */
export const BUDGET_WARNING_RATIO = 0.8;

export type AiLogger = { warn(message: string): void };

export type AiRequestRecord = {
  task: string;
  promptVersion: string;
  model: string;
  effort: string;
  mode: AiLedgerMode;
  batchId?: string | null;
  userId?: string | null;
  usage?: TokenUsage;
  costUsd?: number;
  latencyMs?: number | null;
  status: AiStatus;
  errorCode?: string | null;
  subject: string;
};

export async function recordAiRequest(prisma: PrismaClient, record: AiRequestRecord) {
  const usage = record.usage ?? ZERO_USAGE;
  return prisma.aiRequest.create({
    data: {
      task: record.task,
      promptVersion: record.promptVersion,
      model: record.model,
      effort: record.effort,
      mode: record.mode,
      batchId: record.batchId ?? null,
      userId: record.userId ?? null,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      cacheReadTokens: usage.cacheReadTokens,
      cacheWriteTokens: usage.cacheWrite5mTokens + usage.cacheWrite1hTokens,
      costUsd: Number((record.costUsd ?? 0).toFixed(6)),
      latencyMs: record.latencyMs ?? null,
      status: record.status,
      errorCode: record.errorCode ?? null,
      subject: record.subject,
    },
    select: { id: true },
  });
}

/** Bu ayın (Türkiye saati) başından beri harcanan tutar (USD); sahte çağrılar sayılmaz. */
export async function monthToDateCostUsd(prisma: PrismaClient, now: Date): Promise<number> {
  const monthStart = periodStarts('month', now).current;
  const [row] = await prisma.$queryRaw<{ total: string | null }[]>`
    SELECT sum("cost_usd")::text AS "total"
    FROM "ai_requests"
    WHERE "mode" <> 'mock'
      AND "created_at" >= (${monthStart}::date::timestamp AT TIME ZONE 'Europe/Istanbul')`;
  return Number(row?.total ?? 0);
}

/**
 * Öğrencinin bugün (Türkiye saati) yaptığı canlı çağrı sayısı. Sınıra ya da bütçeye takılan
 * denemeler (budget_exceeded) sayılmaz; sahte moddaki çağrılar canlı sayılır ki yerelde de
 * sınır denenebilsin.
 */
export async function liveCallsToday(
  prisma: PrismaClient,
  userId: string,
  now: Date,
): Promise<number> {
  return prisma.aiRequest.count({
    where: {
      userId,
      mode: { in: ['live', 'mock'] },
      status: { not: 'budget_exceeded' },
      createdAt: { gte: startOfDayInTimeZone(now) },
    },
  });
}

export type BudgetDecision = { allowed: true } | { allowed: false; errorCode: 'monthly_budget' };

/**
 * Aylık bütçe: bu ayki harcama + tahmin bütçeyi aşıyorsa izin yok. %80'i geçince uyarı loglanır.
 */
export async function checkMonthlyBudget(
  prisma: PrismaClient,
  options: { budgetUsd: number; estimateUsd: number; now: Date; logger: AiLogger },
): Promise<BudgetDecision> {
  const spent = await monthToDateCostUsd(prisma, options.now);
  const projected = spent + options.estimateUsd;
  if (projected > options.budgetUsd) return { allowed: false, errorCode: 'monthly_budget' };
  if (projected >= options.budgetUsd * BUDGET_WARNING_RATIO) {
    options.logger.warn(
      `Yapay zekâ bütçesinin %${Math.round((projected / options.budgetUsd) * 100)}'i kullanıldı ` +
        `($${projected.toFixed(2)} / $${options.budgetUsd.toFixed(2)})`,
    );
  }
  return { allowed: true };
}
