import { Body, Controller, Param, Post, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator';
import { InternalKeyGuard } from '../../common/guards/internal-key.guard';
import { DatasetsService } from './datasets.service';

/**
 * Machine-only endpoints for the Python geo-worker. Bypasses JWT (@Public)
 * but requires the X-Internal-Key shared secret.
 */
@ApiTags('internal')
@Public()
@UseGuards(InternalKeyGuard)
@Controller('v1/internal/datasets')
export class InternalDatasetsController {
  constructor(private readonly datasets: DatasetsService) {}

  /**
   * Called by the geo-worker after it has loaded geometry into lms.ds_<id> and
   * written the extracted metadata. Publishes the GeoServer layer and flips the
   * dataset to READY.
   */
  @Post(':id/ready')
  async ready(@Param('id') id: string, @Body() _body: unknown) {
    const result = await this.datasets.markReadyAndPublish(id);
    return result;
  }
}
