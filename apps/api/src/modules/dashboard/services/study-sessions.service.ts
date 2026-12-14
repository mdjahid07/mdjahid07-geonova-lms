import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service';

/**
 * Study-session tracking → study-hours analytics. The player opens a session on
 * entering the learning surface and closes it on unload (sendBeacon); a max cap
 * guards against sessions left open by a crashed tab.
 */
@Injectable()
export class StudySessionsService {
  private readonly MAX_SESSION_SEC = 4 * 3600; // clamp abandoned sessions to 4h

  constructor(private readonly prisma: PrismaService) {}

  async start(userId: string, courseId?: string) {
    const s = await this.prisma.studySession.create({
      data: { userId, courseId, startedAt: new Date() },
    });
    return { sessionId: s.id, startedAt: s.startedAt };
  }

  async end(sessionId: string, userId: string) {
    const s = await this.prisma.studySession.findUnique({ where: { id: sessionId } });
    if (!s) throw new NotFoundException('Study session not found');
    if (s.userId !== userId) throw new ForbiddenException('Not your session');
    if (s.endedAt) return { sessionId, durationSec: s.durationSec ?? 0 };

    const now = new Date();
    const raw = Math.floor((now.getTime() - s.startedAt.getTime()) / 1000);
    const duration = Math.min(Math.max(raw, 0), this.MAX_SESSION_SEC);
    await this.prisma.studySession.update({
      where: { id: sessionId },
      data: { endedAt: now, durationSec: duration },
    });
    return { sessionId, durationSec: duration };
  }

  /** Total study seconds for a user, optionally within the last N days. */
  async totalSeconds(userId: string, sinceDays?: number): Promise<number> {
    const where: any = { userId, durationSec: { not: null } };
    if (sinceDays) {
      where.startedAt = { gte: new Date(Date.now() - sinceDays * 86400_000) };
    }
    const agg = await this.prisma.studySession.aggregate({
      where,
      _sum: { durationSec: true },
    });
    return agg._sum.durationSec ?? 0;
  }

  /** Current consecutive-day study streak (in the user's local calendar, UTC-approx). */
  async currentStreak(userId: string): Promise<number> {
    const rows = await this.prisma.$queryRaw<{ d: Date }[]>`
      SELECT DISTINCT date_trunc('day', started_at) AS d
      FROM lms.study_sessions
      WHERE user_id = ${userId}::uuid
      ORDER BY d DESC
      LIMIT 400`;
    if (rows.length === 0) return 0;

    const days = rows.map((r) => new Date(r.d).setHours(0, 0, 0, 0));
    const oneDay = 86400_000;
    const today = new Date().setHours(0, 0, 0, 0);
    // Streak counts only if the latest study day is today or yesterday.
    if (days[0] !== today && days[0] !== today - oneDay) return 0;

    let streak = 1;
    for (let i = 1; i < days.length; i++) {
      if (days[i - 1] - days[i] === oneDay) streak++;
      else break;
    }
    return streak;
  }
}
