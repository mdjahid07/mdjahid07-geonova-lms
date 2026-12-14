import { Module } from '@nestjs/common';
import { DatasetsController } from './datasets.controller';
import { InternalDatasetsController } from './internal-datasets.controller';
import { DatasetsService } from './datasets.service';
import { InternalKeyGuard } from '../../common/guards/internal-key.guard';

@Module({
  controllers: [DatasetsController, InternalDatasetsController],
  providers: [DatasetsService, InternalKeyGuard],
  exports: [DatasetsService],
})
export class DatasetsModule {}
