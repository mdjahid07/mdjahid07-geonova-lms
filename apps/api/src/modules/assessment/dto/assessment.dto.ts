import { Type } from 'class-transformer';
import {
  IsArray,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';

export class CreateAssignmentDto {
  @IsString() @IsNotEmpty() title!: string;
  @IsString() @IsNotEmpty() instructionsMd!: string;
  @IsOptional() @IsString() lessonId?: string;
  @IsOptional() @IsNumber() maxScore?: number;
  @IsOptional() @IsNumber() weightPct?: number;
  @IsOptional() @IsString() dueAt?: string;
  @IsOptional() @IsInt() @Min(1) maxAttempts?: number;
  /** [{role, formats[], required}] */
  @IsOptional() @IsArray() requiredFiles?: any[];
  /** GIS auto-grade checks (Phase 8 engine reads this). */
  @IsOptional() autogradeConfig?: any;
  @IsOptional() @IsString() answerKeyDatasetId?: string;
  /** [{criterion, max}] */
  @IsOptional() @IsArray() rubric?: any[];
}

export class SubmissionFileDto {
  @IsString() @IsNotEmpty() role!: string; // OUTPUT_VECTOR | OUTPUT_RASTER | MAP_IMAGE | SCRIPT | REPORT
  @IsString() @IsNotEmpty() filename!: string;
  @IsInt() @Min(1) sizeBytes!: number;
  @IsOptional() @IsString() contentType?: string;
}

export class CreateSubmissionDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SubmissionFileDto)
  files!: SubmissionFileDto[];

  @IsOptional() @IsString() notesMd?: string;
}

export class GradeSubmissionDto {
  @IsOptional() rubricScores?: any; // {criterion: score}
  @IsOptional() @IsString() feedbackMd?: string;
  @IsOptional() @IsNumber() finalScore?: number;
  @IsOptional() @IsNumber() manualScore?: number;
}

/** Internal (geo-worker) auto-grade callback. */
export class AutoGradedDto {
  @IsNumber() autoScore!: number;
  @IsOptional() autoReport?: any;
}
