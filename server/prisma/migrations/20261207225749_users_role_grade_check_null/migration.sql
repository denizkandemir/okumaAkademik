-- users_role_grade_check düzeltmesi: "grade" NULL iken `BETWEEN` NULL döner ve CHECK NULL'ı geçirir;
-- sınıfı boş bir öğrenci kaydedilebiliyordu. Öğrencide "grade" açıkça NOT NULL istenir.
ALTER TABLE "users" DROP CONSTRAINT "users_role_grade_check";
ALTER TABLE "users" ADD CONSTRAINT "users_role_grade_check" CHECK (
  ("role" = 'STUDENT' AND "grade" IS NOT NULL AND "grade" BETWEEN 1 AND 8)
  OR ("role" = 'TEACHER' AND "grade" IS NULL)
);
COMMENT ON CONSTRAINT "users_role_grade_check" ON "users" IS 'Öğrencinin sınıfı 1-8 arasında olmalı; öğretmenin sınıfı boş olmalı';
