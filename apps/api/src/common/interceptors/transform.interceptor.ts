import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

export interface ApiEnvelope<T> {
  data: T;
  meta: { timestamp: string };
}

/** Wraps successful responses in a consistent envelope. */
@Injectable()
export class TransformInterceptor<T>
  implements NestInterceptor<T, ApiEnvelope<T>>
{
  intercept(
    _ctx: ExecutionContext,
    next: CallHandler,
  ): Observable<ApiEnvelope<T>> {
    return next
      .handle()
      .pipe(map((data) => ({ data, meta: { timestamp: new Date().toISOString() } })));
  }
}
