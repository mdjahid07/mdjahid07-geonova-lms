import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { createHash } from 'crypto';
import { PrismaService } from '../../../database/prisma.service';
import { certificateId } from '@geonova/utils';

interface Actor {
  id: string;
  roles: string[];
}

@Injectable()
export class CertificatesService {
  private readonly logger = new Logger(CertificatesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly events: EventEmitter2,
  ) {}

  private grade(pct: number): string {
    if (pct >= 90) return 'A+';
    if (pct >= 80) return 'A';
    if (pct >= 70) return 'B';
    if (pct >= 60) return 'C';
    return 'P';
  }

  private courseCode(slug: string): string {
    return slug.replace(/[^a-z0-9]/gi, '').slice(0, 8).toUpperCase() || 'GEN';
  }

  /**
   * Completion-criteria engine (spec 2.3). A certificate is never computed
   * inline — it's the result of this state machine reacting to
   * progress.threshold_reached and exam.attempt.graded events. Idempotent.
   */
  async checkAndIssue(userId: string, courseId: string): Promise<void> {
    const enrollment = await this.prisma.enrollment.findFirst({
      where: { userId, courseId },
    });
    if (!enrollment) return;

    const course = await this.prisma.course.findUnique({ where: { id: courseId } });
    if (!course || course.certEnabled === false) return;

    // Already issued?
    const existing = await this.prisma.certificate.findUnique({
      where: { userId_courseId: { userId, courseId } },
    });
    if (existing) return;

    // Criterion 1: progress ≥ course minimum.
    if (Number(enrollment.progressPct) < Number(course.minProgressPct ?? 90)) return;

    // Criterion 2: if the course has a published FINAL_EXAM, require a pass.
    const finalExam = await this.prisma.exam.findFirst({
      where: { courseId, type: 'FINAL_EXAM', status: 'PUBLISHED' },
    });
    let finalScore: number | null = null;
    if (finalExam) {
      const best = await this.prisma.examAttempt.findFirst({
        where: { examId: finalExam.id, userId, status: 'GRADED', isPassed: true },
        orderBy: { percentage: 'desc' },
      });
      if (!best) return; // not passed yet
      finalScore = best.percentage != null ? Number(best.percentage) : null;
    } else {
      finalScore = Number(enrollment.progressPct);
    }

    await this.issue(userId, courseId, enrollment.id, finalScore ?? 0);
  }

  private async issue(
    userId: string,
    courseId: string,
    enrollmentId: string,
    finalScore: number,
  ) {
    const [user, course] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: userId } }),
      this.prisma.course.findUniqueOrThrow({
        where: { id: courseId },
        include: { owner: { select: { fullName: true } } },
      }),
    ]);

    const seqRows = await this.prisma.$queryRaw<{ n: bigint }[]>`SELECT nextval('lms.cert_seq') AS n`;
    const certNo = certificateId(this.courseCode(course.slug), Number(seqRows[0].n));

    // Canonical payload → content hash (blockchain-ready, v2 anchors this).
    const payload = {
      certificateNo: certNo,
      learnerName: user.fullName,
      courseTitle: course.title,
      finalScore,
      grade: this.grade(finalScore),
      issuedAt: new Date().toISOString().slice(0, 10),
    };
    const contentHash = createHash('sha256')
      .update(JSON.stringify(payload))
      .digest('hex');
    const verifyUrl = `${this.config.getOrThrow<string>('APP_URL')}/verify/${certNo}`;

    // Mark the enrollment completed.
    await this.prisma.enrollment.update({
      where: { id: enrollmentId },
      data: { status: 'COMPLETED', completedAt: new Date() },
    });

    const cert = await this.prisma.certificate.upsert({
      where: { userId_courseId: { userId, courseId } },
      create: {
        certificateNo: certNo,
        userId,
        courseId,
        enrollmentId,
        status: 'ISSUED',
        learnerName: user.fullName,
        courseTitle: course.title,
        instructorName: course.owner?.fullName,
        finalScore,
        grade: this.grade(finalScore),
        issuedAt: new Date(),
        qrUrl: verifyUrl,
        contentHash,
      },
      update: {
        status: 'ISSUED',
        finalScore,
        grade: this.grade(finalScore),
        issuedAt: new Date(),
        qrUrl: verifyUrl,
        contentHash,
        revokedAt: null,
        revokeReason: null,
      },
    });

    // PDF render (Puppeteer) is a worker job — enqueued elsewhere; cert is
    // verifiable via the public API immediately.
    this.events.emit('certificate.issued', { certificateId: cert.id, userId, courseId });
    this.logger.log(`Issued certificate ${certNo} to ${user.email}`);
  }

  // ---------- learner ----------
  async listMine(userId: string) {
    const rows = await this.prisma.certificate.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((c) => this.card(c));
  }

  async download(id: string, actor: Actor) {
    const cert = await this.prisma.certificate.findUnique({ where: { id } });
    if (!cert) throw new NotFoundException('Certificate not found');
    if (cert.userId !== actor.id && !actor.roles.includes('ADMIN')) {
      throw new ForbiddenException('Not your certificate');
    }
    if (!cert.pdfS3Key) {
      return { status: 'pending', message: 'PDF is still being generated' };
    }
    // Presigned URL would be minted here (S3Service) once the worker renders it.
    return { status: 'ready', pdfKey: cert.pdfS3Key };
  }

  linkedinUrl(certNo: string, courseTitle: string): string {
    const params = new URLSearchParams({
      startTask: 'CERTIFICATION_NAME',
      name: courseTitle,
      organizationName: 'GeoNova Analytics',
      certId: certNo,
    });
    return `https://www.linkedin.com/profile/add?${params.toString()}`;
  }

  async linkedin(id: string, actor: Actor) {
    const cert = await this.prisma.certificate.findUnique({ where: { id } });
    if (!cert || cert.userId !== actor.id) throw new NotFoundException('Certificate not found');
    return { url: this.linkedinUrl(cert.certificateNo, cert.courseTitle) };
  }

  // ---------- public verify ----------
  async verify(certificateNo: string, ctx: { ip?: string; ua?: string }) {
    const cert = await this.prisma.certificate.findUnique({
      where: { certificateNo },
    });
    // A missing cert IS a 404 (typo/fake); a revoked cert returns 200 REVOKED.
    if (!cert) throw new NotFoundException('Certificate not found');

    await this.prisma.certificateVerification.create({
      data: { certificateId: cert.id, ip: ctx.ip, userAgent: ctx.ua },
    });
    await this.prisma.certificate.update({
      where: { id: cert.id },
      data: { verifyCount: { increment: 1 } },
    });

    return {
      certificateNo: cert.certificateNo,
      status: cert.status,
      learnerName: cert.learnerName,
      courseTitle: cert.courseTitle,
      instructorName: cert.instructorName,
      grade: cert.grade,
      finalScore: cert.finalScore != null ? Number(cert.finalScore) : null,
      issuedAt: cert.issuedAt,
      contentHash: cert.contentHash,
      blockchainTx: cert.blockchainTx,
      verifyUrl: cert.qrUrl,
      ...(cert.status === 'REVOKED'
        ? { revokedAt: cert.revokedAt, revokeReason: cert.revokeReason }
        : {}),
    };
  }

  // ---------- admin revoke ----------
  async revoke(id: string, reason: string) {
    const cert = await this.prisma.certificate.findUnique({ where: { id } });
    if (!cert) throw new NotFoundException('Certificate not found');
    await this.prisma.certificate.update({
      where: { id },
      data: { status: 'REVOKED', revokedAt: new Date(), revokeReason: reason },
    });
    this.events.emit('certificate.revoked', { certificateId: id });
    return { id, status: 'REVOKED' };
  }

  /** Revokes any certificate tied to a refunded order's course. */
  async revokeForEnrollmentCourse(userId: string, courseId: string) {
    const cert = await this.prisma.certificate.findFirst({
      where: { userId, courseId, status: 'ISSUED' },
    });
    if (cert) await this.revoke(cert.id, 'Enrollment refunded');
  }

  private card(c: any) {
    return {
      id: c.id,
      certificateNo: c.certificateNo,
      courseTitle: c.courseTitle,
      grade: c.grade,
      finalScore: c.finalScore != null ? Number(c.finalScore) : null,
      status: c.status,
      issuedAt: c.issuedAt,
      verifyUrl: c.qrUrl,
    };
  }
}
