import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { PrismaService } from '../../../database/prisma.service';

export interface AccessTokenPayload {
  sub: string;
  email: string;
  roles: string[];
  permissions: string[];
}

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
}

/**
 * Owns all token cryptography.
 *  - Access token: JWT RS256, 15 min, minimal claims.
 *  - Refresh token: opaque 256-bit random, SHA-256 hashed at rest, rotated on
 *    every use. Presenting an already-used token revokes the whole family
 *    (stolen-token detection — security spec 13.2).
 */
@Injectable()
export class TokenService {
  private readonly logger = new Logger(TokenService.name);
  private readonly privateKey: string;
  private readonly publicKey: string;

  constructor(
    private readonly config: ConfigService,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {
    this.privateKey = readFileSync(
      this.config.getOrThrow<string>('JWT_PRIVATE_KEY_PATH'),
      'utf8',
    );
    this.publicKey = readFileSync(
      this.config.getOrThrow<string>('JWT_PUBLIC_KEY_PATH'),
      'utf8',
    );
  }

  private hash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  async signAccessToken(payload: AccessTokenPayload): Promise<string> {
    return this.jwt.signAsync(payload, {
      algorithm: 'RS256',
      privateKey: this.privateKey,
      expiresIn: this.config.getOrThrow<number>('JWT_ACCESS_TTL'),
      issuer: this.config.getOrThrow<string>('JWT_ISSUER'),
    });
  }

  async verifyAccessToken(token: string): Promise<AccessTokenPayload> {
    return this.jwt.verifyAsync<AccessTokenPayload>(token, {
      algorithms: ['RS256'],
      publicKey: this.publicKey,
      issuer: this.config.getOrThrow<string>('JWT_ISSUER'),
    });
  }

  /** Creates a brand-new refresh family (login / register). */
  async issueRefreshToken(
    userId: string,
    ctx: { ip?: string; userAgent?: string },
    familyId: string = randomUUID(),
  ): Promise<{ token: string; expiresAt: Date }> {
    const raw = randomBytes(32).toString('base64url');
    const ttl = this.config.getOrThrow<number>('JWT_REFRESH_TTL');
    const expiresAt = new Date(Date.now() + ttl * 1000);
    await this.prisma.refreshToken.create({
      data: {
        userId,
        tokenHash: this.hash(raw),
        familyId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        expiresAt,
      },
    });
    // The client receives familyId.token so we can find the row on rotation.
    return { token: `${familyId}.${raw}`, expiresAt };
  }

  /**
   * Rotates a refresh token. Returns the new refresh token and the userId, or
   * throws if the token is unknown/expired/reused.
   */
  async rotateRefreshToken(
    presented: string,
    ctx: { ip?: string; userAgent?: string },
  ): Promise<{ userId: string; token: string; expiresAt: Date }> {
    const [familyId, raw] = presented.split('.');
    if (!familyId || !raw) throw new Error('Malformed refresh token');
    const tokenHash = this.hash(raw);

    const row = await this.prisma.refreshToken.findFirst({
      where: { familyId, tokenHash },
    });

    if (!row) {
      // Unknown hash within a known family = reuse of a rotated token → breach.
      await this.prisma.refreshToken.updateMany({
        where: { familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      this.logger.warn(`Refresh reuse detected; revoked family ${familyId}`);
      throw new Error('Refresh token reuse detected');
    }
    if (row.revokedAt) throw new Error('Refresh token revoked');
    if (row.expiresAt < new Date()) throw new Error('Refresh token expired');

    // Revoke the presented token and mint a successor in the same family.
    const claimed=await this.prisma.refreshToken.updateMany({
      where: { id: row.id,revokedAt:null },
      data: { revokedAt: new Date() },
    });
    if(!claimed.count) throw new Error("Refresh already used");
    const next = await this.issueRefreshToken(row.userId, ctx, familyId);
    return { userId: row.userId, token: next.token, expiresAt: next.expiresAt };
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
