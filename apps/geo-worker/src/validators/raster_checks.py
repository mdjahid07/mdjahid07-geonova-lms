"""Raster checks: band statistics (e.g. NDVI mean range) and grid alignment."""
from __future__ import annotations

import numpy as np
import rasterio


def check_raster_stats(path, cfg):
    weight = cfg.get("weight", 15)
    band = cfg.get("band", 1)
    mean_cfg = cfg.get("mean", {})
    with rasterio.open(path) as src:
        arr = src.read(band, masked=True)
        mean = float(np.ma.masked_invalid(arr).mean())
    lo = mean_cfg.get("min", float("-inf"))
    hi = mean_cfg.get("max", float("inf"))
    ok = lo <= mean <= hi
    return {
        "type": "RASTER_STATS", "status": "PASS" if ok else "FAIL",
        "band": band, "mean": round(mean, 4), "expected_range": [lo, hi],
        "weight": weight, "awarded": weight if ok else 0,
    }


def check_raster_align(path, ref_path, cfg):
    weight = cfg.get("weight", 10)
    tol_px = cfg.get("tolerance_px", 0.5)
    with rasterio.open(path) as a, rasterio.open(ref_path) as b:
        same_shape = a.shape == b.shape
        # Compare affine transforms component-wise within pixel tolerance.
        ta, tb = a.transform, b.transform
        px = abs(ta.a)
        aligned = same_shape and all(
            abs(x - y) <= tol_px * px for x, y in zip(ta[:6], tb[:6])
        )
    return {
        "type": "RASTER_ALIGN", "status": "PASS" if aligned else "FAIL",
        "same_shape": same_shape, "weight": weight,
        "awarded": weight if aligned else 0,
    }
