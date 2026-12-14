import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { PrismaService } from '../../database/prisma.service';
import { CertificatesService } from './services/certificates.service';

/**
 * The certificate state machine's ears. Completion is never computed inline;
 * these listeners react to domain events (spec 2.3) and let the criteria engine
 * decide whether to issue.
 */
@Injectable()
export class CertificateListeners {
  private readonly logger = new Logger(CertificateListeners.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly certificates: CertificatesService,
  ) {}

  @OnEvent('progress.threshold_reached')
  async onProgress(p: { userId: string; courseId: string }) {
    await this.safe(() => this.certificates.checkAndIssue(p.userId, p.courseId));
  }

  @OnEvent('exam.attempt.graded')
  async onExamGraded(p: { userId: string; courseId: string; isPassed?: boolean }) {
    if (p.isPassed === false) return;
    await this.safe(() => this.certificates.checkAndIssue(p.userId, p.courseId));
  }

  @OnEvent('payment.refunded')
  async onRefund(p: { orderId: string; full?: boolean }) {
    if (!p.full) return;
    const order = await this.prisma.order.findUnique({
      where: { id: p.orderId },
      include: { items: true },
    });
    if (!order) return;
    for (const item of order.items) {
      if (item.courseId) {
        await this.safe(() =>
          this.certificates.revokeForEnrollmentCourse(order.userId, item.courseId!),
        );
      }
    }
  }

  private async safe(fn: () => Promise<void>) {
    try {
      await fn();
    } catch (e) {
      this.logger.error(`certificate listener error: ${(e as Error).message}`);
    }
  }
}
