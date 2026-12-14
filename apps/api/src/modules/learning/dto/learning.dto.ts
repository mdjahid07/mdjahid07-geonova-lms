import { IsInt, Min } from 'class-validator';

export class HeartbeatDto {
  @IsInt() @Min(0) positionSec!: number;
  @IsInt() @Min(0) watchedDeltaSec!: number;
}
