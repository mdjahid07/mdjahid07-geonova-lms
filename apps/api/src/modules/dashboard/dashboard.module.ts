import { Module } from '@nestjs/common';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './services/dashboard.service';
import { StudySessionsService } from './services/study-sessions.service';

@Module({
  controllers: [DashboardController],
  providers: [DashboardService, StudySessionsService],
  exports: [StudySessionsService],
})
export class DashboardModule {}
