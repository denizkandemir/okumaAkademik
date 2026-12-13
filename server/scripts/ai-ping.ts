/**
 * Claude API bağlantı denemesi: tek, küçük bir canlı çağrı yapar; modeli, süreyi ve maliyeti
 * yazdırır ve ai_requests'e bir kayıt ekler.
 *
 * Kullanım (server/ içinde): npm run ai:ping
 *
 * server/.env'de ANTHROPIC_API_KEY gerekir. Anahtar yazdırılmaz.
 */
import { createAiDeps, runTask } from '../src/ai/run.js';
import { loadConfig } from '../src/config.js';
import { createPrismaClient } from '../src/db.js';

const config = loadConfig();
if (config.AI_MODE !== 'live') {
  console.error(
    'ai:ping canlı bir çağrı yapar, ama yapay zekâ sahte modda (AI_MODE=mock).\n' +
      "server/.env'e ANTHROPIC_API_KEY ekleyin ve AI_MODE=mock satırı varsa kaldırın.",
  );
  process.exit(1);
}

const prisma = createPrismaClient(config.DATABASE_URL);
try {
  const result = await runTask(
    createAiDeps(prisma, config),
    'ai.ping',
    {},
    { subject: 'cli:ping' },
  );
  const row = await prisma.aiRequest.findFirst({
    where: { task: 'ai.ping' },
    orderBy: { createdAt: 'desc' },
  });
  if (!row) {
    console.error('Çağrı kaydedilemedi (ai_requests).');
    process.exitCode = 1;
  } else {
    console.log(`Sonuç:  ${row.status}${row.errorCode ? ` (${row.errorCode})` : ''}`);
    console.log(`Model:  ${row.model}`);
    console.log(`Süre:   ${row.latencyMs ?? '-'} ms`);
    console.log(
      `Token:  girdi ${row.inputTokens}, çıktı ${row.outputTokens}, ` +
        `önbellek okuma ${row.cacheReadTokens}, önbellek yazma ${row.cacheWriteTokens}`,
    );
    console.log(`Maliyet: $${Number(row.costUsd).toFixed(6)}`);
    if (!result.ok) process.exitCode = 1;
  }
} finally {
  await prisma.$disconnect();
}
