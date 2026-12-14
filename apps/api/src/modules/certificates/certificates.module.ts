import { Module } from '@nestjs/common';
import { CertificatesController } from './certificates.controller';
import { CertificatesService } from './services/certificates.service';
import { CertificateListeners } from './certificates.listeners';

@Module({
  controllers: [CertificatesController],
  providers: [CertificatesService, CertificateListeners],
  exports: [CertificatesService],
})
export class CertificatesModule {}
