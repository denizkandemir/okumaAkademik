import { api } from '@/lib/api';

/** Öğrencinin sınıfı (`GET /me/classes`, `POST /me/classes/join`): yalnızca ad ve öğretmen. */
export type StudentClass = {
  id: string;
  name: string;
  teacherName: string;
  joinedAt: string;
};

export type StudentClassesResponse = { classes: StudentClass[] };

export const JOIN_CODE_LENGTH = 6;

/**
 * Yazılan ya da yapıştırılan kodu düzeltir: büyük harf, boşluk ve tire yok, en fazla 6 karakter.
 * Sunucu da aynı kuralla karşılaştırır (server/src/lib/join-code.ts).
 */
export function normalizeJoinCode(input: string): string {
  return input
    .replace(/[\s-]+/g, '')
    .toLocaleUpperCase('en-US')
    .slice(0, JOIN_CODE_LENGTH);
}

export async function joinClass(code: string): Promise<StudentClass> {
  const { class: joined } = await api.post<{ class: StudentClass }>('/me/classes/join', {
    code,
    consent: true,
  });
  return joined;
}
