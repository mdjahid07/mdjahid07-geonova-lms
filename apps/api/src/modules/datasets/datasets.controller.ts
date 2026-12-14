import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import {
  AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { DatasetsService } from './datasets.service';
import {
  CreateUploadDto,
  DatasetQueryDto,
  DownloadDto,
} from './dto/datasets.dto';

@ApiTags('datasets')
@ApiBearerAuth()
@Controller('v1/datasets')
export class DatasetsController {
  constructor(private readonly datasets: DatasetsService) {}

  @Public()
  @Get()
  list(@Query() q: DatasetQueryDto) {
    return this.datasets.list(q);
  }

  @Get('search/spatial')
  spatial(@Query() q: DatasetQueryDto) {
    // Reuses list() with a required bbox for the spatial search endpoint.
    return this.datasets.list(q);
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.datasets.getMetadata(id);
  }

  @Get(':id/preview')
  preview(@Param('id') id: string,@CurrentUser() user:AuthUser) {
    return this.datasets.preview(id,user);
  }

  @UseGuards(RolesGuard)
  @Roles('INSTRUCTOR', 'ADMIN', 'SUPER_ADMIN')
  @Post('upload-url')
  uploadUrl(@Body() dto: CreateUploadDto, @CurrentUser() user: AuthUser) {
    return this.datasets.createUploadIntent(dto, user);
  }

  @UseGuards(RolesGuard)
  @Roles('INSTRUCTOR', 'ADMIN', 'SUPER_ADMIN')
  @Post(':id/complete-upload')
  complete(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.datasets.completeUpload(id, user);
  }

  @Post(':id/download')
  download(
    @Param('id') id: string,
    @Body() dto: DownloadDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.datasets.download(id, user, dto, {
      ip: req.ip,
      ua: req.headers['user-agent'],
    });
  }
}
