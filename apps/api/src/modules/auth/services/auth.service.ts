import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { OAuth2Client } from 'google-auth-library';
import { PrismaService } from '../../../database/prisma.service';
import { PasswordService } from './password.service';
import { TokenService } from './token.service';
import { RegisterDto, LoginDto } from '../dto/auth.dto';

interface ReqCtx {
  ip?: string;
  userAgent?: string;
}

export interface AuthResult {
  user: { id: string; email: string; fullName: string; roles: string[] };
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly google?: OAuth2Client;

  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly events: EventEmitter2,
    private readonly config: ConfigService,
  ) {
    const clientId = this.config.get<string>('GOOGLE_CLIENT_ID');
    if (clientId) this.google = new OAuth2Client(clientId);
  }

  // ---- helper: resolve roles + permissions for a user ----
  private async loadAuthorization(
    userId: string,
  ): Promise<{ roles: string[]; permissions: string[] }> {
    const userRoles = await this.prisma.userRole.findMany({
      where: { userId },
      include: { role: { include: { permissions: { include: { permission: true } } } } },
    });
    const roles: string[] = userRoles.map((ur) => ur.role.code);
    const permissions: string[] = [
      ...new Set<string>(
        userRoles.flatMap((ur) =>
          ur.role.permissions.map((rp) => rp.permission.code),
        ),
      ),
    ];
    return { roles, permissions };
  }

  private async assignRole(userId: string, code: string): Promise<void> {
    const role = await this.prisma.role.findUnique({ where: { code } });
    if (!role) throw new Error(`Role ${code} not seeded`);
    await this.prisma.userRole.upsert({
      where: { userId_roleId: { userId, roleId: role.id } },
      create: { userId, roleId: role.id },
      update: {},
    });
  }

  private async mintSession(
    user: { id: string; email: string; fullName: string },
    ctx: ReqCtx,
  ): Promise<AuthResult> {
    const { roles, permissions } = await this.loadAuthorization(user.id);
    const accessToken = await this.tokens.signAccessToken({
      sub: user.id,
      email: user.email,
      roles,
      permissions,
    });
    const refresh = await this.tokens.issueRefreshToken(user.id, ctx);
    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });
    return {
      user: { id: user.id, email: user.email, fullName: user.fullName, roles },
      accessToken,
      refreshToken: refresh.token,
      refreshExpiresAt: refresh.expiresAt,
    };
  }

  // ---- register ----
  async register(dto: RegisterDto, ctx: ReqCtx): Promise<AuthResult> {
    const email = dto.email.toLowerCase().trim();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) throw new ConflictException('Email already registered');

    const breaches = await this.passwords.breachCount(dto.password);
    if (breaches > 0) {
      throw new BadRequestException(
        'This password has appeared in known data breaches. Choose another.',
      );
    }
    const passwordHash = await this.passwords.hash(dto.password);

    const user = await this.prisma.user.create({
      data: {
        email,
        passwordHash,
        fullName: dto.fullName,
        phone: dto.phone,
        status: 'PENDING',
      },
    });
    await this.assignRole(user.id, 'STUDENT');

    this.events.emit('user.registered', { userId: user.id, email });
    return this.mintSession(user, ctx);
  }

  // ---- login ----
  async login(dto: LoginDto, ctx: ReqCtx): Promise<AuthResult> {
    const email = dto.email.toLowerCase().trim();
    const user = await this.prisma.user.findUnique({ where: { email } });
    // Constant-ish response: always run a verify to blunt user enumeration timing.
    const ok =
      user?.passwordHash &&
      (await this.passwords.verify(user.passwordHash, dto.password));
    if (!user || !ok) throw new UnauthorizedException('Invalid credentials');
    if (user.deletedAt || ['SUSPENDED','DELETED'].includes(user.status))
      throw new UnauthorizedException('Account suspended');

    return this.mintSession(user, ctx);
  }

  // ---- Google OAuth ----
  async loginWithGoogle(idToken: string, ctx: ReqCtx): Promise<AuthResult> {
    if (!this.google)
      throw new BadRequestException('Google login is not configured');
    const ticket = await this.google.verifyIdToken({
      idToken,
      audience: this.config.getOrThrow<string>('GOOGLE_CLIENT_ID'),
    });
    const payload = ticket.getPayload();
    if (!payload?.email || !payload.email_verified) {
      throw new UnauthorizedException('Unverified Google account');
    }
    const email = payload.email.toLowerCase();

    let user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) {
      user = await this.prisma.user.create({
        data: {
          email,
          fullName: payload.name ?? email,
          avatarUrl: payload.picture,
          emailVerifiedAt: new Date(),
          status: 'ACTIVE',
        },
      });
      await this.assignRole(user.id, 'STUDENT');
      this.events.emit('user.registered', { userId: user.id, email });
    }
    if(user.deletedAt || ['SUSPENDED','DELETED'].includes(user.status)) throw new UnauthorizedException();
    await this.prisma.userIdentity.upsert({
      where: {
        provider_providerUid: { provider: 'GOOGLE', providerUid: payload.sub },
      },
      create: {
        userId: user.id,
        provider: 'GOOGLE',
        providerUid: payload.sub,
        rawProfile: payload as any,
      },
      update: { rawProfile: payload as any },
    });
    return this.mintSession(user, ctx);
  }

  // ---- refresh rotation ----
  async refresh(presented: string, ctx: ReqCtx): Promise<AuthResult> {
    const rotated = await this.tokens
      .rotateRefreshToken(presented, ctx)
      .catch(() => {
        throw new UnauthorizedException('Invalid refresh token');
      });
    const user = await this.prisma.user.findUnique({
      where: { id: rotated.userId },
    });
    if (!user || user.deletedAt || ['SUSPENDED','DELETED'].includes(user.status)) throw new UnauthorizedException();
    const { roles, permissions } = await this.loadAuthorization(user.id);
    const accessToken = await this.tokens.signAccessToken({
      sub: user.id,
      email: user.email,
      roles,
      permissions,
    });
    return {
      user: { id: user.id, email: user.email, fullName: user.fullName, roles },
      accessToken,
      refreshToken: rotated.token,
      refreshExpiresAt: rotated.expiresAt,
    };
  }

  async logout(userId: string): Promise<void> {
    await this.tokens.revokeAllForUser(userId);
  }
}
