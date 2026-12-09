-- Ö1, 2. kısım: ödev lokumu, ödev durumu görünümü ve öğretmenlerin rapor görünümlerinden çıkarılması.
-- - lokum_entries: ASSIGNMENT satırı öğrenci ve ders başına en fazla bir kez (kısmi tekil index).
-- - v_user_summary, v_user_journey: yalnızca öğrenciler (Ö0 öğretmenleri de listeliyordu).
-- - v_reading_results_by_type: sona is_placement (sınıf ve öğrenci panelinde seviye belirleme hariç).
-- - v_assignment_progress: ödev × öğrenci × ders başına durum; panel ve öğrenci uygulaması aynı sayıyı okur.
-- CREATE OR REPLACE VIEW kolonları aynı sırayla korur; yeni kolon yalnızca sona eklenir.

CREATE UNIQUE INDEX "lokum_entries_user_id_lesson_id_assignment_key"
  ON "lokum_entries"("user_id", "lesson_id")
  WHERE "reason" = 'ASSIGNMENT';

COMMENT ON INDEX "lokum_entries_user_id_lesson_id_assignment_key" IS 'Ödev lokumu (ASSIGNMENT) öğrenci ve ders başına bir kez verilir';

CREATE OR REPLACE VIEW "v_user_summary" AS
SELECT
  u."username",
  u."name",
  u."grade",
  round(COALESCE(sum(rs."duration_seconds"), 0) / 60.0, 1) AS "total_reading_minutes",
  count(DISTINCT rs."text_id") FILTER (WHERE rs."completed") AS "completed_text_count",
  date_trunc('second', max(COALESCE(rs."ended_at", rs."started_at")) AT TIME ZONE 'Europe/Istanbul') AS "last_read_at"
FROM "users" u
LEFT JOIN "reading_sessions" rs ON rs."user_id" = u."id"
WHERE u."role" = 'STUDENT'
GROUP BY u."id", u."username", u."name", u."grade"
ORDER BY u."username";

COMMENT ON VIEW "v_user_summary" IS 'Öğrenci başına okuma özeti (tüm zamanlar); öğretmenler listelenmez';

CREATE OR REPLACE VIEW "v_user_journey" AS
WITH "completed" AS (
  SELECT "user_id", count(*)::integer AS "lesson_count"
  FROM "lesson_completions"
  GROUP BY "user_id"
),
"lokum" AS (
  SELECT "user_id", sum("amount")::integer AS "balance"
  FROM "lokum_entries"
  GROUP BY "user_id"
),
-- Okumanın bitirildiği gün: son kayıt anı (ended_at), yoksa başlangıç. Bitirilen egzersizler de sayılır.
"reading_days" AS (
  SELECT DISTINCT
    "user_id",
    (COALESCE("ended_at", "started_at") AT TIME ZONE 'Europe/Istanbul')::date AS "day"
  FROM "reading_sessions"
  WHERE "completed"
  UNION
  SELECT
    "user_id",
    ("finished_at" AT TIME ZONE 'Europe/Istanbul')::date AS "day"
  FROM "exercise_sessions"
  WHERE "finished_at" IS NOT NULL
),
-- Art arda günler aynı gruba düşer (gün - sıra numarası sabittir).
"runs" AS (
  SELECT "user_id", max("day") AS "last_day", count(*)::integer AS "length"
  FROM (
    SELECT "user_id", "day", "day" - (row_number() OVER (PARTITION BY "user_id" ORDER BY "day"))::integer AS "grp"
    FROM "reading_days"
  ) AS "numbered"
  GROUP BY "user_id", "grp"
),
"current_runs" AS (
  SELECT "user_id", "length"
  FROM "runs"
  WHERE "last_day" >= (now() AT TIME ZONE 'Europe/Istanbul')::date - 1
),
"last_read" AS (
  SELECT "user_id", max(COALESCE("ended_at", "started_at")) AS "at"
  FROM "reading_sessions"
  GROUP BY "user_id"
)
SELECT
  u."username",
  u."name",
  u."grade",
  COALESCE(c."lesson_count", 0) AS "completed_lesson_count",
  lv."level",
  (ARRAY['İstanbul', 'İzmir', 'Efes', 'Antalya', 'Kapadokya', 'Van'])[(lv."level" - 1) / 5 + 1] AS "current_city",
  COALESCE(l."balance", 0) AS "lokum_balance",
  COALESCE(cr."length", 0) AS "current_streak",
  date_trunc('second', lr."at" AT TIME ZONE 'Europe/Istanbul') AS "last_read_at"
FROM "users" u
LEFT JOIN "completed" c ON c."user_id" = u."id"
LEFT JOIN "lokum" l ON l."user_id" = u."id"
LEFT JOIN "current_runs" cr ON cr."user_id" = u."id"
LEFT JOIN "last_read" lr ON lr."user_id" = u."id"
CROSS JOIN LATERAL (SELECT LEAST(30, 1 + COALESCE(c."lesson_count", 0) / 2) AS "level") lv
WHERE u."role" = 'STUDENT'
ORDER BY u."username";

COMMENT ON VIEW "v_user_journey" IS 'Öğrenci başına yolculuk özeti: tamamlanan ders, seviye, şehir, lokum bakiyesi ve seri (hepsi türetilmiş); öğretmenler listelenmez';

CREATE OR REPLACE VIEW "v_reading_results_by_type" AS
WITH per_question AS (
  SELECT
    qa."reading_session_id",
    qa."question_id",
    (array_agg(qa."correct" ORDER BY qa."created_at", qa."id"))[1] AS "first_correct",
    count(*) FILTER (WHERE NOT qa."correct") AS "wrong"
  FROM "question_attempts" qa
  GROUP BY qa."reading_session_id", qa."question_id"
)
SELECT
  u."username",
  (rs."started_at" AT TIME ZONE 'Europe/Istanbul')::date AS "reading_date",
  t."title" AS "text_title",
  q."type" AS "question_type",
  count(*)::integer AS "questions_answered",
  (count(*) FILTER (WHERE pq."first_correct"))::integer AS "first_try_correct",
  sum(pq."wrong")::integer AS "wrong_attempts",
  rs."id" AS "reading_session_id",
  EXISTS (SELECT 1 FROM "placement_texts" pt WHERE pt."text_id" = rs."text_id") AS "is_placement"
FROM per_question pq
JOIN "questions" q ON q."id" = pq."question_id"
JOIN "reading_sessions" rs ON rs."id" = pq."reading_session_id"
JOIN "users" u ON u."id" = rs."user_id"
JOIN "texts" t ON t."id" = rs."text_id"
GROUP BY u."username", rs."id", rs."started_at", t."title", q."type"
ORDER BY rs."started_at" DESC, q."type";

COMMENT ON COLUMN "v_reading_results_by_type"."is_placement" IS 'Seviye belirleme okuması mı (sınıf ve öğrenci panelindeki soru türü sonuçlarına girmez)';

-- Ödev × öğrenci × ders. Hedef: ödevin assignment_targets satırları, yoksa bütün sınıf; her durumda
-- sınıfın şu anki üyeleri (çıkarılan öğrenci düşer). Silinen ödevler yok. Gün Türkiye saatiyledir.
CREATE VIEW "v_assignment_progress" AS
WITH "targets" AS (
  SELECT a."id" AS "assignment_id", a."class_id", a."starts_on", a."due_on", cm."user_id"
  FROM "assignments" a
  JOIN "class_members" cm ON cm."class_id" = a."class_id"
  WHERE a."deleted_at" IS NULL
    AND (
      NOT EXISTS (SELECT 1 FROM "assignment_targets" sel WHERE sel."assignment_id" = a."id")
      OR EXISTS (
        SELECT 1 FROM "assignment_targets" sel
        WHERE sel."assignment_id" = a."id" AND sel."user_id" = cm."user_id"
      )
    )
),
-- Başlangıç gününden itibaren açılan, dersin herhangi bir grup metnine ait okumalar.
"readings" AS (
  SELECT
    tg."assignment_id",
    tg."user_id",
    al."lesson_id",
    rs."id" AS "reading_session_id",
    rs."started_at",
    (rs."started_at" AT TIME ZONE 'Europe/Istanbul')::date AS "reading_date",
    m."questions_total" IS NOT NULL AS "with_questions",
    m."comprehension"
  FROM "targets" tg
  JOIN "assignment_lessons" al ON al."assignment_id" = tg."assignment_id"
  JOIN "lesson_texts" lt ON lt."lesson_id" = al."lesson_id"
  JOIN "reading_sessions" rs ON rs."user_id" = tg."user_id" AND rs."text_id" = lt."text_id"
  LEFT JOIN "reading_metrics" m ON m."reading_session_id" = rs."id"
  WHERE (rs."started_at" AT TIME ZONE 'Europe/Istanbul')::date >= tg."starts_on"
)
SELECT
  tg."assignment_id",
  tg."class_id",
  tg."user_id",
  u."username",
  al."lesson_id",
  al."position" AS "lesson_position",
  tg."starts_on",
  tg."due_on",
  CASE
    WHEN d."reading_session_id" IS NOT NULL THEN 'DONE'
    WHEN EXISTS (
      SELECT 1 FROM "readings" r
      WHERE r."assignment_id" = tg."assignment_id" AND r."user_id" = tg."user_id"
        AND r."lesson_id" = al."lesson_id"
    ) THEN 'STARTED'
    ELSE 'NOT_STARTED'
  END AS "status",
  d."reading_date" AS "done_on",
  COALESCE(d."reading_date" > tg."due_on", false) AS "is_late",
  d."comprehension",
  d."reading_session_id"
FROM "targets" tg
JOIN "assignment_lessons" al ON al."assignment_id" = tg."assignment_id"
JOIN "users" u ON u."id" = tg."user_id"
-- Dersi bitiren ilk okuma: bitmiş ve sorularla ölçülmüş (reading_metrics.questions_total dolu).
LEFT JOIN LATERAL (
  SELECT r."reading_session_id", r."reading_date", round(r."comprehension"::numeric, 2) AS "comprehension"
  FROM "readings" r
  WHERE r."assignment_id" = tg."assignment_id" AND r."user_id" = tg."user_id"
    AND r."lesson_id" = al."lesson_id" AND r."with_questions"
  ORDER BY r."started_at", r."reading_session_id"
  LIMIT 1
) d ON true
ORDER BY tg."assignment_id", u."username", al."position";

COMMENT ON VIEW "v_assignment_progress" IS 'Ödev × öğrenci × ders başına durum (hesaplanır, saklanmaz). Hedef: seçilen öğrenciler ya da bütün sınıf; yalnızca şu anki üyeler, silinen ödevler hariç';
COMMENT ON COLUMN "v_assignment_progress"."assignment_id" IS 'Ödev (assignments.id)';
COMMENT ON COLUMN "v_assignment_progress"."class_id" IS 'Sınıf (classes.id)';
COMMENT ON COLUMN "v_assignment_progress"."user_id" IS 'Öğrenci (users.id)';
COMMENT ON COLUMN "v_assignment_progress"."username" IS 'Öğrencinin kullanıcı adı';
COMMENT ON COLUMN "v_assignment_progress"."lesson_id" IS 'Ödevdeki hikâye dersi (lessons.id)';
COMMENT ON COLUMN "v_assignment_progress"."lesson_position" IS 'Dersin ödevdeki sırası (1-5)';
COMMENT ON COLUMN "v_assignment_progress"."starts_on" IS 'Ödevin başlangıç günü';
COMMENT ON COLUMN "v_assignment_progress"."due_on" IS 'Ödevin bitiş günü';
COMMENT ON COLUMN "v_assignment_progress"."status" IS 'DONE: başlangıçtan sonra bitmiş ve sorularla ölçülmüş okuma var; STARTED: başlangıçtan sonra açılmış okuma var; NOT_STARTED: hiç yok';
COMMENT ON COLUMN "v_assignment_progress"."done_on" IS 'Dersi bitiren ilk okumanın günü (Türkiye saati, okumanın başladığı gün); bitmediyse boş';
COMMENT ON COLUMN "v_assignment_progress"."is_late" IS 'Bitiş gününden sonra mı bitirildi';
COMMENT ON COLUMN "v_assignment_progress"."comprehension" IS 'Dersi bitiren ilk okumanın ilk deneme anlaması (0-1, 2 ondalık); bitmediyse boş';
COMMENT ON COLUMN "v_assignment_progress"."reading_session_id" IS 'Dersi bitiren ilk okuma (reading_sessions.id); bitmediyse boş';
