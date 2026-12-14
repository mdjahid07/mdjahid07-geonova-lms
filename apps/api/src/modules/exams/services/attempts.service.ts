import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { createHash } from 'crypto';
import { PrismaService } from '../../../database/prisma.service';
import { gradeQuestion } from './grader';
import { SaveAnswersDto, GradeAttemptDto } from '../dto/exams.dto';

interface Actor {
  id: string;
  roles: string[];
}
type PaperEntry = { questionId: string; marks: number };

@Injectable()
export class AttemptsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventEmitter2,
  ) {}

  // ---------- start ----------
  async start(examId: string, actor: Actor) {
    const exam = await this.prisma.exam.findUnique({ where: { id: examId } });
    if (!exam) throw new NotFoundException('Exam not found');
    if (exam.status !== 'PUBLISHED') throw new BadRequestException('Exam not published');
    const now = new Date();
    if (exam.availableFrom && now < exam.availableFrom)
      throw new BadRequestException('Exam not yet open');
    if (exam.availableTo && now > exam.availableTo)
      throw new BadRequestException('Exam window closed');

    const enrollment = await this.prisma.enrollment.findFirst({
      where: { userId: actor.id, courseId: exam.courseId, status: { in: ['ACTIVE', 'COMPLETED'] } },
    });
    if (!enrollment) throw new ForbiddenException('Enroll in this course to take the exam');

    // Resume an open attempt if one exists (single-active rule).
    const open = await this.prisma.examAttempt.findFirst({
      where: { examId, userId: actor.id, status: 'IN_PROGRESS' },
    });
    if (open) {
      if (open.expiresAt < now) return this.finalize(open.id);
      return this.paperView(open.id);
    }

    const priorCount = await this.prisma.examAttempt.count({
      where: { examId, userId: actor.id },
    });
    if (priorCount >= exam.maxAttempts) throw new BadRequestException('No attempts remaining');

    const paper = await this.buildPaper(exam);
    if (paper.length === 0) throw new BadRequestException('Exam has no questions');
    if (exam.shuffleQuestions) this.shuffleInPlace(paper);

    const expiresAt = new Date(now.getTime() + exam.durationMinutes * 60_000);
    const attempt = await this.prisma.examAttempt.create({
      data: {
        examId,
        userId: actor.id,
        enrollmentId: enrollment.id,
        attemptNo: priorCount + 1,
        status: 'IN_PROGRESS',
        questionOrder: paper.map((p) => p.questionId),
        paper: paper as any,
        expiresAt,
      },
    });
    return this.paperView(attempt.id);
  }

  private async buildPaper(exam: any): Promise<PaperEntry[]> {
    if (exam.blueprint && Array.isArray(exam.blueprint) && exam.blueprint.length) {
      const entries: PaperEntry[] = [];
      for (const b of exam.blueprint) {
        const pool = await this.prisma.question.findMany({
          where: {
            bankId: b.bankId,
            isActive: true,
            ...(b.type ? { type: b.type } : {}),
            ...(b.difficulty ? { difficulty: b.difficulty } : {}),
            ...(b.tags?.length ? { tags: { hasSome: b.tags } } : {}),
          },
          select: { id: true },
        });
        this.shuffleInPlace(pool);
        for (const q of pool.slice(0, b.count)) {
          entries.push({ questionId: q.id, marks: b.marks });
        }
      }
      return entries;
    }
    const fixed = await this.prisma.examQuestion.findMany({
      where: { examId: exam.id },
      orderBy: { sortOrder: 'asc' },
    });
    return fixed.map((f) => ({ questionId: f.questionId, marks: Number(f.marks) }));
  }

  // ---------- serve paper (sanitized) ----------
  async getPaper(attemptId: string, actor: Actor) {
    const attempt = await this.assertOwner(attemptId, actor);
    if (attempt.status !== 'IN_PROGRESS') {
      return { attemptId, status: attempt.status, expired: true };
    }
    if (attempt.expiresAt < new Date()) return this.finalize(attemptId);
    return this.paperView(attemptId);
  }

  private async paperView(attemptId: string) {
    const attempt = await this.prisma.examAttempt.findUniqueOrThrow({
      where: { id: attemptId },
      include: { answers: true },
    });
    const paper = (attempt.paper as unknown as PaperEntry[]) ?? [];
    const questions = await this.prisma.question.findMany({
      where: { id: { in: paper.map((p) => p.questionId) } },
    });
    const qById = new Map<string, any>(questions.map((q: any) => [q.id, q]));
    const savedBy = new Map<string, any>(attempt.answers.map((a: any) => [a.questionId, a]));

    const items = paper.map((p) => {
      const q = qById.get(p.questionId)!;
      // Strip is_correct — correct answers never leave the DB during an attempt.
      let options = (q.options as any[] | null)?.map((o) => ({
        id: String(o.id),
        text: o.text,
      }));
      if (options && q.type !== 'FILL_BLANK') {
        options = this.seededShuffle(options, `${attemptId}:${q.id}`);
      }
      const saved = savedBy.get(q.id);
      return {
        questionId: q.id,
        type: q.type,
        stemMd: q.stemMd,
        imageUrl: q.imageUrl,
        marks: p.marks,
        options,
        saved: saved
          ? { selectedOptions: saved.selectedOptions, textAnswer: saved.textAnswer }
          : null,
      };
    });

    return {
      attemptId,
      status: attempt.status,
      // The server clock is authoritative; client timer is cosmetic.
      expiresAt: attempt.expiresAt,
      serverNow: new Date().toISOString(),
      questions: items,
    };
  }

  // ---------- autosave ----------
  async saveAnswers(attemptId: string, dto: SaveAnswersDto, actor: Actor) {
    const attempt = await this.assertOwner(attemptId, actor);
    if (attempt.status !== 'IN_PROGRESS')
      throw new BadRequestException('Attempt is not in progress');
    if (attempt.expiresAt < new Date()) return this.finalize(attemptId);

    const paperIds = new Set(
      ((attempt.paper as unknown as PaperEntry[]) ?? []).map((p) => p.questionId),
    );
    for (const a of dto.answers) {
      if (!paperIds.has(a.questionId)) continue; // ignore questions not on this paper
      await this.prisma.examAttemptAnswer.upsert({
        where: { attemptId_questionId: { attemptId, questionId: a.questionId } },
        create: {
          attemptId,
          questionId: a.questionId,
          selectedOptions: a.selectedOptions ?? [],
          textAnswer: a.textAnswer,
          fileS3Keys: a.fileS3Keys ?? [],
          timeSpentSec: a.timeSpentSec,
        },
        update: {
          selectedOptions: a.selectedOptions ?? [],
          textAnswer: a.textAnswer,
          fileS3Keys: a.fileS3Keys ?? [],
          timeSpentSec: a.timeSpentSec,
        },
      });
    }
    return { attemptId, saved: dto.answers.length };
  }

  // ---------- submit ----------
  async submit(attemptId: string, actor: Actor) {
    const attempt = await this.assertOwner(attemptId, actor);
    if (attempt.status !== 'IN_PROGRESS')
      throw new BadRequestException('Attempt already submitted');
    return this.finalize(attemptId);
  }

  /** Grades the objective questions and sets the attempt result. */
  private async finalize(attemptId: string) {
    const attempt = await this.prisma.examAttempt.findUniqueOrThrow({
      where: { id: attemptId },
      include: { answers: true, exam: true },
    });
    if (attempt.status !== 'IN_PROGRESS') {
      return this.result(attemptId);
    }
    const paper = (attempt.paper as unknown as PaperEntry[]) ?? [];
    const questions = await this.prisma.question.findMany({
      where: { id: { in: paper.map((p) => p.questionId) } },
    });
    const qById = new Map<string, any>(questions.map((q: any) => [q.id, q]));
    const answerBy = new Map<string, any>(attempt.answers.map((a: any) => [a.questionId, a]));

    let autoScore = 0;
    let hasManual = false;

    for (const p of paper) {
      const q = qById.get(p.questionId);
      if (!q) continue;
      const answer = answerBy.get(p.questionId);
      const res = gradeQuestion(
        {
          type: q.type,
          options: q.options,
          correctText: q.correctText,
          negativeMarks: Number(q.negativeMarks),
        },
        p.marks,
        answer ? { selectedOptions: answer.selectedOptions, textAnswer: answer.textAnswer ?? undefined } : undefined,
        attempt.exam.negativeMarking === true,
      );
      if (!res.autoGradable) {
        hasManual = true;
        continue;
      }
      autoScore += res.awarded;
      if (answer) {
        await this.prisma.examAttemptAnswer.update({
          where: { id: answer.id },
          data: { marksAwarded: res.awarded, isCorrect: res.isCorrect },
        });
      }
    }
    autoScore = Math.max(0, Math.round(autoScore * 100) / 100);

    const status = hasManual ? 'UNDER_REVIEW' : 'GRADED';
    const total = hasManual ? null : autoScore;
    const percentage = total != null ? (total / Number(attempt.exam.totalMarks)) * 100 : null;
    const isPassed = percentage != null ? percentage >= Number(attempt.exam.passPercentage) : null;

    await this.prisma.examAttempt.update({
      where: { id: attemptId },
      data: {
        status: status as any,
        submittedAt: new Date(),
        autoScore,
        totalScore: total,
        percentage: percentage != null ? Math.round(percentage * 100) / 100 : null,
        isPassed,
        gradedAt: hasManual ? null : new Date(),
      },
    });

    this.events.emit('exam.attempt.submitted', { attemptId, userId: attempt.userId });
    if (!hasManual) {
      this.events.emit('exam.attempt.graded', {
        attemptId,
        userId: attempt.userId,
        courseId: attempt.exam.courseId,
        isPassed,
      });
    }
    return this.result(attemptId);
  }

  // ---------- result ----------
  async result(attemptId: string, actor?: Actor) {
    const attempt = await this.prisma.examAttempt.findUnique({
      where: { id: attemptId },
      include: { exam: true },
    });
    if (!attempt) throw new NotFoundException('Attempt not found');
    if (actor) await this.assertOwner(attemptId, actor);
    return {
      attemptId,
      status: attempt.status,
      autoScore: attempt.autoScore != null ? Number(attempt.autoScore) : null,
      totalScore: attempt.totalScore != null ? Number(attempt.totalScore) : null,
      percentage: attempt.percentage != null ? Number(attempt.percentage) : null,
      isPassed: attempt.isPassed,
      totalMarks: Number(attempt.exam.totalMarks),
      showCorrectAnswers: attempt.exam.showCorrectAnswers,
    };
  }

  // ---------- instructor manual grade (descriptive/practical) ----------
  async gradeManual(attemptId: string, dto: GradeAttemptDto, actor: Actor) {
    const attempt = await this.prisma.examAttempt.findUnique({
      where: { id: attemptId },
      include: { exam: true },
    });
    if (!attempt) throw new NotFoundException('Attempt not found');
    if (!(await this.isInstructor(attempt.exam.courseId, actor)))
      throw new ForbiddenException('Not an instructor of this course');

    let manualScore = 0;
    for (const m of dto.manual) {
      manualScore += m.marks;
      await this.prisma.examAttemptAnswer.updateMany({
        where: { attemptId, questionId: m.questionId },
        data: { marksAwarded: m.marks, graderFeedback: m.feedback },
      });
    }
    const total = Number(attempt.autoScore ?? 0) + manualScore;
    const percentage = (total / Number(attempt.exam.totalMarks)) * 100;
    const isPassed = percentage >= Number(attempt.exam.passPercentage);

    await this.prisma.examAttempt.update({
      where: { id: attemptId },
      data: {
        manualScore,
        totalScore: total,
        percentage: Math.round(percentage * 100) / 100,
        isPassed,
        status: 'GRADED',
        gradedBy: actor.id,
        gradedAt: new Date(),
      },
    });
    this.events.emit('exam.attempt.graded', {
      attemptId,
      userId: attempt.userId,
      courseId: attempt.exam.courseId,
      isPassed,
    });
    return { attemptId, totalScore: total, isPassed };
  }

  // ---------- helpers ----------
  private async assertOwner(attemptId: string, actor: Actor) {
    const attempt = await this.prisma.examAttempt.findUnique({ where: { id: attemptId } });
    if (!attempt) throw new NotFoundException('Attempt not found');
    if (attempt.userId !== actor.id && !actor.roles.includes('ADMIN') && !actor.roles.includes('SUPER_ADMIN')) {
      throw new ForbiddenException('Not your attempt');
    }
    return attempt;
  }

  private async isInstructor(courseId: string, actor: Actor): Promise<boolean> {
    if (actor.roles.includes('ADMIN') || actor.roles.includes('SUPER_ADMIN')) return true;
    const c = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { ownerId: true, instructors: { select: { userId: true } } },
    });
    return c?.ownerId === actor.id || !!c?.instructors.some((i) => i.userId === actor.id);
  }

  private shuffleInPlace<T>(arr: T[]): void {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
  }

  /** Deterministic per-(attempt,question) option order so refetch is stable. */
  private seededShuffle<T>(arr: T[], seed: string): T[] {
    return arr
      .map((v, i) => ({
        v,
        k: createHash('md5').update(`${seed}:${i}`).digest('hex'),
      }))
      .sort((a, b) => a.k.localeCompare(b.k))
      .map((x) => x.v);
  }
}
