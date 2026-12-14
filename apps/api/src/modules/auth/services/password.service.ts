import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';
import { createHash } from 'crypto';

/**
 * Argon2id password hashing (m=64MB, t=3, p=4 by default) + a HaveIBeenPwned
 * k-anonymity breach check. Never bcrypt, never SHA for storage.
 */
@Injectable()
export class PasswordService {
  private readonly opts: argon2.Options;

  constructor(private readonly config: ConfigService) {
    this.opts = {
      type: argon2.argon2id,
      memoryCost: this.config.getOrThrow<number>('ARGON2_MEMORY_KIB'),
      timeCost: this.config.getOrThrow<number>('ARGON2_TIME_COST'),
      parallelism: this.config.getOrThrow<number>('ARGON2_PARALLELISM'),
    };
  }

  hash(plain: string): Promise<string> {
    return argon2.hash(plain, this.opts);
  }

  verify(hash: string, plain: string): Promise<boolean> {
    return argon2.verify(hash, plain);
  }

  /**
   * Returns the number of times a password appears in known breaches (0 = safe).
   * Only the first 5 chars of the SHA-1 hash leave the server (k-anonymity).
   */
  async breachCount(plain: string): Promise<number> {
    try {
      const sha1 = createHash('sha1')
        .update(plain)
        .digest('hex')
        .toUpperCase();
      const prefix = sha1.slice(0, 5);
      const suffix = sha1.slice(5);
      const res = await fetch(
        `https://api.pwnedpasswords.com/range/${prefix}`,
        { signal: AbortSignal.timeout(1800), headers: { 'Add-Padding': 'true' } },
      );
      if (!res.ok) return 0;
      const body = await res.text();
      for (const line of body.split('\n')) {
        const [hashSuffix, count] = line.trim().split(':');
        if (hashSuffix === suffix) return parseInt(count, 10);
      }
      return 0;
    } catch {
      // Network failure must not block signup; fail open on the advisory check.
      return 0;
    }
  }
}
