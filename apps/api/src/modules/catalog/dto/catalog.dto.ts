import {Type} from 'class-transformer';
import { PartialType } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export enum CourseLevelDto {
  BEGINNER = 'BEGINNER',
  INTERMEDIATE = 'INTERMEDIATE',
  ADVANCED = 'ADVANCED',
  EXPERT = 'EXPERT',
}
export enum CourseModeDto {
  SELF_PACED = 'SELF_PACED',
  LIVE_COHORT = 'LIVE_COHORT',
  HYBRID = 'HYBRID',
}
export enum LessonTypeDto {
  VIDEO = 'VIDEO',
  ARTICLE = 'ARTICLE',
  PDF = 'PDF',
  DATASET = 'DATASET',
  QUIZ = 'QUIZ',
  ASSIGNMENT = 'ASSIGNMENT',
  LIVE_CLASS = 'LIVE_CLASS',
  CODE_LAB = 'CODE_LAB',
  EXTERNAL = 'EXTERNAL',
}

export class CreateCourseDto {
  @IsString() @IsNotEmpty() @MaxLength(160) title!: string;
  @IsOptional() @IsString() @MaxLength(240) subtitle?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() categoryId?: string;
  @IsOptional() @IsEnum(CourseLevelDto) level?: CourseLevelDto;
  @IsOptional() @IsEnum(CourseModeDto) mode?: CourseModeDto;
  /** Price in paise (integer). Never a float. */
  @IsOptional() @IsInt() @Min(0) priceAmount?: number;
  @IsOptional() @IsInt() @Min(0) mrpAmount?: number;
  @IsOptional() @IsArray() @IsString({ each: true }) outcomes?: string[];
  @IsOptional() @IsArray() @IsString({ each: true }) prerequisites?: string[];
  @IsOptional() @IsArray() @IsString({ each: true }) softwareRequired?: string[];
}

export class UpdateCourseDto extends PartialType(CreateCourseDto) {
  @IsOptional() @IsString() thumbnailUrl?: string;
  @IsOptional() @IsString() promoVideoUrl?: string;
}

export class CreateModuleDto {
  @IsString() @IsNotEmpty() @MaxLength(160) title!: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsInt() @Min(0) sortOrder?: number;
  @IsOptional() @IsInt() @Min(0) unlockAfterDays?: number;
}

export class ReorderDto {
  @IsInt() @Min(0) sortOrder!: number;
}

export class CreateLessonDto {
  @IsString() @IsNotEmpty() @MaxLength(160) title!: string;
  @IsEnum(LessonTypeDto) type!: LessonTypeDto;
  @IsOptional() @IsBoolean() isPreview?: boolean;
  @IsOptional() @IsInt() @Min(0) sortOrder?: number;
  @IsOptional() @IsInt() @Min(0) durationSec?: number;
  @IsOptional() @IsString() videoProvider?: string;
  @IsOptional() @IsString() videoId?: string;
  @IsOptional() @IsString() contentMd?: string;
  @IsOptional() @IsString() attachmentUrl?: string;
  @IsOptional() @IsString() externalUrl?: string;
}

export class UpdateLessonDto extends PartialType(CreateLessonDto) {}

export class CreateReviewDto {
  @IsInt() @Min(1) @Max(5) rating!: number;
  @IsOptional() @IsString() @MaxLength(160) title?: string;
  @IsOptional() @IsString() @MaxLength(4000) body?: string;
}

export class CourseQueryDto {
  @IsOptional() @IsString() category?: string;
  @IsOptional() @IsEnum(CourseLevelDto) level?: CourseLevelDto;
  @IsOptional() @IsEnum(CourseModeDto) mode?: CourseModeDto;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) priceMax?: number;
  @IsOptional() @IsString() q?: string;
  @IsOptional() @IsString() sort?: 'popular' | 'newest' | 'rating' | 'price';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit?: number;
}
