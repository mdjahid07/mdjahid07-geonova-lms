import { IsOptional, IsString } from 'class-validator';

export class StartStudySessionDto {
  @IsOptional() @IsString() courseId?: string;
}
