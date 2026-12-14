"""Raster extraction: bands, pixel size, extent (reprojected to 4326)."""
import rasterio
from rasterio.warp import transform_bounds


def extract(path: str) -> dict:
    with rasterio.open(path) as src:
        epsg = src.crs.to_epsg() if src.crs else None
        bounds = src.bounds
        if src.crs and epsg != 4326:
            minx, miny, maxx, maxy = transform_bounds(
                src.crs, "EPSG:4326", *bounds, densify_pts=21
            )
        else:
            minx, miny, maxx, maxy = bounds.left, bounds.bottom, bounds.right, bounds.top
        pixel_size = float(abs(src.transform.a))
        return {
            "epsg": epsg or 4326,
            "bands": src.count,
            "pixel_size": pixel_size,
            "bbox": [float(minx), float(miny), float(maxx), float(maxy)],
        }
