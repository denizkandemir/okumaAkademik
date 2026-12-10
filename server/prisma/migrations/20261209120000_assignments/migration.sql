-- Ö1: hikâye ödevleri. Tablo SQL'i `prisma migrate diff` ile üretildi; CHECK kısıtları ve açıklamalar
-- elle eklendi. Ödevin durumu saklanmaz; bir sonraki migration'daki v_assignment_progress hesaplar.
-- Yeni enum değeri (ASSIGNMENT) aynı işlemde kullanılamadığı için kısmi tekil index sonraki
-- migration'dadır.

-- AlterEnum
ALTER TYPE "lokum_reason" ADD VALUE 'ASSIGNMENT';

-- CreateTable
CREATE TABLE "assignments" (
    "id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "teacher_id" TEXT NOT NULL,
    "title" TEXT,
    "note" TEXT,
    "starts_on" DATE NOT NULL,
    "due_on" DATE NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assignment_lessons" (
    "assignment_id" TEXT NOT NULL,
    "lesson_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "assignment_lessons_pkey" PRIMARY KEY ("assignment_id","lesson_id")
);

-- CreateTable
CREATE TABLE "assignment_targets" (
    "assignment_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,

    CONSTRAINT "assignment_targets_pkey" PRIMARY KEY ("assignment_id","user_id")
);

-- CreateIndex
CREATE INDEX "assignments_class_id_idx" ON "assignments"("class_id");

-- CreateIndex
CREATE INDEX "assignment_lessons_lesson_id_idx" ON "assignment_lessons"("lesson_id");

-- CreateIndex
CREATE UNIQUE INDEX "assignment_lessons_assignment_id_position_key" ON "assignment_lessons"("assignment_id", "position");

-- CreateIndex
CREATE INDEX "assignment_targets_user_id_idx" ON "assignment_targets"("user_id");

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignment_lessons" ADD CONSTRAINT "assignment_lessons_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "assignments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignment_lessons" ADD CONSTRAINT "assignment_lessons_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignment_targets" ADD CONSTRAINT "assignment_targets_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "assignments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignment_targets" ADD CONSTRAINT "assignment_targets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "assignments" ADD CONSTRAINT "assignments_title_length_check" CHECK ("title" IS NULL OR char_length("title") BETWEEN 1 AND 60);
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_note_length_check" CHECK ("note" IS NULL OR char_length("note") <= 200);
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_dates_check" CHECK ("due_on" >= "starts_on");
ALTER TABLE "assignment_lessons" ADD CONSTRAINT "assignment_lessons_position_range_check" CHECK ("position" BETWEEN 1 AND 5);

COMMENT ON TYPE "lokum_reason" IS 'Lokum kazanma sebebi: LESSON (hikâye), CHEST (sandık), LEVEL_UP (seviye atlama), CITY_UNLOCK (yeni şehir), EXERCISE (egzersiz, günde en fazla 3), ASSIGNMENT (kilitli ödev hikâyesi okundu; öğrenci ve ders başına bir kez)';

COMMENT ON TABLE "assignments" IS 'Öğretmenin bir sınıfa verdiği hikâye ödevi. Durumu saklanmaz; okumalardan hesaplanır (v_assignment_progress). Silinen ödev gizlenir (deleted_at), satırı kalır. Sınıf ya da öğretmen silinirse ödev de silinir (cascade).';
COMMENT ON COLUMN "assignments"."id" IS 'Birincil anahtar (cuid; seed''de okunur kimlik, ör. "seed-assignment-4a-aktif")';
COMMENT ON COLUMN "assignments"."class_id" IS 'Ödevin verildiği sınıf';
COMMENT ON COLUMN "assignments"."teacher_id" IS 'Ödevi veren öğretmen';
COMMENT ON COLUMN "assignments"."title" IS 'İsteğe bağlı başlık, 1-60 karakter, ör. "Hafta sonu okuması"';
COMMENT ON COLUMN "assignments"."note" IS 'Öğrencilere gösterilen isteğe bağlı not, en fazla 200 karakter';
COMMENT ON COLUMN "assignments"."starts_on" IS 'Başlangıç günü (Türkiye saati); bu günden önce başlayan okumalar sayılmaz';
COMMENT ON COLUMN "assignments"."due_on" IS 'Bitiş günü (Türkiye saati); başlangıçtan önce olamaz. Sonra bitirilen hikâye "geç" sayılır';
COMMENT ON COLUMN "assignments"."created_at" IS 'Kaydın oluşturulma zamanı';
COMMENT ON COLUMN "assignments"."updated_at" IS 'Kaydın son güncellenme zamanı (uygulama tarafından otomatik)';
COMMENT ON COLUMN "assignments"."deleted_at" IS 'Silinme zamanı; doluysa ödev hiçbir yerde görünmez';
COMMENT ON CONSTRAINT "assignments_title_length_check" ON "assignments" IS 'Başlık boş ya da 1-60 karakter olmalı';
COMMENT ON CONSTRAINT "assignments_note_length_check" ON "assignments" IS 'Not en fazla 200 karakter olabilir';
COMMENT ON CONSTRAINT "assignments_dates_check" ON "assignments" IS 'Bitiş günü başlangıç gününden önce olamaz';

COMMENT ON TABLE "assignment_lessons" IS 'Ödevdeki hikâye dersleri: ödev başına 1-5 hikâye, her biri bir kez (sandık olamaz; kodda denetlenir). Ödev ya da ders silinirse satır da silinir.';
COMMENT ON COLUMN "assignment_lessons"."assignment_id" IS 'Ödev';
COMMENT ON COLUMN "assignment_lessons"."lesson_id" IS 'Hikâye dersi';
COMMENT ON COLUMN "assignment_lessons"."position" IS 'Ödevdeki sıra, 1-5';
COMMENT ON CONSTRAINT "assignment_lessons_position_range_check" ON "assignment_lessons" IS 'Sıra 1 ile 5 arasında olmalı';

COMMENT ON TABLE "assignment_targets" IS 'Ödevin verildiği öğrenciler. Bir ödevin hiç satırı yoksa ödev bütün sınıfındır. Sınıftan çıkan öğrenci ödevi görmez (v_assignment_progress şu anki üyelikle süzer).';
COMMENT ON COLUMN "assignment_targets"."assignment_id" IS 'Ödev';
COMMENT ON COLUMN "assignment_targets"."user_id" IS 'Öğrenci; verilirken sınıfın üyesi olmalı (kodda denetlenir)';
