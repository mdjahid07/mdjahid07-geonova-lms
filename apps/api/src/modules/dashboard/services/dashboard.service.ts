import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service';
import { StudySessionsService } from './study-sessions.service';

/**
 * Student dashboard aggregation (read-side). Assembles the "continue learning"
 * card, cross-course progress, study-hours, and streak from the enrollment /
 * progress / study-session tables written in earlier phases.
 */
@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly study: StudySessionsService,
  ) {}

  async student(userId: string) {
    const enrollments = await this.prisma.enrollment.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
    });
    const courseIds = enrollments.map((e) => e.courseId);
    const courses = await this.prisma.course.findMany({
      where: { id: { in: courseIds } },
      select: { id: true, slug: true, title: true, thumbnailUrl: true, lessonCount: true },
    });
    const courseById = new Map(courses.map((c) => [c.id, c]));

    const active = enrollments.filter((e) => e.status === 'ACTIVE');
    const completed = enrollments.filter((e) => e.status === 'COMPLETED');

    // Continue-learning: most recently touched active enrollment + next lesson.
    let continueCard: any = null;
    const latest = active[0];
    if (latest) {
      const nextLesson = await this.nextIncompleteLesson(latest.id, latest.courseId);
      continueCard = {
        enrollmentId: latest.id,
        course: courseById.get(latest.courseId) ?? null,
        progressPct: Number(latest.progressPct),
        nextLesson,
      };
    }

    const [studyTotal, study7d, streak] = await Promise.all([
      this.study.totalSeconds(userId),
      this.study.totalSeconds(userId, 7),
      this.study.currentStreak(userId),
    ]);

    return {
      stats: {
        coursesEnrolled: enrollments.length,
        active: active.length,
        completed: completed.length,
        studyHoursTotal: Math.round((studyTotal / 3600) * 10) / 10,
        studyHours7d: Math.round((study7d / 3600) * 10) / 10,
        streakDays: streak,
      },
      continueLearning: continueCard,
      courses: enrollments.map((e) => ({
        enrollmentId: e.id,
        status: e.status,
        progressPct: Number(e.progressPct),
        completedAt: e.completedAt,
        course: courseById.get(e.courseId) ?? null,
      })),
    };
  }

  /** First not-yet-completed lesson in curriculum order for an enrollment. */
  private async nextIncompleteLesson(enrollmentId: string, courseId: string) {
    const lessons = await this.prisma.lesson.findMany({
      where: { courseId, deletedAt: null },
      orderBy: [{ module: { sortOrder: 'asc' } }, { sortOrder: 'asc' }],
      select: { id: true, title: true, type: true, moduleId: true },
    });
    const done = await this.prisma.lessonProgress.findMany({
      where: { enrollmentId, completed: true },
      select: { lessonId: true },
    });
    const doneSet = new Set(done.map((d) => d.lessonId));
    const next = lessons.find((l) => !doneSet.has(l.id));
    return next ?? null;
  }
}
