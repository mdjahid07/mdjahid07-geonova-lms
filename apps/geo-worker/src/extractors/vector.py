"""Vector extraction: CRS, extent, feature count, attribute schema; load to PostGIS."""
import geopandas as gpd

from ..config import config
from ..db import engine, table_name


def extract_and_load(dataset_id: str, path: str) -> dict:
    # GDAL/OGR reads SHP(.zip), GPKG, GeoJSON, KML, TAB, ... via geopandas/fiona.
    gdf = gpd.read_file(path)

    src_epsg = None
    if gdf.crs is not None:
        try:
            src_epsg = gdf.crs.to_epsg()
        except Exception:
            src_epsg = None

    # Store canonically in EPSG:4326 (SRID of every spatial column in the schema).
    if gdf.crs is not None and src_epsg != 4326:
        gdf = gdf.to_crs(epsg=4326)
    elif gdf.crs is None:
        gdf = gdf.set_crs(epsg=4326, allow_override=True)

    minx, miny, maxx, maxy = [float(v) for v in gdf.total_bounds]

    attribute_schema = [
        {"name": col, "type": str(gdf[col].dtype)}
        for col in gdf.columns
        if col != gdf.geometry.name
    ]

    # Normalize geometry column name to `geom` for the published layer.
    gdf = gdf.rename_geometry("geom")
    table = table_name(dataset_id)
    gdf.to_postgis(
        table, engine, schema=config.DB_SCHEMA, if_exists="replace", index=False
    )

    return {
        "epsg": src_epsg or 4326,
        "feature_count": int(len(gdf)),
        "attribute_schema": attribute_schema,
        "bbox": [minx, miny, maxx, maxy],
    }
