import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * Thin GeoServer REST client. Ensures the workspace + PostGIS datastore exist
 * and publishes a PostGIS table as a feature type (→ WMS/WFS/WMTS layer for the
 * MapLibre <MapViewer>). The geo-worker loads geometry into lms.ds_<id>; the API
 * then publishes it here.
 */
@Injectable()
export class GeoServerService {
  private readonly logger = new Logger(GeoServerService.name);
  private readonly base: string;
  private readonly ws: string;
  private readonly store: string;
  private readonly authHeader: string;

  constructor(private readonly config: ConfigService) {
    this.base = this.config.getOrThrow<string>('GEOSERVER_URL').replace(/\/$/, '');
    this.ws = this.config.getOrThrow<string>('GEOSERVER_WORKSPACE');
    this.store = this.config.getOrThrow<string>('GEOSERVER_DATASTORE');
    const user = this.config.getOrThrow<string>('GEOSERVER_ADMIN_USER');
    const pass = this.config.getOrThrow<string>('GEOSERVER_ADMIN_PASSWORD');
    this.authHeader =
      'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64');
  }

  private async req(
    method: string,
    path: string,
    body?: unknown,
    contentType = 'application/json',
  ): Promise<Response> {
    return fetch(`${this.base}${path}`, {
      method,
      headers: {
        Authorization: this.authHeader,
        'Content-Type': contentType,
        Accept: 'application/json',
      },
      body: body
        ? typeof body === 'string'
          ? body
          : JSON.stringify(body)
        : undefined,
    });
  }

  /** Idempotently create workspace + PostGIS datastore. Safe to call on boot. */
  async ensureWorkspaceAndStore(): Promise<void> {
    const wsRes = await this.req('GET', `/rest/workspaces/${this.ws}.json`);
    if (wsRes.status === 404) {
      await this.req('POST', '/rest/workspaces', { workspace: { name: this.ws } });
      this.logger.log(`Created GeoServer workspace ${this.ws}`);
    }
    const storeRes = await this.req(
      'GET',
      `/rest/workspaces/${this.ws}/datastores/${this.store}.json`,
    );
    if (storeRes.status === 404) {
      // Connection params reference the compose service names.
      await this.req('POST', `/rest/workspaces/${this.ws}/datastores`, {
        dataStore: {
          name: this.store,
          connectionParameters: {
            entry: [
              { '@key': 'dbtype', $: 'postgis' },
              { '@key': 'host', $: 'postgres' },
              { '@key': 'port', $: '5432' },
              { '@key': 'database', $: 'geonova' },
              { '@key': 'schema', $: 'lms' },
              { '@key': 'user', $: 'geonova' },
              { '@key': 'passwd', $: decodeURIComponent(new URL(this.config.getOrThrow<string>('DATABASE_URL')).password) },
              { '@key': 'Expose primary keys', $: 'true' },
            ],
          },
        },
      });
      this.logger.log(`Created GeoServer datastore ${this.store}`);
    }
  }

  /** Publishes a PostGIS table as a feature type. Returns the qualified layer name. */
  async publishFeatureType(tableName: string): Promise<string> {
    const res = await this.req(
      'POST',
      `/rest/workspaces/${this.ws}/datastores/${this.store}/featuretypes`,
      {
        featureType: {
          name: tableName,
          nativeName: tableName,
          srs: 'EPSG:4326',
          enabled: true,
        },
      },
    );
    if (!res.ok && res.status !== 409) {
      throw new Error(`GeoServer publish failed (${res.status}): ${await res.text()}`);
    }
    return `${this.ws}:${tableName}`;
  }

  wmsUrl(): string {
    return `${this.base}/${this.ws}/wms`;
  }

  wfsGeoJsonUrl(layer: string): string {
    return `${this.base}/${this.ws}/ows?service=WFS&version=2.0.0&request=GetFeature&typeName=${layer}&outputFormat=application/json`;
  }
}
