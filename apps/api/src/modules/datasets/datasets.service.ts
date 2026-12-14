import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Queue } from 'bullmq';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../database/prisma.service';
import { S3Service } from '../../integrations/s3/s3.service';
import { GeoServerService } from '../../integrations/geoserver/geoserver.service';
import { GIS_EXTRACT_QUEUE } from '../../queues/queues.module';
import {
  CreateUploadDto,
  DatasetQueryDto,
  DownloadDto,
} from './dto/datasets.dto';

interface Actor {
  id: string;
  roles: string[];
}

@Injectable()
export class DatasetsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly s3: S3Service,
    private readonly geoserver: GeoServerService,
    private readonly events: EventEmitter2,
    @Inject(GIS_EXTRACT_QUEUE) private readonly extractQueue: Queue,
  ) {}

  private bboxToEnvelope(bbox: string): number[] {
    const parts = bbox.split(',').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) {
      throw new BadRequestException('bbox must be "minLng,minLat,maxLng,maxLat"');
    }
    return parts;
  }

  private async extentGeoJson(id: string): Promise<any | null> {
    const rows = await this.prisma.$queryRaw<{ g: string | null }[]>`
      SELECT ST_AsGeoJSON(extent) AS g FROM lms.datasets WHERE id = ${id}::uuid`;
    const g = rows[0]?.g;
    return g ? JSON.parse(g) : null;
  }

  private map(d: any, extent?: any) {
    return {
      id: d.id,
      title: d.title,
      description: d.description,
      kind: d.kind,
      format: d.format,
      epsg: d.epsg,
      featureCount: d.featureCount != null ? Number(d.featureCount) : null,
      fileSizeBytes: Number(d.fileSizeBytes),
      attributeSchema: d.attributeSchema,
      rasterBands: d.rasterBands,
      source: d.source,
      license: d.license,
      citationRequired: d.citationRequired,
      version: d.version,
      downloadCount: d.downloadCount ?? 0,
      status: d.status,
      layerName: d.layerName,
      isPublic: d.isPublic,
      ...(extent !== undefined ? { extent } : {}),
    };
  }

  // ---------- listing ----------
  async list(q: DatasetQueryDto) {
    const limit = q.limit ?? 20;
    const page = q.page ?? 1;

    const idSets: string[][] = [];
    if (q.bbox) {
      const [minLng, minLat, maxLng, maxLat] = this.bboxToEnvelope(q.bbox);
      const rows = await this.prisma.$queryRaw<{ id: string }[]>`
        SELECT id FROM lms.datasets
        WHERE deleted_at IS NULL
          AND extent IS NOT NULL
          AND ST_Intersects(extent, ST_MakeEnvelope(${minLng}, ${minLat}, ${maxLng}, ${maxLat}, 4326))`;
      idSets.push(rows.map((r) => r.id));
    }
    if (q.courseId) {
      const links = await this.prisma.datasetLink.findMany({
        where: { entityType: 'COURSE', entityId: q.courseId },
        select: { datasetId: true },
      });
      idSets.push(links.map((l) => l.datasetId));
    }
    // Intersect all applied id-filters (bbox ∩ course).
    let idFilter: string[] | undefined;
    if (idSets.length > 0) {
      idFilter = idSets.reduce((acc, set) =>
        acc.filter((id) => set.includes(id)),
      );
      if (idFilter.length === 0) return { items: [], total: 0, page, limit };
    }

    const where: any = {
      deletedAt: null,
      status: 'READY', isPublic:true,
      ...(q.kind ? { kind: q.kind } : {}),
      ...(q.format ? { format: q.format } : {}),
      ...(q.epsg ? { epsg: q.epsg } : {}),
      ...(q.q ? { title: { contains: q.q, mode: 'insensitive' } } : {}),
      ...(idFilter ? { id: { in: idFilter } } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.dataset.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.dataset.count({ where }),
    ]);
    return { items: items.map((d) => this.map(d)), total, page, limit };
  }

  async getMetadata(id: string) {
    const d = await this.prisma.dataset.findFirst({
      where: { id, deletedAt: null },
    });
    if (!d) throw new NotFoundException('Dataset not found');
    const extent = await this.extentGeoJson(id);
    return this.map(d, extent);
  }

  // ---------- upload flow ----------
  async createUploadIntent(dto: CreateUploadDto, actor: Actor) {
    const max = this.config.getOrThrow<number>('DATASET_MAX_FILE_BYTES');
    if (dto.fileSizeBytes > max) {
      throw new BadRequestException(`File exceeds ${max} bytes`);
    }
    const id = randomUUID();
    const quarantine = this.config.getOrThrow<string>('S3_BUCKET_QUARANTINE');
    const safeName = dto.fileName.replace(/[^\w.\-]/g, '_');
    const key = `uploads/${id}/${safeName}`;

    await this.prisma.dataset.create({
      data: {
        id,
        title: dto.title,
        description: dto.description,
        kind: dto.kind as any,
        format: dto.format as any,
        s3Bucket: quarantine,
        s3Key: key,
        fileSizeBytes: BigInt(dto.fileSizeBytes),
        source: dto.source,
        license: dto.license ?? 'GeoNova Educational Use Only',
        isPublic: dto.isPublic ?? false,
        citationRequired: dto.citationRequired ?? false,
        uploadedBy: actor.id,
        status: 'QUARANTINE',
      },
    });
    const upload = await this.s3.presignUpload(
      quarantine,
      key,
      dto.contentType ?? 'application/octet-stream',
    );
    return { datasetId: id, uploadUrl: upload.url, expiresAt: upload.expiresAt, key };
  }

  /**
   * Client reports the direct upload finished. We confirm the object exists,
   * then enqueue the geo-worker: it scans (ClamAV), sniffs magic bytes, extracts
   * CRS/extent/feature-count/schema, loads geometry into lms.ds_<id>, promotes
   * the file to the serving bucket, and reports READY (which triggers publish).
   */
  async completeUpload(id: string, actor: Actor) {
    const d = await this.prisma.dataset.findFirst({ where: { id, deletedAt: null } });
    if (!d) throw new NotFoundException('Dataset not found');
    if (d.uploadedBy !== actor.id && !actor.roles.includes('ADMIN') && !actor.roles.includes('SUPER_ADMIN')) {
      throw new ForbiddenException('Not your dataset');
    }
    const head = await this.s3.head(d.s3Bucket, d.s3Key);
    if (!head) throw new BadRequestException('Uploaded object not found in storage');

    await this.prisma.dataset.update({
      where: { id },
      data: { fileSizeBytes: BigInt(head.size), status: 'SCANNING' },
    });
    await this.extractQueue.add(
      'extract',
      {
        datasetId: id,
        bucket: d.s3Bucket,
        key: d.s3Key,
        format: d.format,
        kind: d.kind,
        servingBucket: this.config.getOrThrow<string>('S3_BUCKET_DATASETS'),
      },
      { attempts: 3, backoff: { type: 'exponential', delay: 5000 }, removeOnComplete: true },
    );
    return { datasetId: id, status: 'SCANNING' };
  }

  /**
   * Called (by an internal hook / worker callback) once the geo-worker has
   * loaded the geometry table. Publishes it as a GeoServer layer.
   */
  async publishLayer(id: string) {
    const d = await this.prisma.dataset.findFirst({ where: { id } });
    if (!d) throw new NotFoundException('Dataset not found');
    if (d.kind !== 'VECTOR') return { published: false, reason: 'not a vector dataset' };
    await this.geoserver.ensureWorkspaceAndStore();
    const table = `ds_${id.replace(/-/g, '')}`;
    const layer = await this.geoserver.publishFeatureType(table);
    await this.prisma.dataset.update({ where: { id }, data: { layerName: layer } });
    return { published: true, layer };
  }

  /**
   * Worker callback: mark the dataset READY and (for vectors) publish its
   * GeoServer layer. Idempotent.
   */
  async markReadyAndPublish(id: string) {
    const d = await this.prisma.dataset.findFirst({ where: { id } });
    if (!d) throw new NotFoundException('Dataset not found');
    let layer: string | null = d.layerName ?? null;
    if (d.kind === 'VECTOR') {
      try {
        const res = await this.publishLayer(id);
        if ((res as any).published) layer = (res as any).layer;
      } catch (e) {
        // Publishing failure shouldn't block the dataset being usable for download.
      }
    }
    await this.prisma.dataset.update({
      where: { id },
      data: { status: 'READY',s3Bucket:this.config.getOrThrow<string>('S3_BUCKET_DATASETS') },
    });
    this.events.emit('dataset.ready', { datasetId: id, layer });
    return { datasetId: id, status: 'READY', layer };
  }

  // ---------- download (quota + audit) ----------
  async download(id: string, actor: Actor, dto: DownloadDto, ctx: { ip?: string; ua?: string }) {
    const d = await this.prisma.dataset.findFirst({ where: { id, deletedAt: null } });
    if (!d) throw new NotFoundException('Dataset not found');
    if (d.status !== 'READY') throw new BadRequestException('Dataset is still processing');
    if (d.citationRequired && !dto.licenseAck) {
      throw new BadRequestException({ code: 'license_ack_required', message: 'Acknowledge the license to download' });
    }

    // Access: public datasets, uploader, admins, or enrolled in a linked course.
    const privileged =
      d.isPublic ||
      d.uploadedBy === actor.id ||
      actor.roles.includes('ADMIN') ||
      actor.roles.includes('SUPER_ADMIN');
    if (!privileged) {
      const ok = await this.prisma.$queryRaw<{ ok: boolean }[]>`
        SELECT EXISTS(
          SELECT 1 FROM lms.dataset_links dl
          JOIN lms.enrollments e ON e.course_id = dl.entity_id
          WHERE dl.dataset_id = ${id}::uuid AND dl.entity_type = 'COURSE'
            AND e.user_id = ${actor.id}::uuid AND e.status IN ('ACTIVE','COMPLETED')
        ) AS ok`;
      if (!ok[0]?.ok) throw new ForbiddenException('Enroll in a course using this dataset to download it');
    }

    // Quota
    const quota = this.config.getOrThrow<number>('DATASET_DOWNLOAD_QUOTA');
    const periodDays = this.config.getOrThrow<number>('DATASET_QUOTA_PERIOD_DAYS');
    const since = new Date(Date.now() - periodDays * 86400_000);
    const used = await this.prisma.datasetDownload.count({
      where: { userId: actor.id, createdAt: { gte: since } },
    });
    if (used >= quota) {
      throw new ForbiddenException({
        code: 'download_quota_exceeded',
        message: `Download quota reached (${quota}/${periodDays}d)`,
      });
    }

    const servingBucket = this.config.getOrThrow<string>('S3_BUCKET_DATASETS');
    const presigned = await this.s3.presignDownload(servingBucket, d.s3Key);

    await this.prisma.datasetDownload.create({
      data: {
        datasetId: id,
        userId: actor.id,
        ip: ctx.ip,
        userAgent: ctx.ua,
        bytesServed: d.fileSizeBytes,
      },
    });
    await this.prisma.dataset.update({
      where: { id },
      data: { downloadCount: { increment: 1 } },
    });
    this.events.emit('dataset.downloaded', { datasetId: id, userId: actor.id });

    return {
      downloadUrl: presigned.url,
      expiresAt: presigned.expiresAt,
      fileSizeBytes: Number(d.fileSizeBytes),
      quota: { used: used + 1, limit: quota, period: `${periodDays}d` },
      licenseAckRequired: d.citationRequired ?? false,
    };
  }

  // ---------- preview for MapLibre ----------
  async preview(id: string,actor: Actor) {
    if(!/^[a-f0-9-]{36}$/i.test(id)) throw new NotFoundException();
    const d = await this.prisma.dataset.findFirst({ where: { id, deletedAt: null } });
    if (!d) throw new NotFoundException('Dataset not found');
    if(!d.isPublic&&actor.id!==d.uploadedBy&&!actor.roles.some(r=>['ADMIN','SUPER_ADMIN'].includes(r)))throw new ForbiddenException();
    if (d.kind !== 'VECTOR' || d.status !== 'READY') {
      throw new BadRequestException('Preview available only for processed vector datasets');
    }
    // Prefer the GeoServer WFS layer when published.
    if (d.layerName && this.config.get<string>('GEOSERVER_BROWSER_URL')) {
      return {
        mode: 'geoserver',
        wms: this.config.get<string>('GEOSERVER_BROWSER_URL')+'/wms',
        wfsGeoJson: this.geoserver.wfsGeoJsonUrl(d.layerName),
        layer: d.layerName,
      };
    }
    // Fallback: simplified GeoJSON straight from the PostGIS geometry table.
    const table = `ds_${id.replace(/-/g, '')}`;
    const rows = await this.prisma.$queryRawUnsafe<{ fc: any }[]>(
      `SELECT json_build_object(
         'type','FeatureCollection',
         'features', COALESCE(json_agg(
           json_build_object(
             'type','Feature',
             'geometry', ST_AsGeoJSON(ST_Simplify(geom, 0.0005))::json
           )
         ), '[]'::json)
       ) AS fc
       FROM (SELECT geom FROM lms."${table}" LIMIT 5000) t`,
    );
    return { mode: 'inline', geojson: rows[0]?.fc ?? { type: 'FeatureCollection', features: [] } };
  }
}
