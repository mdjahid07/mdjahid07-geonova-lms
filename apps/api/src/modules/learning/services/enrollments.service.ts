import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrismaService } from '../../../database/prisma.service';

@Injectable()
export class EnrollmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventEmitter2,
  ) {}

  /**
   * Free-tier / intro enrollment (PRD 1.9). Paid enrollment is provisioned by
   * the payments webhook saga in Phase 5 — this path only accepts price 0.
   */
  async enrollFree(userId: string, courseId: string) {
    const course = await this.prisma.course.findFirst({
      where: { id: courseId, status: 'PUBLISHED', deletedAt: null },
    });
    if (!course) throw new NotFoundException('Course not found or not published');
    if (Number(course.priceAmount) > 0) {
      throw new BadRequestException('This is a paid course — checkout required');
    }
    const existing = await this.prisma.enrollment.findUnique({
      where: { userId_courseId: { userId, courseId } },
    });
    if (existing) return { id: existing.id, status: existing.status };

    const enrollment = await this.prisma.enrollment.create({
      data: { userId, courseId, status: 'ACTIVE', courseVersion: course.version },
    });
    await this.prisma.course.update({
      where: { id: courseId },
      data: { enrollmentCount: { increment: 1 } },
    });
    this.events.emit('enrollment.created', { enrollmentId: enrollment.id, userId, courseId });
    return { id: enrollment.id, status: enrollment.status };
  }

  async listMine(userId: string) {
    const rows = await this.prisma.enrollment.findMany({
      where: { userId },
      orderBy: { enrolledAt: 'desc' },
      include: {
        // course fetched separately to keep the mapper explicit
      },
    });
    const courseIds = rows.map((r) => r.courseId);
    const courses = await this.prisma.course.findMany({
      where: { id: { in: courseIds } },
      select: { id: true, slug: true, title: true, thumbnailUrl: true, lessonCount: true },
    });
    const byId = new Map(courses.map((c) => [c.id, c]));
    return rows.map((e) => ({
      id: e.id,
      status: e.status,
      progressPct: Number(e.progressPct),
      lastLessonId: e.lastLessonId,
      enrolledAt: e.enrolledAt,
      completedAt: e.completedAt,
      course: byId.get(e.courseId) ?? null,
    }));
  }

  /** Curriculum with per-lesson progress + drip lock state. Owner-scoped. */
  async detail(enrollmentId: string, userId: string, roles: string[]) {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { id: enrollmentId },
      include: { progress: true },
    });
    if (!enrollment) throw new NotFoundException('Enrollment not found');
    const privileged = roles.includes('ADMIN') || roles.includes('SUPER_ADMIN');
    if (enrollment.userId !== userId && !privileged) {
      throw new ForbiddenException('Not your enrollment');
    }

    const course = await this.prisma.course.findUniqueOrThrow({
      where: { id: enrollment.courseId },
      include: {
        modules: {
          orderBy: { sortOrder: 'asc' },
          include: {
            lessons: { where: { deletedAt: null }, orderBy: { sortOrder: 'asc' } },
          },
        },
      },
    });

    const progressByLesson = new Map<string, any>(
      enrollment.progress.map((p: any) => [p.lessonId, p]),
    );
    const now = Date.now();
    const enrolledAt = enrollment.enrolledAt.getTime();

    const modules = course.modules.map((m) => {
      const unlocked = this.isModuleUnlocked(m, enrolledAt, now);
      return {
        id: m.id,
        title: m.title,
        sortOrder: m.sortOrder,
        unlocked,
        unlockAfterDays: m.unlockAfterDays,
        unlockAt: m.unlockAt,
        lessons: m.lessons.map((l) => {
          const p = progressByLesson.get(l.id);
          return {
            id: l.id,
            title: l.title,
            type: l.type,
            durationSec: l.durationSec,
            isPreview: l.isPreview,
            locked: !unlocked && !l.isPreview,
            completed: p?.completed ?? false,
            lastPosition: p?.lastPosition ?? 0,
          };
        }),
      };
    });

    return {
      id: enrollment.id,
      status: enrollment.status,
      progressPct: Number(enrollment.progressPct),
      lastLessonId: enrollment.lastLessonId,
      course: { id: course.id, slug: course.slug, title: course.title },
      modules,
    };
  }

  private isModuleUnlocked(m: any, enrolledAt: number, now: number): boolean {
    if (m.unlockAt && new Date(m.unlockAt).getTime() > now) return false;
    if (m.unlockAfterDays != null) {
      const unlockTime = enrolledAt + m.unlockAfterDays * 86400_000;
      if (unlockTime > now) return false;
    }
    return true;
  }

  /** Certificate criteria checklist: progress ≥ min + (exams later). */
  async certificateEligibility(enrollmentId: string, userId: string, roles: string[]) {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { id: enrollmentId },
    });
    if (!enrollment) throw new NotFoundException('Enrollment not found');
    const privileged = roles.includes('ADMIN') || roles.includes('SUPER_ADMIN');
    if (enrollment.userId !== userId && !privileged) {
      throw new ForbiddenException('Not your enrollment');
    }
    const course = await this.prisma.course.findUniqueOrThrow({
      where: { id: enrollment.courseId },
    });
    const minProgress = Number(course.minProgressPct ?? 90);
    const progress = Number(enrollment.progressPct);
    const criteria = [
      {
        key: 'progress',
        label: `Complete at least ${minProgress}% of lessons`,
        met: progress >= minProgress,
        current: `${progress}%`,
      },
      // Exam pass criterion is wired in Phase 9/10.
    ];
    return {
      eligible: criteria.every((c) => c.met) && course.certEnabled === true,
      certEnabled: course.certEnabled,
      criteria,
    };
  }
}
