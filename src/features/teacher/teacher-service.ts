import type {
  AssignmentResponse,
  AssignmentSummary,
  ClassResponse,
  CreateAssignmentInput,
  TeacherClass,
  UpdateAssignmentInput,
} from './types';

import { api } from '@/lib/api';

export async function createClass(input: {
  name: string;
  gradeLevel: number | null;
}): Promise<TeacherClass> {
  const { class: created } = await api.post<ClassResponse>('/teacher/classes', input);
  return created;
}

export async function updateClass(
  id: string,
  input: { name?: string; archived?: boolean },
): Promise<TeacherClass> {
  const { class: updated } = await api.patch<ClassResponse>(`/teacher/classes/${id}`, input);
  return updated;
}

/** Yeni katılım kodu; eski kod hemen geçersiz olur. */
export async function regenerateCode(id: string): Promise<TeacherClass> {
  const { class: updated } = await api.post<ClassResponse>(`/teacher/classes/${id}/code`);
  return updated;
}

export async function removeMember(classId: string, userId: string): Promise<void> {
  await api.delete<void>(`/teacher/classes/${classId}/members/${userId}`);
}

export async function createAssignment(
  classId: string,
  input: CreateAssignmentInput,
): Promise<AssignmentSummary> {
  const { assignment } = await api.post<AssignmentResponse>(
    `/teacher/classes/${classId}/assignments`,
    input,
  );
  return assignment;
}

/** Başlık, not ve bitiş günü değişebilir; hikâyeler ve öğrenciler değişmez. */
export async function updateAssignment(
  id: string,
  input: UpdateAssignmentInput,
): Promise<AssignmentSummary> {
  const { assignment } = await api.patch<AssignmentResponse>(`/teacher/assignments/${id}`, input);
  return assignment;
}

export async function deleteAssignment(id: string): Promise<void> {
  await api.delete<void>(`/teacher/assignments/${id}`);
}
