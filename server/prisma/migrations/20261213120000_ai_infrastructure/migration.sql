-- A2: yapay zekâ altyapısı. Tablo SQL'i `prisma migrate diff` ile üretildi; CHECK kısıtları,
-- açıklamalar ve v_ai_cost_monthly elle eklendi. Yapay zekâya giden veri ve yanıt ai_requests'te
-- saklanmaz; toplu işlerin girdi ve çıktısı (kişisel veri içermez) ai_batch_items'tadır.
-- CreateTable
CREATE TABLE "ai_requests" (
    "id" TEXT NOT NULL,
    "task" TEXT NOT NULL,
    "prompt_version" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "effort" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "batch_id" TEXT,
    "user_id" TEXT,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "cache_read_tokens" INTEGER NOT NULL DEFAULT 0,
    "cache_write_tokens" INTEGER NOT NULL DEFAULT 0,
    "cost_usd" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "latency_ms" INTEGER,
    "status" TEXT NOT NULL,
    "error_code" TEXT,
    "subject" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_batches" (
    "id" TEXT NOT NULL,
    "task" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "request_count" INTEGER NOT NULL,
    "succeeded_count" INTEGER NOT NULL DEFAULT 0,
    "errored_count" INTEGER NOT NULL DEFAULT 0,
    "canceled_count" INTEGER NOT NULL DEFAULT 0,
    "expired_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMPTZ(3),

    CONSTRAINT "ai_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_batch_items" (
    "id" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "input" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "output" JSONB,
    "error_code" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_batch_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_requests_created_at_idx" ON "ai_requests"("created_at");

-- CreateIndex
CREATE INDEX "ai_requests_user_id_created_at_idx" ON "ai_requests"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "ai_requests_batch_id_idx" ON "ai_requests"("batch_id");

-- CreateIndex
CREATE INDEX "ai_batches_status_idx" ON "ai_batches"("status");

-- CreateIndex
CREATE INDEX "ai_batch_items_batch_id_idx" ON "ai_batch_items"("batch_id");

-- AddForeignKey
ALTER TABLE "ai_requests" ADD CONSTRAINT "ai_requests_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "ai_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_requests" ADD CONSTRAINT "ai_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_batch_items" ADD CONSTRAINT "ai_batch_items_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "ai_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- CHECK kısıtları
ALTER TABLE "ai_requests" ADD CONSTRAINT "ai_requests_mode_check" CHECK ("mode" IN ('live', 'batch', 'mock'));
ALTER TABLE "ai_requests" ADD CONSTRAINT "ai_requests_status_check" CHECK ("status" IN ('ok', 'refused', 'invalid_output', 'error', 'budget_exceeded'));
ALTER TABLE "ai_requests" ADD CONSTRAINT "ai_requests_effort_check" CHECK ("effort" IN ('low', 'medium', 'high'));
ALTER TABLE "ai_requests" ADD CONSTRAINT "ai_requests_tokens_check" CHECK ("input_tokens" >= 0 AND "output_tokens" >= 0 AND "cache_read_tokens" >= 0 AND "cache_write_tokens" >= 0);
ALTER TABLE "ai_requests" ADD CONSTRAINT "ai_requests_cost_usd_check" CHECK ("cost_usd" >= 0 AND ("mode" <> 'mock' OR "cost_usd" = 0));
ALTER TABLE "ai_batches" ADD CONSTRAINT "ai_batches_status_check" CHECK ("status" IN ('in_progress', 'canceling', 'ended', 'collected'));
ALTER TABLE "ai_batches" ADD CONSTRAINT "ai_batches_attempt_check" CHECK ("attempt" BETWEEN 1 AND 2);
ALTER TABLE "ai_batch_items" ADD CONSTRAINT "ai_batch_items_status_check" CHECK ("status" IN ('pending', 'ok', 'refused', 'invalid_output', 'error'));
ALTER TABLE "ai_batch_items" ADD CONSTRAINT "ai_batch_items_attempt_check" CHECK ("attempt" BETWEEN 1 AND 2);
ALTER TABLE "ai_batch_items" ADD CONSTRAINT "ai_batch_items_output_check" CHECK (("status" = 'ok') = ("output" IS NOT NULL));

-- Aylık maliyet görünümü
CREATE VIEW "v_ai_cost_monthly" AS
SELECT
  date_trunc('month', "created_at" AT TIME ZONE 'Europe/Istanbul')::date AS "month_start",
  "task",
  count(*)::integer AS "request_count",
  count(*) FILTER (WHERE "status" = 'ok')::integer AS "ok_count",
  count(*) FILTER (WHERE "status" = 'refused')::integer AS "refused_count",
  count(*) FILTER (WHERE "status" IN ('invalid_output', 'error'))::integer AS "failed_count",
  count(*) FILTER (WHERE "status" = 'budget_exceeded')::integer AS "budget_exceeded_count",
  sum("input_tokens")::bigint AS "input_tokens",
  sum("output_tokens")::bigint AS "output_tokens",
  sum("cache_read_tokens")::bigint AS "cache_read_tokens",
  sum("cache_write_tokens")::bigint AS "cache_write_tokens",
  sum("cost_usd")::numeric(12, 4) AS "cost_usd"
FROM "ai_requests"
WHERE "mode" <> 'mock'
GROUP BY 1, 2
ORDER BY 1 DESC, "cost_usd" DESC;

-- Açıklamalar
COMMENT ON TABLE "ai_requests" IS 'Her yapay zekâ çağrısının kaydı: görev, model, token, maliyet, süre ve sonuç. Aylık bütçe ve öğrenci başına günlük sınır bu tablodan hesaplanır. Yapay zekâya giden veri ve yanıt saklanmaz. Aylık maliyet: v_ai_cost_monthly.';
COMMENT ON COLUMN "ai_requests"."id" IS 'Birincil anahtar (cuid)';
COMMENT ON COLUMN "ai_requests"."task" IS 'Görev, ör. "report.weekly" (bkz. src/ai/tasks.ts)';
COMMENT ON COLUMN "ai_requests"."prompt_version" IS 'İstem dosyasının sürümü, ör. "v1" (src/ai/prompts/<görev>.<sürüm>.md)';
COMMENT ON COLUMN "ai_requests"."model" IS 'Yanıtı veren model, ör. "claude-opus-5-5"; ret yedeği devreye girdiyse yedek model. Sahte modda "mock".';
COMMENT ON COLUMN "ai_requests"."effort" IS 'Düşünme eforu: low, medium ya da high';
COMMENT ON COLUMN "ai_requests"."mode" IS 'live (canlı), batch (toplu) ya da mock (sahte, ağsız; maliyeti 0)';
COMMENT ON COLUMN "ai_requests"."batch_id" IS 'Toplu iş (ai_batches.id); canlı çağrıda boş';
COMMENT ON COLUMN "ai_requests"."user_id" IS 'Çağrının yapıldığı öğrenci; yalnızca günlük sınır için, yapay zekâya gitmez. İçerik gibi kişiye özel olmayan görevlerde boş. Kullanıcı silinirse boşalır.';
COMMENT ON COLUMN "ai_requests"."input_tokens" IS 'Önbellek dışı girdi token''ı';
COMMENT ON COLUMN "ai_requests"."output_tokens" IS 'Çıktı token''ı (düşünme dahil)';
COMMENT ON COLUMN "ai_requests"."cache_read_tokens" IS 'Önbellekten okunan girdi token''ı';
COMMENT ON COLUMN "ai_requests"."cache_write_tokens" IS 'Önbelleğe yazılan girdi token''ı';
COMMENT ON COLUMN "ai_requests"."cost_usd" IS 'Maliyet (USD), src/ai/pricing.ts tablosuyla; toplu işte %50 indirimli';
COMMENT ON COLUMN "ai_requests"."latency_ms" IS 'Canlı çağrının süresi (ms); toplu işte ve çağrı yapılmadıysa boş';
COMMENT ON COLUMN "ai_requests"."status" IS 'Sonuç: ok, refused, invalid_output, error ya da budget_exceeded';
COMMENT ON COLUMN "ai_requests"."error_code" IS 'Ayrıntı kodu, ör. "http_429", "cyber" (ret kategorisi), "daily_limit", "max_tokens"';
COMMENT ON COLUMN "ai_requests"."subject" IS 'Neyle ilgili olduğu, ör. "report:user-week"; kişisel veri içermez';
COMMENT ON COLUMN "ai_requests"."created_at" IS 'Kaydın oluşturulma zamanı';
COMMENT ON CONSTRAINT "ai_requests_mode_check" ON "ai_requests" IS 'Mod live, batch ya da mock olmalı';
COMMENT ON CONSTRAINT "ai_requests_status_check" ON "ai_requests" IS 'Sonuç ok, refused, invalid_output, error ya da budget_exceeded olmalı';
COMMENT ON CONSTRAINT "ai_requests_effort_check" ON "ai_requests" IS 'Efor low, medium ya da high olmalı';
COMMENT ON CONSTRAINT "ai_requests_tokens_check" ON "ai_requests" IS 'Token sayıları negatif olamaz';
COMMENT ON CONSTRAINT "ai_requests_cost_usd_check" ON "ai_requests" IS 'Maliyet negatif olamaz; sahte çağrının maliyeti 0';

COMMENT ON TABLE "ai_batches" IS 'Message Batches API''ye gönderilen toplu iş. Kimlik Anthropic''in verdiği kimliktir (sahte modda "mock_..."). Sonuçlar ai_batch_items''a ve her öğe için ai_requests''e yazılır.';
COMMENT ON COLUMN "ai_batches"."id" IS 'Toplu işin kimliği, ör. "msgbatch_01..."';
COMMENT ON COLUMN "ai_batches"."task" IS 'Görev, ör. "content.generate"';
COMMENT ON COLUMN "ai_batches"."status" IS 'in_progress, canceling, ended (sonuçlar hazır) ya da collected (sonuçlar işlendi)';
COMMENT ON COLUMN "ai_batches"."attempt" IS 'Kaçıncı deneme: 1 ilk gönderim, 2 başarısız öğelerin tekrarı';
COMMENT ON COLUMN "ai_batches"."request_count" IS 'Gönderilen istek sayısı';
COMMENT ON COLUMN "ai_batches"."succeeded_count" IS 'Başarıyla dönen istek sayısı (ret ve şemaya uymayan yanıtlar dahil)';
COMMENT ON COLUMN "ai_batches"."errored_count" IS 'Hata dönen istek sayısı';
COMMENT ON COLUMN "ai_batches"."canceled_count" IS 'İptal edilen istek sayısı';
COMMENT ON COLUMN "ai_batches"."expired_count" IS 'Süresi dolan (24 saatte bitmeyen) istek sayısı';
COMMENT ON COLUMN "ai_batches"."created_at" IS 'Gönderilme zamanı';
COMMENT ON COLUMN "ai_batches"."ended_at" IS 'Bitme zamanı (Anthropic''e göre); bitmediyse boş';
COMMENT ON CONSTRAINT "ai_batches_status_check" ON "ai_batches" IS 'Durum in_progress, canceling, ended ya da collected olmalı';
COMMENT ON CONSTRAINT "ai_batches_attempt_check" ON "ai_batches" IS 'Deneme 1 ya da 2 olmalı (başarısız öğeler bir kez tekrar denenir)';

COMMENT ON TABLE "ai_batch_items" IS 'Toplu işin bir öğesi: girdisi, durumu ve çıktısı. Başarısız öğe bir kez yeni bir toplu işle tekrar gönderilir; o zaman batch_id yeni işe geçer ve attempt 2 olur.';
COMMENT ON COLUMN "ai_batch_items"."id" IS 'Birincil anahtar (rastgele, 32 karakter); API''ye custom_id olarak gider, sonuçlar bununla eşlenir';
COMMENT ON COLUMN "ai_batch_items"."batch_id" IS 'Öğenin şu anki toplu işi (ai_batches.id); iş silinirse öğe de silinir';
COMMENT ON COLUMN "ai_batch_items"."key" IS 'Çağıranın anahtarı, ör. "question:istanbul-03-q2"; kişisel veri içermez';
COMMENT ON COLUMN "ai_batch_items"."input" IS 'Görevin girdisi (jsonb); yalnızca görev şemasından geçmiş veri, kişisel veri içermez';
COMMENT ON COLUMN "ai_batch_items"."status" IS 'pending, ok, refused, invalid_output ya da error';
COMMENT ON COLUMN "ai_batch_items"."attempt" IS 'Kaçıncı deneme: 1 ya da 2';
COMMENT ON COLUMN "ai_batch_items"."output" IS 'Şemadan geçmiş çıktı (jsonb); yalnızca ok iken dolu';
COMMENT ON COLUMN "ai_batch_items"."error_code" IS 'Ayrıntı kodu, ör. "expired", "api_error", "max_tokens"';
COMMENT ON COLUMN "ai_batch_items"."created_at" IS 'Kaydın oluşturulma zamanı';
COMMENT ON COLUMN "ai_batch_items"."updated_at" IS 'Kaydın son güncellenme zamanı (uygulama tarafından otomatik)';
COMMENT ON CONSTRAINT "ai_batch_items_status_check" ON "ai_batch_items" IS 'Durum pending, ok, refused, invalid_output ya da error olmalı';
COMMENT ON CONSTRAINT "ai_batch_items_attempt_check" ON "ai_batch_items" IS 'Deneme 1 ya da 2 olmalı';
COMMENT ON CONSTRAINT "ai_batch_items_output_check" ON "ai_batch_items" IS 'Çıktı yalnızca ok durumunda dolu olur';

COMMENT ON VIEW "v_ai_cost_monthly" IS 'Ay (Türkiye saati) ve görev başına yapay zekâ çağrı sayısı, token ve maliyet (USD). Sahte (mock) çağrılar dahil değildir.';
