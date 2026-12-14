import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Request } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RequirePermission } from '../../common/decorators/permissions.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import {
  AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { CertificatesService } from './services/certificates.service';

@ApiTags('certificates')
@Controller('v1')
export class CertificatesController {
  constructor(private readonly certificates: CertificatesService) {}

  @ApiBearerAuth()
  @Get('certificates')
  mine(@CurrentUser() user: AuthUser) {
    return this.certificates.listMine(user.id);
  }

  @ApiBearerAuth()
  @Get('certificates/:id/download')
  download(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.certificates.download(id, user);
  }

  @ApiBearerAuth()
  @Post('certificates/:id/linkedin')
  linkedin(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.certificates.linkedin(id, user);
  }

  // ---- public verification (no auth, tight rate limit) ----
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('public/certificates/:certificateNo')
  verify(@Param('certificateNo') certificateNo: string, @Req() req: Request) {
    return this.certificates.verify(certificateNo, {
      ip: req.ip,
      ua: req.headers['user-agent'],
    });
  }

  // ---- admin revoke ----
  @ApiBearerAuth()
  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles('ADMIN', 'SUPER_ADMIN')
  @RequirePermission('certificate:revoke')
  @Post('admin/certificates/:id/revoke')
  revoke(@Param('id') id: string, @Body('reason') reason: string) {
    return this.certificates.revoke(id, reason ?? 'Administrative revocation');
  }
}
