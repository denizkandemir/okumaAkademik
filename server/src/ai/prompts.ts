import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * İstem dosyaları src/ai/prompts/ altındadır. Derlenmiş kod (dist/ai/) de aynı klasörü okur;
 * dosyalar dist'e kopyalanmaz.
 */
const PROMPTS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../src/ai/prompts',
);

const cache = new Map<string, string>();

/** `<görev>.<sürüm>.md` dosyasının içeriği; sabit olduğu için önbelleğe (prompt caching) uygundur. */
export function loadPrompt(task: string, version: string): string {
  const file = `${task}.${version}.md`;
  let prompt = cache.get(file);
  if (prompt === undefined) {
    prompt = readFileSync(path.join(PROMPTS_DIR, file), 'utf8').trim();
    cache.set(file, prompt);
  }
  return prompt;
}
