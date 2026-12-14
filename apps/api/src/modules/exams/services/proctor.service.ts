import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service';

interface Actor {
  id: string;
  roles: string[];
}

const SEVERITY_PENALTY: Record<string, number> = { LOW: 2, MEDIUM: 5, HIGH: 15 };

@Injectable()
export class ProctorService {
  constructor(private readonly prisma: PrismaService) {}

  /** Batched proctor event beacon. Each event lowers the attempt integrity score. */
  async ingest(
    attemptId: string,
    events: { eventType: string; severity?: string; snapshotS3Key?: string; payload?: any }[],
    actor: Actor,
  ) {
    const attempt = await this.prisma.examAttempt.findUnique({ where: { id: attemptId } });
    if (!attempt) throw new NotFoundException('Attempt not found');
    if (attempt.userId !== actor.id) throw new ForbiddenException('Not your attempt');

    let penalty = 0;
    for (const e of events) {
      const severity = (e.severity ?? 'LOW').toUpperCase();
      penalty += SEVERITY_PENALTY[severity] ?? 2;
      await this.prisma.proctorEvent.create({
        data: {
          attemptId,
          eventType: e.eventType,
          severity,
          snapshotS3Key: e.snapshotS3Key,
          payload: e.payload ?? undefined,
        },
      });
    }
    const current = Number(attempt.integrityScore ?? 100);
    const next = Math.max(0, current - penalty);
    await this.prisma.examAttempt.update({
      where: { id: attemptId },
      data: { integrityScore: next },
    });
    return { attemptId, integrityScore: next, recorded: events.length };
  }

  /** ADMIN voids an attempt (confirmed cheating). */
  async void(attemptId: string) {
    const attempt = await this.prisma.examAttempt.findUnique({ where: { id: attemptId } });
    if (!attempt) throw new NotFoundException('Attempt not found');
    await this.prisma.examAttempt.update({
      where: { id: attemptId },
      data: { status: 'VOIDED', isPassed: false },
    });
    return { attemptId, status: 'VOIDED' };
  }

  /** Instructor view: attempts for an exam, riskiest (lowest integrity) first. */
  async attemptsForExam(examId: string, actor: Actor) {
    const exam = await this.prisma.exam.findUnique({ where: { id: examId } });
    if (!exam) throw new NotFoundException('Exam not found');
    if (!(await this.isInstructor(exam.courseId, actor))) {
      throw new ForbiddenException('Not an instructor of this course');
    }
    const attempts = await this.prisma.examAttempt.findMany({
      where: { examId },
      orderBy: [{ integrityScore: 'asc' }, { submittedAt: 'desc' }],
      take: 500,
    });
    const withEvents = await Promise.all(
      attempts.map(async (a) => {
        const events = await this.prisma.proctorEvent.groupBy({
          by: ['eventType', 'severity'],
          where: { attemptId: a.id },
          _count: { _all: true },
        });
        return {
          attemptId: a.id,
          userId: a.userId,
          status: a.status,
          integrityScore: Number(a.integrityScore ?? 100),
          totalScore: a.totalScore != null ? Number(a.totalScore) : null,
          isPassed: a.isPassed,
          events: events.map((e) => ({
            type: e.eventType,
            severity: e.severity,
            count: e._count._all,
          })),
        };
      }),
    );
    return { items: withEvents };
  }

  private async isInstructor(courseId: string, actor: Actor): Promise<boolean> {
    if (actor.roles.includes('ADMIN') || actor.roles.includes('SUPER_ADMIN')) return true;
    const c = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { ownerId: true, instructors: { select: { userId: true } } },
    });
    return c?.ownerId === actor.id || !!c?.instructors.some((i) => i.userId === actor.id);
  }
}
