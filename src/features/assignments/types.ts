/**
 * Öğrencinin ödevleri: `GET /me/assignments`
 * (server/src/modules/assignments/student-assignments.routes.ts). Sunucu değişirse burayı da
 * güncelleyin.
 */
import type { CityId } from '@/design/cities';

export type AssignmentStatus = 'DONE' | 'STARTED' | 'NOT_STARTED';

export type MyAssignment = {
  id: string;
  title: string | null;
  /** Öğretmenin öğrencilere notu. */
  note: string | null;
  /** "YYYY-AA-GG" (Türkiye günü). */
  startsOn: string;
  dueOn: string;
  className: string;
  teacherName: string;
  status: AssignmentStatus;
  lessons: { id: string; title: string; city: CityId; status: AssignmentStatus; late: boolean }[];
};

/** Bugün etkin ya da son günü en fazla 7 gün önce geçmiş ödevler, son güne göre. */
export type MyAssignmentsResponse = { assignments: MyAssignment[] };
