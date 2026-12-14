import {
  ConflictException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomUUID } from 'crypto';
import type Redis from 'ioredis';
import { REDIS } from '../../redis/redis.module';

export interface PlaybackResult {
  provider: string;
  playbackUrl: string | null;
  expiresAt: string;
  watermark: { text: string; opacity: number };
  resumePositionSec: number;
  captions: { lang: string; url: string }[];
}

/**
 * Mints short-lived, user+IP-bound video playback tokens and enforces the
 * concurrent-stream cap. Content protection is deterrence + attribution, not
 * prevention (security spec 13.4): signed tokens, forensic watermark, stream cap.
 */
@Injectable()
export class MediaService {
  constructor(
    private readonly config: ConfigService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  /**
   * Bunny CDN token authentication. Token = base64url( sha256_raw(
   *   tokenKey + path + expires + userIp ) ), passed as ?token=&expires=.
   */
  private signBunnyUrl(videoId: string, expires: number, ip: string): string {
    const host = this.config.getOrThrow<string>('BUNNY_CDN_HOSTNAME');
    const key = this.config.getOrThrow<string>('BUNNY_TOKEN_AUTH_KEY');
    const path = `/${videoId}/playlist.m3u8`;
    const hashable = `${key}${path}${expires}${ip}`;
    const token = createHash('sha256')
      .update(hashable)
      .digest('base64')
      .replace(/\n/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=/g, '');
    return `https://${host}${path}?token=${token}&expires=${expires}`;
  }

  private async enforceStreamCap(userId: string): Promise<string> {
    const limit = this.config.getOrThrow<number>('CONCURRENT_STREAM_LIMIT');
    const pattern = `stream:${userId}:*`;
    // SCAN (not KEYS) to avoid blocking Redis on large keyspaces.
    let cursor = '0';
    let active = 0;
    do {
      const [next, keys] = await this.redis.scan(
        cursor,
        'MATCH',
        pattern,
        'COUNT',
        100,
      );
      cursor = next;
      active += keys.length;
    } while (cursor !== '0');

    if (active >= limit) {
      throw new ConflictException({
        code: 'concurrent_stream_limit',
        message: `Maximum ${limit} concurrent streams reached`,
      });
    }
    const streamId = randomUUID();
    const ttl = this.config.getOrThrow<number>('MEDIA_TOKEN_TTL');
    await this.redis.set(`stream:${userId}:${streamId}`, '1', 'EX', ttl);
    return streamId;
  }

  async mintPlayback(params: {
    userId: string;
    userEmail: string;
    ip: string;
    lesson: {
      id: string;
      videoProvider: string | null;
      videoId: string | null;
      externalUrl: string | null;
    };
    resumePositionSec: number;
  }): Promise<PlaybackResult> {
    await this.enforceStreamCap(params.userId);
    const ttl = this.config.getOrThrow<number>('MEDIA_TOKEN_TTL');
    const expires = Math.floor(Date.now() / 1000) + ttl;
    const provider = params.lesson.videoProvider ?? 'BUNNY';

    let playbackUrl: string | null = null;
    if (provider === 'BUNNY' && params.lesson.videoId) {
      playbackUrl = this.signBunnyUrl(params.lesson.videoId, expires, params.ip);
    } else if (provider === 'VIMEO' && params.lesson.videoId) {
      // Vimeo uses its own domain-restricted embeds; we return the player URL.
      playbackUrl = `https://player.vimeo.com/video/${params.lesson.videoId}`;
    } else {
      playbackUrl = params.lesson.externalUrl;
    }

    return {
      provider,
      playbackUrl,
      expiresAt: new Date(expires * 1000).toISOString(),
      // Forensic watermark burned into the frame identifies a leaker.
      watermark: { text: `${params.userEmail} · ${params.ip}`, opacity: 0.12 },
      resumePositionSec: params.resumePositionSec,
      captions: [],
    };
  }
}
