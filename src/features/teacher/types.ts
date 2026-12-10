import type { CityId } from '@/design/cities';

/** Sunucudaki `GET/POST/PATCH /teacher/classes` yanıtlarındaki sınıf (server/src/modules/classes). */
export type TeacherClass = {
  id: string;
  name: string;
  gradeLevel: number | null;
  joinCode: string;
  archived: boolean;
  memberCount: number;
  createdAt: string;
};

export type ClassMember = {
  id: string;
  name: string;
  username: string;
  grade: number | null;
  joinedAt: string;
  /** Son okumanın başlangıcı; hiç okumadıysa `null`. */
  lastReadAt: string | null;
};

export type ClassListResponse = { classes: TeacherClass[] };
export type ClassResponse = { class: TeacherClass };
export type ClassDetailResponse = { class: TeacherClass; members: ClassMember[] };

/* Öğretmen paneli (Ö1): server/src/modules/teacher/teacher-panel.routes.ts ve
   server/src/modules/assignments/. Sunucu değişirse burayı da güncelleyin. */

export type ClassPeriod = 'week' | 'month';

/** Soru türü sonucu; `type` sunucudaki `QuestionType` anahtarı (ör. `ANA_FIKIR`). */
export type QuestionTypeResult = {
  type: string;
  label: string;
  answered: number;
  firstTryCorrect: number;
  /** 0-1; cevap yoksa `null`. */
  rate: number | null;
};

/** Bir dönemin sınıf sayıları. Anlama 0-1. */
export type PeriodNumbers = {
  /** Dönemin ilk günü, "YYYY-AA-GG". */
  start: string;
  activeCount: number;
  readMinutes: number;
  textsRead: number;
  medianWpm: number | null;
  comprehension: number | null;
  rushedCount: number;
  inactiveCount: number;
};

/** Öğrenciler listesinin satırı: dönemin hız ve anlaması, son okuma ya da egzersiz. */
export type StudentPeriodRow = {
  id: string;
  name: string;
  lastActivityAt: string | null;
  medianWpm: number | null;
  comprehension: number | null;
  rushedCount: number;
};

/** GET /teacher/classes/:id/summary?period=week|month */
export type ClassSummaryResponse = {
  period: ClassPeriod;
  memberCount: number;
  current: PeriodNumbers & {
    weakestTypes: QuestionTypeResult[];
    inactive: { id: string; name: string }[];
    students: StudentPeriodRow[];
  };
  previous: PeriodNumbers;
};

export type ProgressStatus = 'DONE' | 'STARTED' | 'NOT_STARTED';

/** Ödevin ortak alanları (`toApiAssignment`). Günler "YYYY-AA-GG". */
export type Assignment = {
  id: string;
  title: string | null;
  note: string | null;
  startsOn: string;
  dueOn: string;
  wholeClass: boolean;
  lessons: { id: string; title: string; city: CityId }[];
};

/** Bir öğrencinin bir ödevdeki durumu (`studentProgress`). */
export type StudentAssignmentProgress = {
  status: ProgressStatus;
  late: boolean;
  comprehension: number | null;
  lessons: {
    id: string;
    title: string;
    city: CityId;
    status: ProgressStatus;
    doneOn: string | null;
    late: boolean;
    comprehension: number | null;
  }[];
};

/** GET /teacher/classes/:id/students/:userId */
export type StudentDetailResponse = {
  student: {
    id: string;
    name: string;
    grade: number;
    level: number;
    city: CityId;
    streak: number;
    lokum: number;
    joinedAt: string;
    lastActivityAt: string | null;
  };
  /** Seviye belirleme sonucu; anlama 0-1. */
  baseline: {
    gradeBand: string;
    wordsPerMinute: number;
    comprehension: number;
    measuredAt: string;
  } | null;
  /** Son 8 hafta, eskiden yeniye; boş haftada değerler `null`. */
  weeks: {
    start: string;
    readMinutes: number;
    readingCount: number;
    medianWpm: number | null;
    comprehension: number | null;
    rushedCount: number;
  }[];
  questionTypes: QuestionTypeResult[];
  recentReadings: {
    title: string;
    startedAt: string;
    wordsPerMinute: number;
    /** Kitaplık okumasında `null`. */
    comprehension: number | null;
    rushed: boolean;
  }[];
  /** Ders listesi ilerlemeli hâlidir (`studentProgress` ödevin derslerini ezer). */
  assignments: (Omit<Assignment, 'lessons'> & StudentAssignmentProgress)[];
};

/** GET /teacher/classes/:id/assignments listesindeki ödev. */
export type AssignmentSummary = Assignment & {
  studentCount: number;
  counts: { done: number; started: number; notStarted: number };
  comprehension: number | null;
};

/** GET /teacher/classes/:id/assignments */
export type ClassAssignmentsResponse = { active: AssignmentSummary[]; past: AssignmentSummary[] };

/** GET /teacher/lessons: ödev verilebilecek hikâyeler, yolculuk sırasıyla (sandık yok). */
export type CatalogResponse = {
  lessons: {
    id: string;
    city: CityId;
    position: number;
    title: string;
    summary: string;
    gradeBands: string[];
  }[];
};

/** POST /teacher/classes/:id/assignments gövdesi; `studentIds` yoksa bütün sınıf. */
export type CreateAssignmentInput = {
  title?: string;
  note?: string;
  startsOn: string;
  dueOn: string;
  lessonIds: string[];
  studentIds?: string[];
};

/** PATCH /teacher/assignments/:id gövdesi; boş metin başlığı ya da notu siler. */
export type UpdateAssignmentInput = { title?: string; note?: string; dueOn?: string };

/** POST ve PATCH yanıtı. */
export type AssignmentResponse = { assignment: AssignmentSummary };

/** GET /teacher/assignments/:id: hedeflenen (şu anki) öğrenciler, ad sırasıyla. */
export type AssignmentDetailResponse = {
  assignment: AssignmentSummary;
  students: ({ id: string; name: string } & StudentAssignmentProgress)[];
};
