/**
 * Canlı ve toplu çağrının ortak parçaları: isteğin kurulması, girdinin denetlenmesi ve yanıtın
 * doğrulanması.
 */
import type Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';

import { findPersonalData, type PersonIdentity } from './privacy.js';
import { loadPrompt } from './prompts.js';
import { AI_TASKS, type AiTaskName, type AiTaskOutput } from './tasks.js';

export type AiPreparedInput =
  { ok: true; input: unknown } | { ok: false; errorCode: 'invalid_input' | 'personal_data' };

/**
 * Girdiyi görev şemasından geçirir ve kişinin adı ya da kullanıcı adı geçiyor mu diye bakar.
 * Şemalar `.strict()`: başka alan geçemez; çocuğun metni (`childText`) yalnızca `acceptsChildText`
 * görevlerinin şemasında vardır ve en fazla CHILD_TEXT_MAX_CHARS karakterdir.
 */
export function prepareInput(
  taskName: AiTaskName,
  input: unknown,
  person: PersonIdentity | undefined,
): AiPreparedInput {
  const task = AI_TASKS[taskName];
  const parsed = task.input.safeParse(input);
  if (!parsed.success) return { ok: false, errorCode: 'invalid_input' };
  if (person && findPersonalData(parsed.data, person)) {
    return { ok: false, errorCode: 'personal_data' };
  }
  return { ok: true, input: parsed.data };
}

/**
 * Mesaj isteği. Sabit kısım (istem dosyası) önce gelir ve önbelleğe alınır; değişen girdi
 * kullanıcı mesajında JSON olarak gider. Çıktı biçimi görevin zod şemasından üretilir.
 */
export function buildMessageParams(
  taskName: AiTaskName,
  model: string,
  input: unknown,
): Anthropic.Messages.MessageCreateParamsNonStreaming {
  const task = AI_TASKS[taskName];
  const format = zodOutputFormat(task.output);
  return {
    model,
    max_tokens: task.maxTokens,
    system: [
      {
        type: 'text',
        text: loadPrompt(taskName, task.promptVersion),
        cache_control: { type: 'ephemeral' },
      },
    ],
    messages: [{ role: 'user', content: JSON.stringify(input) }],
    output_config: {
      effort: task.effort,
      format: { type: 'json_schema', schema: format.schema },
    },
  };
}

/** Bütçe tahmini için isteğin metin uzunluğu (istem + girdi). */
export function promptChars(params: Anthropic.Messages.MessageCreateParamsNonStreaming): number {
  return JSON.stringify(params.system ?? '').length + JSON.stringify(params.messages).length;
}

/** Modelin yanıtının burada kullanılan kısmı (canlı beta yanıtı ve toplu iş yanıtı). */
export type ModelReply = {
  stop_reason: string | null;
  stop_details?: { category?: string | null } | null;
  content: ReadonlyArray<{ type: string; text?: string }>;
};

export type ValidatedReply<N extends AiTaskName> =
  | { status: 'ok'; output: AiTaskOutput<N> }
  | { status: 'refused' | 'invalid_output'; errorCode: string };

/**
 * Önce ret (`stop_reason === "refusal"`), sonra yarıda kesilme, sonra JSON, şema ve görevin ek
 * kontrolü. Şemaya uymayan yanıt kullanılmaz.
 */
export function validateReply<N extends AiTaskName>(
  taskName: N,
  reply: ModelReply,
  input: unknown,
): ValidatedReply<N> {
  if (reply.stop_reason === 'refusal') {
    return { status: 'refused', errorCode: reply.stop_details?.category ?? 'refusal' };
  }
  if (reply.stop_reason === 'max_tokens') {
    return { status: 'invalid_output', errorCode: 'max_tokens' };
  }
  const text = reply.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text ?? '')
    .join('');
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { status: 'invalid_output', errorCode: 'json' };
  }
  const task = AI_TASKS[taskName];
  const parsed = task.output.safeParse(json);
  if (!parsed.success) return { status: 'invalid_output', errorCode: 'schema' };
  const check = task.check as ((output: unknown, input: unknown) => string | null) | undefined;
  if (check?.(parsed.data, input)) return { status: 'invalid_output', errorCode: 'check' };
  return { status: 'ok', output: parsed.data as AiTaskOutput<N> };
}
