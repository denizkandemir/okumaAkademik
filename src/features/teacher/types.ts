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
