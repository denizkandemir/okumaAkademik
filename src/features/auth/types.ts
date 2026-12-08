export const GRADES = [1, 2, 3, 4, 5, 6, 7, 8] as const;
export type Grade = (typeof GRADES)[number];

export type UserRole = 'STUDENT' | 'TEACHER';

/**
 * Kullanıcılar çocuk olduğu için kişisel veri en aza indirilir: e-posta, doğum tarihi vb. tutulmaz.
 */
export type StudentUser = {
  id: string;
  username: string;
  name: string;
  role: 'STUDENT';
  grade: Grade;
};

/** Öğretmenin sınıfı (`grade`) yoktur; uygulamada ayrı alanı (`/teacher`) görür. */
export type TeacherUser = {
  id: string;
  username: string;
  name: string;
  role: 'TEACHER';
  grade: null;
};

export type User = StudentUser | TeacherUser;

export type SignInInput = {
  username: string;
  password: string;
};

export type SignUpInput = SignInInput & {
  name: string;
  grade: Grade;
};

export type AuthResponse = {
  token: string;
  user: User;
};
