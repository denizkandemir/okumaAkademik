import type { FastifyInstance } from 'fastify';

import { requireStudent } from '../../plugins/auth.js';
import {
  assignmentSelect,
  loadStudentProgressRows,
  studentProgress,
  toApiAssignment,
} from './assignment-progress.js';

export async function studentAssignmentsRoutes(app: FastifyInstance) {
  const { prisma } = app;

  /**
   * "Öğretmeninden ödev" kartı: arşivlenmemiş sınıflarından, kendisine düşen, bugün etkin ya da
   * bitişinin üstünden en fazla 7 gün geçmiş ödevler (bitişe göre). Durum okumalardan hesaplanır;
   * sınıftan çıkarılan öğrenci o sınıfın ödevlerini görmez.
   */
  app.get('/me/assignments', { preHandler: app.authenticate }, async (request) => {
    const { user } = requireStudent(request);
    const rows = await loadStudentProgressRows(prisma, user.id);
    const ids = [...new Set(rows.map((row) => row.assignmentId))];
    const assignments = await prisma.assignment.findMany({
      where: { id: { in: ids } },
      orderBy: [{ dueOn: 'asc' }, { createdAt: 'asc' }],
      select: {
        ...assignmentSelect,
        class: { select: { name: true, teacher: { select: { name: true } } } },
      },
    });
    return {
      assignments: assignments.map((assignment) => {
        const { id, title, note, startsOn, dueOn } = toApiAssignment(assignment);
        const progress = studentProgress(
          assignment,
          rows.filter((row) => row.assignmentId === assignment.id),
        );
        return {
          id,
          title,
          note,
          startsOn,
          dueOn,
          className: assignment.class.name,
          teacherName: assignment.class.teacher.name,
          status: progress.status,
          lessons: progress.lessons.map((lesson) => ({
            id: lesson.id,
            title: lesson.title,
            city: lesson.city,
            status: lesson.status,
            late: lesson.late,
          })),
        };
      }),
    };
  });
}
