import type { PrismaClient } from '../../db.js';
import { Prisma } from '../../generated/prisma/client.js';
import { toApiCity } from '../../lib/city.js';
import { periodStarts } from '../../lib/periods.js';

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Ödev durumu saklanmaz; `v_assignment_progress` görünümü okumalardan hesaplar (tek hesap yeri).
 * Öğretmen paneli ve öğrencinin uygulaması bu dosyadaki fonksiyonlarla aynı satırları okur.
 */

export type ProgressStatus = 'DONE' | 'STARTED' | 'NOT_STARTED';

/** Görünümün bir satırı: ödev × öğrenci × ders. Günler "YYYY-MM-DD". */
export type ProgressRow = {
  assignmentId: string;
  classId: string;
  userId: string;
  lessonId: string;
  lessonPosition: number;
  status: ProgressStatus;
  doneOn: string | null;
  late: boolean;
  comprehension: number | null;
};

type RawRow = {
  assignment_id: string;
  class_id: string;
  user_id: string;
  lesson_id: string;
  lesson_position: number;
  status: ProgressStatus;
  done_on: string | null;
  is_late: boolean;
  comprehension: number | null;
};

/** Bugünün tarihi (Türkiye günü), "YYYY-MM-DD". */
export function todayKey(now: Date = new Date()): string {
  return periodStarts('day', now).current;
}

/** Bitiş gününden sonra öğrencinin ödevi görmeye devam ettiği gün sayısı. */
export const SHOWN_DAYS_AFTER_DUE = 7;

/**
 * Öğrencinin ödev penceresi: sınıfı arşivlenmemiş, başlamış ve bitişinin üstünden en fazla 7 gün
 * geçmiş ödevler. `GET /me/assignments` ve kilitli dersin ödev olarak açılması aynı kuralı kullanır.
 */
function studentWindow(today: string) {
  return Prisma.sql`c.archived_at IS NULL
    AND p.starts_on <= ${today}::date
    AND p.due_on >= ${today}::date - ${SHOWN_DAYS_AFTER_DUE}::integer`;
}

function toRow(row: RawRow): ProgressRow {
  return {
    assignmentId: row.assignment_id,
    classId: row.class_id,
    userId: row.user_id,
    lessonId: row.lesson_id,
    lessonPosition: row.lesson_position,
    status: row.status,
    doneOn: row.done_on,
    late: row.is_late,
    comprehension: row.comprehension,
  };
}

const SELECT_ROWS = Prisma.sql`
  SELECT p.assignment_id, p.class_id, p.user_id, p.lesson_id, p.lesson_position, p.status,
    p.done_on::text AS done_on, p.is_late, p.comprehension::float8 AS comprehension
  FROM v_assignment_progress p
  JOIN classes c ON c.id = p.class_id`;

/** Verilen ödevlerin satırları (hedeflenen şu anki üyeler × dersler). */
export async function loadProgressRows(
  db: Db,
  filter: { assignmentIds: string[]; userId?: string },
): Promise<ProgressRow[]> {
  if (filter.assignmentIds.length === 0) return [];
  const rows = await db.$queryRaw<RawRow[]>`${SELECT_ROWS}
    WHERE p.assignment_id = ANY(${filter.assignmentIds}::text[])
      ${filter.userId ? Prisma.sql`AND p.user_id = ${filter.userId}` : Prisma.empty}
    ORDER BY p.assignment_id, p.user_id, p.lesson_position`;
  return rows.map(toRow);
}

/** Öğrencinin şu an görebildiği ödevlerinin satırları (öğrenci penceresi). */
export async function loadStudentProgressRows(
  db: Db,
  userId: string,
  now: Date = new Date(),
): Promise<ProgressRow[]> {
  const rows = await db.$queryRaw<RawRow[]>`${SELECT_ROWS}
    WHERE p.user_id = ${userId} AND ${studentWindow(todayKey(now))}
    ORDER BY p.due_on, p.assignment_id, p.lesson_position`;
  return rows.map(toRow);
}

/**
 * Öğrencinin ödev olarak açabildiği dersler: öğrenci penceresindeki ödevlerin dersleri. Yolculukta
 * kilitli bu dersler "ödev" modunda okunur (bkz. lessons.routes.ts).
 */
export async function assignedLessonIds(
  db: Db,
  userId: string,
  now: Date = new Date(),
): Promise<Set<string>> {
  const rows = await db.$queryRaw<{ lesson_id: string }[]>`
    SELECT DISTINCT p.lesson_id
    FROM v_assignment_progress p
    JOIN classes c ON c.id = p.class_id
    WHERE p.user_id = ${userId} AND ${studentWindow(todayKey(now))}`;
  return new Set(rows.map((row) => row.lesson_id));
}

/** Öğrencinin ödevdeki toplam durumu: bütün dersler bittiyse DONE, biri bile başladıysa STARTED. */
export function studentAssignmentStatus(statuses: readonly ProgressStatus[]): ProgressStatus {
  if (statuses.length > 0 && statuses.every((status) => status === 'DONE')) return 'DONE';
  if (statuses.some((status) => status !== 'NOT_STARTED')) return 'STARTED';
  return 'NOT_STARTED';
}

/** Ortalama (2 ondalık); değer yoksa null. */
export function meanOf(values: readonly (number | null)[]): number | null {
  const present = values.filter((value): value is number => value !== null);
  if (present.length === 0) return null;
  return Math.round((present.reduce((sum, value) => sum + value, 0) / present.length) * 100) / 100;
}

/** Veritabanındaki gün (DATE, UTC gece yarısı) → "YYYY-MM-DD". */
export function dateKeyOf(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Ödev okunurken birlikte gelen alanlar (dersler ödevdeki sırasıyla). */
export const assignmentSelect = {
  id: true,
  classId: true,
  title: true,
  note: true,
  startsOn: true,
  dueOn: true,
  lessons: {
    orderBy: { position: 'asc' },
    select: { lesson: { select: { id: true, title: true, city: true } } },
  },
  _count: { select: { targets: true } },
} as const satisfies Prisma.AssignmentSelect;

export type AssignmentRecord = Prisma.AssignmentGetPayload<{ select: typeof assignmentSelect }>;

/** Ödevin API biçimi: hedef yoksa bütün sınıfındır (`wholeClass`). */
export function toApiAssignment(assignment: AssignmentRecord) {
  return {
    id: assignment.id,
    title: assignment.title,
    note: assignment.note,
    startsOn: dateKeyOf(assignment.startsOn),
    dueOn: dateKeyOf(assignment.dueOn),
    wholeClass: assignment._count.targets === 0,
    lessons: assignment.lessons.map(({ lesson }) => ({
      id: lesson.id,
      title: lesson.title,
      city: toApiCity(lesson.city),
    })),
  };
}

/** Bir öğrencinin bir ödevdeki durumu: ders başına (ödevdeki sırayla) ve toplam. */
export function studentProgress(assignment: AssignmentRecord, rows: readonly ProgressRow[]) {
  const byLesson = new Map(rows.map((row) => [row.lessonId, row]));
  const lessons = assignment.lessons.map(({ lesson }) => {
    const row = byLesson.get(lesson.id);
    return {
      id: lesson.id,
      title: lesson.title,
      city: toApiCity(lesson.city),
      status: row?.status ?? ('NOT_STARTED' as ProgressStatus),
      doneOn: row?.doneOn ?? null,
      late: row?.late ?? false,
      comprehension: row?.comprehension ?? null,
    };
  });
  return {
    status: studentAssignmentStatus(lessons.map((lesson) => lesson.status)),
    late: lessons.some((lesson) => lesson.late),
    comprehension: meanOf(lessons.map((lesson) => lesson.comprehension)),
    lessons,
  };
}
