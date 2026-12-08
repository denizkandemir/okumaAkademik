import type { UserRole } from '../../generated/prisma/enums.js';

/**
 * İstemciye dönen kullanıcı. `passwordHash` gibi alanlar asla buraya eklenmemeli.
 * Öğrencinin `grade` alanı 1-8'dir; öğretmeninki `null` (veritabanında `users_role_grade_check`).
 */
export type PublicUser = {
  id: string;
  username: string;
  name: string;
  role: UserRole;
  grade: number | null;
};

export const publicUserSelect = {
  id: true,
  username: true,
  name: true,
  role: true,
  grade: true,
} as const;

export function toPublicUser(user: PublicUser): PublicUser {
  return {
    id: user.id,
    username: user.username,
    name: user.name,
    role: user.role,
    grade: user.grade,
  };
}
