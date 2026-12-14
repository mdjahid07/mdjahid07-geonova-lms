import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * Guards internal service-to-service routes (e.g. the geo-worker reporting a
 * dataset ready). Requires a matching X-Internal-Key header. Use with @Public()
 * so the JWT guard is bypassed for these machine callers.
 */
@Injectable()
export class InternalKeyGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const provided = req.headers['x-internal-key'];
    const expected = this.config.getOrThrow<string>('INTERNAL_API_KEY');
    if (!provided || provided !== expected) {
      throw new UnauthorizedException('Invalid internal key');
    }
    return true;
  }
}
