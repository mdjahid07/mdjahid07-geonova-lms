'use client';

import { useEffect, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';

/**
 * MapLibre <MapViewer>. Loads a dataset's GeoServer WMS layer (or a GeoJSON URL)
 * over an OSM basemap. Dynamically imported so MapLibre stays out of the main
 * bundle (perf budget, arch 3.5).
 */
export function MapViewer({
  wmsUrl,
  layer,
  geojsonUrl,
  center = [78.9, 22.5],
  zoom = 4,
}: {
  wmsUrl?: string;
  layer?: string;
  geojsonUrl?: string;
  center?: [number, number];
  zoom?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!ref.current) return;
    const map = new maplibregl.Map({
      container: ref.current,
      style: {
        version: 8,
        sources: {
          osm: {
            type: 'raster',
            tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
            tileSize: 256,
            attribution: '© OpenStreetMap',
          },
        },
        layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
      },
      center,
      zoom,
    });

    map.on('load', () => {
      if (wmsUrl && layer) {
        map.addSource('ds-wms', {
          type: 'raster',
          tiles: [
            `${wmsUrl}?service=WMS&version=1.1.0&request=GetMap&layers=${layer}&bbox={bbox-epsg-3857}&width=256&height=256&srs=EPSG:3857&format=image/png&transparent=true`,
          ],
          tileSize: 256,
        });
        map.addLayer({ id: 'ds-wms', type: 'raster', source: 'ds-wms' });
      } else if (geojsonUrl) {
        map.addSource('ds-geojson', { type: 'geojson', data: geojsonUrl });
        map.addLayer({
          id: 'points',
          type: 'circle',
          source: 'ds-geojson',
          filter: ['==', '$type', 'Point'],
          paint: { 'circle-radius': 5, 'circle-color': '#E4572E' },
        });
        map.addLayer({
          id: 'lines',
          type: 'line',
          source: 'ds-geojson',
          filter: ['==', '$type', 'LineString'],
          paint: { 'line-width': 3, 'line-color': '#0B7A75' },
        });
        map.addLayer({
          id: 'ds-fill',
          type: 'fill',
          source: 'ds-geojson',
          paint: {
            'fill-color': '#0B7A75',
            'fill-opacity': 0.35,
            'fill-outline-color': '#0A1F2C',
          },
        });
      }
    });

    return () => map.remove();
  }, [wmsUrl, layer, geojsonUrl, center, zoom]);

  return (
    <div
      ref={ref}
      className="h-[420px] w-full rounded-card border border-black/10"
    />
  );
}
