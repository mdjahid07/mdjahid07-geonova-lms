import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  GetObjectCommand,
  PutObjectCommand,
  HeadObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

/**
 * S3/MinIO client. Large files (datasets, submissions, certs) NEVER pass
 * through the Node process — clients upload/download directly via pre-signed
 * URLs (NFR: "large datasets served via S3 pre-signed URLs, never proxied").
 */
@Injectable()
export class S3Service {
  private readonly client:S3Client; private readonly internal:S3Client;

  constructor(private readonly config: ConfigService) {
    const opts = {
      endpoint: this.config.getOrThrow<string>('S3_ENDPOINT'),
      region: this.config.getOrThrow<string>('S3_REGION'),
      forcePathStyle: this.config.getOrThrow<boolean>('S3_FORCE_PATH_STYLE'),
      credentials: {
        accessKeyId: this.config.getOrThrow<string>('S3_ACCESS_KEY'),
        secretAccessKey: this.config.getOrThrow<string>('S3_SECRET_KEY'),
      },
    }; this.client=new S3Client(opts); this.internal=new S3Client({...opts,endpoint:this.config.get<string>("S3_INTERNAL_ENDPOINT")||opts.endpoint});
  }

  private ttl(): number {
    return this.config.getOrThrow<number>('S3_PRESIGN_TTL');
  }

  /** Pre-signed PUT for a direct browser upload into the quarantine bucket. */
  async presignUpload(
    bucket: string,
    key: string,
    contentType: string,
  ): Promise<{ url: string; expiresAt: string }> {
    const cmd = new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType });
    const url = await getSignedUrl(this.client, cmd, { expiresIn: this.ttl() });
    return { url, expiresAt: new Date(Date.now() + this.ttl() * 1000).toISOString() };
  }

  /** Pre-signed GET for a direct download from a private bucket. */
  async presignDownload(
    bucket: string,
    key: string,
  ): Promise<{ url: string; expiresAt: string }> {
    const cmd = new GetObjectCommand({ Bucket: bucket, Key: key });
    const url = await getSignedUrl(this.client, cmd, { expiresIn: this.ttl() });
    return { url, expiresAt: new Date(Date.now() + this.ttl() * 1000).toISOString() };
  }

  /** Confirms an object exists (used after a client reports upload complete). */
  async head(bucket: string, key: string): Promise<{ size: number } | null> {
    try {
      const res = await this.internal.send(
        new HeadObjectCommand({ Bucket: bucket, Key: key }),
      );
      return { size: Number(res.ContentLength ?? 0) };
    } catch {
      return null;
    }
  }
}
