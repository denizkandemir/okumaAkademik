/**
 * Bu ayın (Türkiye saati) yapay zekâ maliyeti, görev başına (v_ai_cost_monthly).
 *
 * Kullanım (server/ içinde): npm run ai:cost
 */
import { loadConfig } from '../src/config.js';
import { createPrismaClient } from '../src/db.js';
import { periodStarts } from '../src/lib/periods.js';

type Row = {
  task: string;
  request_count: number;
  ok_count: number;
  refused_count: number;
  failed_count: number;
  budget_exceeded_count: number;
  cost_usd: string;
};

const config = loadConfig();
const prisma = createPrismaClient(config.DATABASE_URL);
try {
  const month = periodStarts('month', new Date()).current;
  const rows = await prisma.$queryRaw<Row[]>`
    SELECT "task", "request_count", "ok_count", "refused_count", "failed_count",
           "budget_exceeded_count", "cost_usd"::text AS "cost_usd"
    FROM "v_ai_cost_monthly"
    WHERE "month_start" = ${month}::date
    ORDER BY "cost_usd" DESC, "task"`;
  const total = rows.reduce((sum, row) => sum + Number(row.cost_usd), 0);

  console.log(`Yapay zekâ maliyeti, ${month.slice(0, 7)} (sahte çağrılar hariç)`);
  if (rows.length === 0) {
    console.log('Bu ay çağrı yok.');
  } else {
    console.table(
      rows.map((row) => ({
        görev: row.task,
        istek: row.request_count,
        başarılı: row.ok_count,
        ret: row.refused_count,
        hata: row.failed_count,
        'bütçe/sınır': row.budget_exceeded_count,
        USD: Number(row.cost_usd).toFixed(4),
      })),
    );
  }
  console.log(
    `Toplam: $${total.toFixed(4)} / aylık bütçe $${config.AI_MONTHLY_BUDGET_USD.toFixed(2)}`,
  );
} finally {
  await prisma.$disconnect();
}
