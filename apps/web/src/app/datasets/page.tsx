'use client';
import dynamic from 'next/dynamic';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
const MapViewer = dynamic(
  () => import('@/components/map-viewer').then((m) => m.MapViewer),
  { ssr: false },
);
interface Dataset {
  id: string;
  title: string;
  kind: string;
  format: string;
  epsg: number | null;
  license: string;
  citationRequired: boolean;
}
export default function Datasets() {
  const { user } = useAuth(),
    [msg, say] = useState(''),
    [query, search] = useState(''),
    [busy, wait] = useState(false);
  const [map, view] = useState<{
    wms?: string;
    layer?: string;
    geojsonUrl?: string;
  }>();
  const list = useQuery({
    queryKey: ['datasets', query],
    queryFn: () =>
      api.get<{ items: Dataset[] }>(
        '/v1/datasets?q=' + encodeURIComponent(query),
        false,
      ),
    refetchInterval: 30000,
  });
  async function upload(f: HTMLFormElement) {
    wait(true);
    try {
      const data = new FormData(f),
        file = data.get('file') as File;
      const type = file.type || 'application/octet-stream';
      const draft = await api.post<{ datasetId: string; uploadUrl: string }>(
        '/v1/datasets/upload-url',
        {
          title: data.get('title'),
          kind: 'VECTOR',
          format: 'GEOJSON',
          fileName: file.name,
          contentType: type,
          fileSizeBytes: file.size,
          isPublic: true,
          license: data.get('license'),
        },
      );
      if (
        !(
          await fetch(draft.uploadUrl, {
            method: 'PUT',
            body: file,
            headers: { 'Content-Type': type },
          })
        ).ok
      )
        throw Error('Upload failed');
      await api.post('/v1/datasets/' + draft.datasetId + '/complete-upload');
      say('Uploaded. This dataset will appear after processing.');
      f.reset();
    } catch (e) {
      say((e as Error).message);
    } finally {
      wait(false);
    }
  }
  async function open(d: Dataset, preview: boolean) {
    if (!user) {
      say('Log in to preview or download files.');
      return;
    }
    try {
      const path = '/v1/datasets/' + d.id;
      if (preview) {
        const r = await api.get<{
          wms?: string;
          layer?: string;
          geojson?: object;
        }>(path + '/preview');
        view({
          ...r,
          geojsonUrl: r.geojson
            ? 'data:application/json;charset=utf-8,' +
              encodeURIComponent(JSON.stringify(r.geojson))
            : undefined,
        });
      } else {
        if (
          d.citationRequired &&
          !confirm(
            'Acknowledge the citation requirement for ' + d.license + '?',
          )
        )
          return;
        const r = await api.post<{ downloadUrl: string }>(path + '/download', {
          licenseAck: d.citationRequired,
        });
        window.location.assign(r.downloadUrl);
      }
      say('');
    } catch (e) {
      say((e as Error).message);
    }
  }
  return (
    <div className="space-y-5">
      <h1 className="text-3xl font-bold">GIS datasets</h1>
      {user?.roles.some((r) =>
        ['SUPER_ADMIN', 'ADMIN', 'INSTRUCTOR'].includes(r),
      ) && (
        <details className="gn-card p-5">
          <summary>Publish a public GeoJSON dataset</summary>
          <form
            className="mt-3 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void upload(e.currentTarget);
            }}
          >
            <input
              className="gn-input"
              name="title"
              placeholder="Dataset title"
              required
            />
            <input
              name="license"
              className="gn-input"
              placeholder="License and attribution"
              required
            />
            <input type="file" name="file" accept=".geojson,.json" required />
            <button className="gn-btn" disabled={busy}>
              Upload for publication
            </button>
          </form>
        </details>
      )}
      <input
        className="gn-input"
        placeholder="Search public datasets"
        onChange={(e) => search(e.target.value)}
      />
      <p role="status">{msg || list.error?.message}</p>
      {map && (
        <MapViewer
          wmsUrl={map.wms}
          layer={map.layer}
          geojsonUrl={map.geojsonUrl}
        />
      )}
      {list.data?.items.length === 0 && (
        <p>No public datasets match this search.</p>
      )}
      {list.data?.items.map((d) => (
        <section className="gn-card space-y-2 p-5" key={d.id}>
          <h2 className="text-xl font-semibold">{d.title}</h2>
          <p>
            {d.format} · {d.epsg ? 'EPSG:' + d.epsg : 'Unspecified CRS'} ·{' '}
            {d.license}
          </p>
          <div className="flex gap-2">
            {d.kind === 'VECTOR' && (
              <button className="gn-btn" onClick={() => open(d, true)}>
                Preview
              </button>
            )}
            <button className="gn-btn" onClick={() => open(d, false)}>
              Download
            </button>
          </div>
        </section>
      ))}
    </div>
  );
}
