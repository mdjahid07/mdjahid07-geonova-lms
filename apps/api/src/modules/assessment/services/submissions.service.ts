import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Queue } from 'bullmq';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../../database/prisma.service';
import { S3Service } from '../../../integrations/s3/s3.service';
import { GIS_GRADE_QUEUE } from '../../../queues/queues.module';
import {
  CreateSubmissionDto,
  GradeSubmissionDto,
  AutoGradedDto,
} from '../dto/assessment.dto';

interface Actor {
  id: string;
  roles: string[];
}

@Injectable()
export class SubmissionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly s3: S3Service,
    private readonly events: EventEmitter2,
    @Inject(GIS_GRADE_QUEUE) private readonly gradeQueue: Queue,
  ) {}

  private bucket() {
    return this.config.getOrThrow<string>('S3_BUCKET_SUBMISSIONS');
  }

  /**
   * Creates a DRAFT submission + presigned upload URLs. Files upload directly to
   * S3 (never through the API). Enforces attempt limits and active enrollment.
   */
  async create(assignmentId: string, dto: CreateSubmissionDto, actor: Actor) {
    const assignment = await this.prisma.assignment.findUnique({
      where: { id: assignmentId },
    });
    if (!assignment) throw new NotFoundException('Assignment not found');

    const enrollment = await this.prisma.enrollment.findFirst({
      where: {
        userId: actor.id,
        courseId: assignment.courseId,
        status: { in: ['ACTIVE', 'COMPLETED'] },
      },
    });
    if (!enrollment) throw new ForbiddenException('Not enrolled in this course');

    const roles=new Set(dto.files.map(f=>f.role));
    if(roles.size!==dto.files.length || dto.files.some(f=>!(/^[A-Z][A-Z0-9_]{0,63}$/.test(f.role))||f.sizeBytes>this.config.getOrThrow<number>('DATASET_MAX_FILE_BYTES')))throw new BadRequestException('Invalid role, duplicate role or oversized attachment');
    for(const f of (assignment.requiredFiles??[]) as any[])if(f.required&&!roles.has(f.role))throw new BadRequestException('Missing file: '+f.role);
    if(!dto.files.length&&!dto.notesMd?.trim())throw new BadRequestException('Attach a file or provide notes');
    const priorAttempts = await this.prisma.submission.count({
      where: { assignmentId, userId: actor.id },
    });
    if (priorAttempts >= (assignment.maxAttempts ?? 3)) {
      throw new BadRequestException('Maximum attempts reached');
    }

    const submission = await this.prisma.submission.create({
      data: {
        assignmentId,
        userId: actor.id,
        enrollmentId: enrollment.id,
        attemptNo: priorAttempts + 1,
        status: 'DRAFT',
        notesMd: dto.notesMd,
      },
    });

    const bucket = this.bucket();
    const uploads = [];
    for (const f of dto.files) {
      const safe = f.filename.replace(/[^\w.\-]/g, '_');
      const key = `submissions/${submission.id}/${f.role}/${safe}`;
      await this.prisma.submissionFile.create({
        data: {
          submissionId: submission.id,
          role: f.role,
          filename: f.filename,
          s3Key: key,
          mimeType: f.contentType,
          sizeBytes: BigInt(f.sizeBytes),
        },
      });
      const presigned = await this.s3.presignUpload(
        bucket,
        key,
        f.contentType ?? 'application/octet-stream',
      );
      uploads.push({ role: f.role, filename: f.filename, url: presigned.url });
    }

    return { submissionId: submission.id, status: 'DRAFT', uploadUrls: uploads };
  }

  /**
   * Finalizes a submission: verifies uploads exist, marks SUBMITTED, and either
   * enqueues GIS auto-grading (if the assignment has an autograde_config) or
   * routes straight to the manual review queue.
   */
  async submit(submissionId: string, actor: Actor) {
    const submission = await this.prisma.submission.findUnique({
      where: { id: submissionId },
      include: { files: true, assignment: true },
    });
    if (!submission) throw new NotFoundException('Submission not found');
    if (submission.userId !== actor.id) throw new ForbiddenException('Not your submission');
    if (submission.status !== 'DRAFT' && submission.status !== 'RESUBMIT') {
      throw new BadRequestException(`Cannot submit from status ${submission.status}`);
    }

    // Confirm each declared file actually landed in storage.
    const bucket = this.bucket();
    for (const f of submission.files) {
      const head = await this.s3.head(bucket, f.s3Key);
      if (!head) {
        throw new BadRequestException(`File not uploaded: ${f.filename}`);
      }
      await this.prisma.submissionFile.update({
        where: { id: f.id },
        data: { sizeBytes: BigInt(head.size) },
      });
    }

    const late = submission.assignment.dueAt
      ? new Date() > submission.assignment.dueAt
      : false;
    const hasAutograde = !!submission.assignment.autogradeConfig;

    await this.prisma.submission.update({
      where: { id: submissionId },
      data: {
        status: late ? 'LATE' : hasAutograde ? 'SUBMITTED' : 'UNDER_REVIEW',
        submittedAt: new Date(),
      },
    });

    this.events.emit('submission.submitted', { submissionId, hasAutograde });

    if (hasAutograde) {
      // The Python geo-worker (Phase 8) consumes this and calls back /auto-graded.
      await this.gradeQueue.add(
        'grade',
        {
          submissionId,
          assignmentId: submission.assignmentId,
          autogradeConfig: submission.assignment.autogradeConfig,
          answerKeyDatasetId: submission.assignment.answerKeyDatasetId,
          bucket,
          files: submission.files.map((f) => ({ role: f.role, key: f.s3Key })),
        },
        { attempts: 3, backoff: { type: 'exponential', delay: 5000 }, removeOnComplete: true },
      );
    }
    return { submissionId, status: late ? 'LATE' : hasAutograde ? 'SUBMITTED' : 'UNDER_REVIEW' };
  }

  async get(submissionId: string, actor: Actor) {
    const s = await this.prisma.submission.findUnique({
      where: { id: submissionId },
      include: { files: true, assignment: true },
    });
    if (!s) throw new NotFoundException('Submission not found');
    const isOwner = s.userId === actor.id;
    const isInstructor = await this.isCourseInstructor(s.assignment.courseId, actor);
    if (!isOwner && !isInstructor) throw new ForbiddenException('Not permitted');

    return {
      id: s.id,
      status: s.status,
      attemptNo: s.attemptNo,
      submittedAt: s.submittedAt,
      autoScore: s.autoScore != null ? Number(s.autoScore) : null,
      autoReport: s.autoReport,
      manualScore: s.manualScore != null ? Number(s.manualScore) : null,
      rubricScores: s.rubricScores,
      finalScore: s.finalScore != null ? Number(s.finalScore) : null,
      feedbackMd: s.feedbackMd,
      files: s.files.map((f) => ({
        role: f.role,
        filename: f.filename,
        epsg: f.epsg,
        geomType: f.geomType,
        featureCount: f.featureCount != null ? Number(f.featureCount) : null,
        isGeomValid: f.isGeomValid,
      })),
    };
  }

  /** Instructor grading queue: flagged/low-confidence first, then oldest. */
  async gradingQueue(actor: Actor) {
    const courseIds = await this.instructorCourseIds(actor);
    if (courseIds.length === 0) return { items: [] };
    const rows = await this.prisma.submission.findMany({
      where: {
        status: { in: ['SUBMITTED', 'AUTO_GRADED', 'UNDER_REVIEW', 'LATE'] },
        assignment: { courseId: { in: courseIds } },
      },
      orderBy: [{ status: 'asc' }, { submittedAt: 'asc' }],
      include: { assignment: { select: { title: true, courseId: true, maxScore: true } } },
      take: 100,
    });
    return {
      items: rows.map((s) => ({
        submissionId: s.id,
        assignment: s.assignment.title,notesMd:s.notesMd,maxScore:Number(s.assignment.maxScore),
        status: s.status,
        autoScore: s.autoScore != null ? Number(s.autoScore) : null,
        submittedAt: s.submittedAt,
      })),
    };
  }

  async grade(submissionId: string, dto: GradeSubmissionDto, actor: Actor) {
    const s = await this.prisma.submission.findUnique({
      where: { id: submissionId },
      include: { assignment: true },
    });
    if (!s) throw new NotFoundException('Submission not found');
    if (!(await this.isCourseInstructor(s.assignment.courseId, actor))) {
      throw new ForbiddenException('Not an instructor of this course');
    }
    const auto = s.autoScore != null ? Number(s.autoScore) : 0;
    const manual = dto.manualScore ?? 0;
    const finalScore = dto.finalScore ?? auto + manual;
    if (!['UNDER_REVIEW','SUBMITTED','LATE','AUTO_GRADED'].includes(s.status)||finalScore<0||finalScore>Number(s.assignment.maxScore)) throw new BadRequestException('Check the submission status and score range');

    const updated = await this.prisma.submission.update({
      where: { id: submissionId },
      data: {
        rubricScores: dto.rubricScores,
        feedbackMd: dto.feedbackMd,
        manualScore: dto.manualScore,
        finalScore,
        status: 'GRADED',
        gradedBy: actor.id,
        gradedAt: new Date(),
      },
    });
    this.events.emit('submission.graded', {
      submissionId,
      userId: s.userId,
      finalScore,
    });
    return { submissionId, status: updated.status, finalScore };
  }

  /** Internal: geo-worker writes the auto-grade result (Phase 8 callback). */
  async markAutoGraded(submissionId: string, dto: AutoGradedDto) {
    const s = await this.prisma.submission.findUnique({ where: { id: submissionId } });
    if (!s) throw new NotFoundException('Submission not found');
    if(s.status==='GRADED')return {submissionId,status:s.status};
    await this.prisma.submission.update({
      where: { id: submissionId, status:{not:'GRADED'} },
      data: {
        autoScore: dto.autoScore,
        autoReport: dto.autoReport ?? undefined,
        status: 'AUTO_GRADED',
      },
    });
    this.events.emit('submission.auto_graded', { submissionId, userId: s.userId });
    return { submissionId, status: 'AUTO_GRADED' };
  }

  // ---- helpers ----
  private async instructorCourseIds(actor: Actor): Promise<string[]> {
    const owned = await this.prisma.course.findMany({
      where: {
        ...(actor.roles.some(r=>['ADMIN','SUPER_ADMIN'].includes(r))?{}:{OR: [{ ownerId: actor.id }, { instructors: { some: { userId: actor.id } } }]}),
      },
      select: { id: true },
    });
    return owned.map((c) => c.id);
  }

  private async isCourseInstructor(courseId: string, actor: Actor): Promise<boolean> {
    if (actor.roles.includes('ADMIN') || actor.roles.includes('SUPER_ADMIN')) return true;
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { ownerId: true, instructors: { select: { userId: true } } },
    });
    return (
      course?.ownerId === actor.id ||
      !!course?.instructors.some((i) => i.userId === actor.id)
    );
  }
}
