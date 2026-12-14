import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';

export class CreateBankDto {
  @IsString() @IsNotEmpty() name!: string;
  @IsOptional() @IsString() courseId?: string;
}

export class CreateQuestionDto {
  @IsString() type!: string; // MCQ|MSQ|TRUE_FALSE|FILL_BLANK|DESCRIPTIVE|PRACTICAL_GIS|CODE
  @IsString() @IsNotEmpty() stemMd!: string;
  @IsOptional() @IsInt() difficulty?: number;
  @IsOptional() @IsString() bloomLevel?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) tags?: string[];
  @IsOptional() @IsNumber() defaultMarks?: number;
  @IsOptional() @IsNumber() negativeMarks?: number;
  /** [{id,text,isCorrect}] for MCQ/MSQ/TRUE_FALSE */
  @IsOptional() @IsArray() options?: any[];
  /** accepted answers for FILL_BLANK */
  @IsOptional() @IsArray() @IsString({ each: true }) correctText?: string[];
  @IsOptional() @IsString() modelAnswerMd?: string;
  @IsOptional() @IsObject() autogradeConfig?: any;
  @IsOptional() @IsString() explanationMd?: string;
}

export class CreateExamDto {
  @IsString() @IsNotEmpty() title!: string;
  @IsOptional() @IsString() type?: string;
  @IsOptional() @IsString() instructionsMd?: string;
  @IsInt() @Min(1) durationMinutes!: number;
  @IsOptional() @IsNumber() passPercentage?: number;
  @IsOptional() @IsInt() maxAttempts?: number;
  @IsOptional() @IsBoolean() negativeMarking?: boolean;
  @IsOptional() @IsBoolean() shuffleQuestions?: boolean;
  @IsOptional() @IsBoolean() shuffleOptions?: boolean;
  @IsOptional() @IsBoolean() showCorrectAnswers?: boolean;
  @IsOptional() @IsString() availableFrom?: string;
  @IsOptional() @IsString() availableTo?: string;
  /** [{bankId, type?, difficulty?, tags?, count, marks}] — omit for fixed paper */
  @IsOptional() @IsArray() blueprint?: any[];
  /** fixed paper: [{questionId, marks}] */
  @IsOptional() @IsArray() questions?: { questionId: string; marks: number }[];
}

export class AnswerDto {
  @IsString() questionId!: string;
  @IsOptional() @IsArray() @IsString({ each: true }) selectedOptions?: string[];
  @IsOptional() @IsString() textAnswer?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) fileS3Keys?: string[];
  @IsOptional() @IsInt() timeSpentSec?: number;
}

export class SaveAnswersDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AnswerDto)
  answers!: AnswerDto[];
}

export class GradeAttemptDto {
  /** [{questionId, marks, feedback}] for descriptive/practical questions */
  @IsArray() manual!: { questionId: string; marks: number; feedback?: string }[];
}
