import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrismaService } from '../../../database/prisma.service';

interface HeartbeatInput {
  positionSec: number;
  watchedDeltaSec: number;
}

@Injectable()
export class ProgressService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly events: EventEmitter2,
  ) {}

  /**
   * Progress heartbeat (every ~15 s from the player). Accumulates watched time
   * and last position; auto-completes at the configured watched threshold.
   * `enrollment` may be null when a privileged previewer hits the route — then
   * we just no-op (nothing to track).
   */
  async heartbeat(
    enrollment: { id: string } | null,
    lesson: { id: string; durationSec: number | null },
    input: HeartbeatInput,
  ) {
    if (!enrollment) return { tracked: false };

    const threshold = this.config.getOrThrow<number>('LESSON_COMPLETE_THRESHOLD');
    const existing = await this.prisma.lessonProgress.findUnique({
      where: { enrollmentId_lessonId: { enrollmentId: enrollment.id, lessonId: lesson.id } },
    });
    const watched = (existing?.watchedSeconds ?? 0) + Math.max(0, input.watchedDeltaSec);

    const duration = lesson.durationSec ?? 0;
    const autoComplete =
      !existing?.completed &&
      duration > 0 &&
      watched >= duration * threshold;

    const row = await this.prisma.lessonProgress.upsert({
      where: { enrollmentId_lessonId: { enrollmentId: enrollment.id, lessonId: lesson.id } },
      create: {
        enrollmentId: enrollment.id,
        lessonId: lesson.id,
        watchedSeconds: watched,
        lastPosition: input.positionSec,
        completed: autoComplete,
        completedAt: autoComplete ? new Date() : null,
      },
      update: {
        watchedSeconds: watched,
        lastPosition: input.positionSec,
        ...(autoComplete ? { completed: true, completedAt: new Date() } : {}),
      },
    });

    await this.prisma.enrollment.update({
      where: { id: enrollment.id },
      data: { lastLessonId: lesson.id },
    });

    if (autoComplete) await this.onLessonCompleted(enrollment.id, lesson.id);
    return {
      tracked: true,
      watchedSeconds: row.watchedSeconds,
      lastPosition: row.lastPosition,
      completed: row.completed,
    };
  }

  /** Last saved playback position for resume-where-left. */
  async getResumePosition(
    enrollment: { id: string } | null,
    lessonId: string,
  ): Promise<number> {
    if (!enrollment) return 0;
    const p = await this.prisma.lessonProgress.findUnique({
      where: { enrollmentId_lessonId: { enrollmentId: enrollment.id, lessonId } },
      select: { lastPosition: true },
    });
    return p?.lastPosition ?? 0;
  }

  /** Explicit completion. */
  async complete(
    enrollment: { id: string } | null,
    lesson: { id: string },
  ) {
    if (!enrollment) return { tracked: false };
    await this.prisma.lessonProgress.upsert({
      where: { enrollmentId_lessonId: { enrollmentId: enrollment.id, lessonId: lesson.id } },
      create: {
        enrollmentId: enrollment.id,
        lessonId: lesson.id,
        completed: true,
        completedAt: new Date(),
      },
      update: { completed: true, completedAt: new Date() },
    });
    await this.onLessonCompleted(enrollment.id, lesson.id);
    return { tracked: true, completed: true };
  }

  /** Recomputes enrollment progress_pct and fires domain events. */
  private async onLessonCompleted(enrollmentId: string, lessonId: string) {
    const enrollment = await this.prisma.enrollment.findUniqueOrThrow({
      where: { id: enrollmentId },
    });
    const [total, done] = await Promise.all([
      this.prisma.lesson.count({
        where: { courseId: enrollment.courseId, deletedAt: null },
      }),
      this.prisma.lessonProgress.count({
        where: { enrollmentId, completed: true },
      }),
    ]);
    const pct = total > 0 ? Math.round((done / total) * 10000) / 100 : 0;

    const course = await this.prisma.course.findUniqueOrThrow({
      where: { id: enrollment.courseId },
      select: { minProgressPct: true },
    });
    const reachedThreshold =
      pct >= Number(course.minProgressPct ?? 90) && enrollment.status === 'ACTIVE';

    await this.prisma.enrollment.update({
      where: { id: enrollmentId },
      data: { progressPct: pct },
    });

    this.events.emit('lesson.completed', { enrollmentId, lessonId, progressPct: pct });
    if (reachedThreshold) {
      // Certificate criteria engine (Phase 10) listens here.
      this.events.emit('progress.threshold_reached', {
        enrollmentId,
        courseId: enrollment.courseId,
        userId: enrollment.userId,
        progressPct: pct,
      });
    }
  }
}
