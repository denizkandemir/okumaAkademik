-- Ö0: kullanıcı rolü (öğrenci/öğretmen), sınıflar ve sınıf üyelikleri. Tablo SQL'i `prisma migrate dev
-- --create-only` ile üretildi; CHECK kısıtları ve açıklamalar elle eklendi.

-- CreateEnum
CREATE TYPE "user_role" AS ENUM ('STUDENT', 'TEACHER');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "role" "user_role" NOT NULL DEFAULT 'STUDENT',
ALTER COLUMN "grade" DROP NOT NULL;

-- CreateTable
CREATE TABLE "classes" (
    "id" TEXT NOT NULL,
    "teacher_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "grade_level" INTEGER,
    "join_code" TEXT NOT NULL,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "classes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "class_members" (
    "class_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "joined_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "class_members_pkey" PRIMARY KEY ("class_id","user_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "classes_join_code_key" ON "classes"("join_code");

-- CreateIndex
CREATE INDEX "classes_teacher_id_idx" ON "classes"("teacher_id");

-- CreateIndex
CREATE INDEX "class_members_user_id_idx" ON "class_members"("user_id");

-- AddForeignKey
ALTER TABLE "classes" ADD CONSTRAINT "classes_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_members" ADD CONSTRAINT "class_members_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_members" ADD CONSTRAINT "class_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Öğrencinin sınıfı 1-8, öğretmenin sınıfı yok. Eski aralık kısıtının yerini alır.
ALTER TABLE "users" DROP CONSTRAINT "users_grade_range_check";
ALTER TABLE "users" ADD CONSTRAINT "users_role_grade_check" CHECK (
  ("role" = 'STUDENT' AND "grade" BETWEEN 1 AND 8) OR ("role" = 'TEACHER' AND "grade" IS NULL)
);
ALTER TABLE "classes" ADD CONSTRAINT "classes_name_length_check" CHECK (char_length("name") BETWEEN 1 AND 40);
ALTER TABLE "classes" ADD CONSTRAINT "classes_grade_level_range_check" CHECK ("grade_level" BETWEEN 1 AND 8);
ALTER TABLE "classes" ADD CONSTRAINT "classes_join_code_format_check" CHECK ("join_code" ~ '^[A-HJKMNP-Z2-9]{6}$');

COMMENT ON TYPE "user_role" IS 'Kullanıcının rolü: STUDENT (öğrenci), TEACHER (öğretmen; herkese açık kayıtla açılmaz)';
COMMENT ON TABLE "users" IS 'Uygulamaya kayıtlı kullanıcı: öğrenci ya da öğretmen. Kişisel veri en aza indirilmiştir (e-posta, doğum tarihi yok).';
COMMENT ON COLUMN "users"."role" IS 'Rolü: STUDENT ya da TEACHER';
COMMENT ON COLUMN "users"."grade" IS 'Okuduğu sınıf, 1-8 arası, ör. 3. Öğretmende boştur (NULL).';
COMMENT ON CONSTRAINT "users_role_grade_check" ON "users" IS 'Öğrencinin sınıfı 1-8 arasında olmalı; öğretmenin sınıfı boş olmalı';

COMMENT ON TABLE "classes" IS 'Öğretmenin açtığı sınıf. Öğrenciler katılım koduyla katılır. Arşivlenen sınıf listede gizlenir ve koduyla katılınamaz. Öğretmen silinirse sınıfları da silinir (cascade).';
COMMENT ON COLUMN "classes"."id" IS 'Birincil anahtar (cuid; seed''de okunur kimlik, ör. "seed-class-4a")';
COMMENT ON COLUMN "classes"."teacher_id" IS 'Sınıfı açan öğretmen';
COMMENT ON COLUMN "classes"."name" IS 'Sınıfın adı, 1-40 karakter, ör. "4-A Okuma"';
COMMENT ON COLUMN "classes"."grade_level" IS 'Sınıf düzeyi (isteğe bağlı), 1-8 arası, ör. 4';
COMMENT ON COLUMN "classes"."join_code" IS 'Katılım kodu: 6 karakter, büyük harf, benzer görünen karakterler yok (0/O, 1/I/L), ör. "PRL4AA"';
COMMENT ON COLUMN "classes"."archived_at" IS 'Arşivlenme zamanı; boşsa sınıf etkin';
COMMENT ON COLUMN "classes"."created_at" IS 'Kaydın oluşturulma zamanı';
COMMENT ON COLUMN "classes"."updated_at" IS 'Kaydın son güncellenme zamanı (uygulama tarafından otomatik)';
COMMENT ON CONSTRAINT "classes_name_length_check" ON "classes" IS 'Sınıf adı 1-40 karakter olmalı';
COMMENT ON CONSTRAINT "classes_grade_level_range_check" ON "classes" IS 'Sınıf düzeyi 1 ile 8 arasında olmalı';
COMMENT ON CONSTRAINT "classes_join_code_format_check" ON "classes" IS 'Katılım kodu 6 karakter: büyük harf ve rakam, 0/O/1/I/L yok';

COMMENT ON TABLE "class_members" IS 'Bir öğrencinin bir sınıfa üyeliği. Yalnızca öğrenciler üye olabilir (kodda denetlenir). Öğrenci ya da sınıf silinirse üyelik de silinir (cascade); üyeliğin silinmesi öğrencinin verisine dokunmaz.';
COMMENT ON COLUMN "class_members"."class_id" IS 'Sınıf';
COMMENT ON COLUMN "class_members"."user_id" IS 'Öğrenci';
COMMENT ON COLUMN "class_members"."joined_at" IS 'Sınıfa katılma zamanı';
