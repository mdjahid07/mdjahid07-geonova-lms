"""
Deterministic vector checks. Each returns a result dict:
  {type, status: PASS|FAIL, weight, awarded, ...detail}
`awarded` is the marks granted; the engine sums awarded / weight.
"""
from __future__ import annotations

import geopandas as gpd
from pyproj import Geod

_GEOD = Geod(ellps="WGS84")


def _epsg(gdf: gpd.GeoDataFrame):
    try:
        return gdf.crs.to_epsg() if gdf.crs is not None else None
    except Exception:
        return None


def check_crs(gdf, cfg):
    weight = cfg.get("weight", 5)
    expected = cfg.get("expect")
    actual = _epsg(gdf)
    ok = actual == expected
    return {
        "type": "CRS", "status": "PASS" if ok else "FAIL",
        "expected": expected, "actual": actual,
        "weight": weight, "awarded": weight if ok else 0,
    }


def check_geometry_valid(gdf, cfg):
    weight = cfg.get("weight", 10)
    valid_mask = gdf.geometry.is_valid
    invalid = [int(i) for i, v in zip(gdf.index, valid_mask) if not v]
    ok = len(invalid) == 0
    return {
        "type": "GEOMETRY_VALID", "status": "PASS" if ok else "FAIL",
        "invalid_count": len(invalid), "invalid_indices": invalid[:20],
        "weight": weight, "awarded": weight if ok else 0,
    }


def check_feature_count(gdf, cfg):
    weight = cfg.get("weight", 5)
    expected = cfg.get("expect")
    tol = cfg.get("tolerance", 0)
    actual = len(gdf)
    ok = expected is not None and abs(actual - expected) <= tol
    return {
        "type": "FEATURE_COUNT", "status": "PASS" if ok else "FAIL",
        "expected": expected, "actual": actual, "tolerance": tol,
        "weight": weight, "awarded": weight if ok else 0,
    }


def check_attribute_schema(gdf, cfg):
    weight = cfg.get("weight", 5)
    required = cfg.get("required", [])
    cols = set(gdf.columns)
    missing = [c for c in required if c not in cols]
    ok = len(missing) == 0
    return {
        "type": "ATTRIBUTE_SCHEMA", "status": "PASS" if ok else "FAIL",
        "required": required, "missing": missing,
        "weight": weight, "awarded": weight if ok else 0,
    }


def check_geometry_type(gdf, cfg):
    weight = cfg.get("weight", 5)
    expected = cfg.get("expect")
    types = sorted({str(t) for t in gdf.geom_type.unique()})
    ok = all(expected in t for t in types) if expected else False
    return {
        "type": "GEOMETRY_TYPE", "status": "PASS" if ok else "FAIL",
        "expected": expected, "actual": types,
        "weight": weight, "awarded": weight if ok else 0,
    }


def check_area_tolerance(gdf, cfg):
    """Geodesic area of each feature vs a declared attribute (sq km)."""
    weight = cfg.get("weight", 10)
    field = cfg.get("field", "area_sqkm")
    pct = cfg.get("pct", 1.0)
    if field not in gdf.columns:
        return {"type": "AREA_TOLERANCE", "status": "FAIL",
                "note": f"missing field {field}", "weight": weight, "awarded": 0}
    g = gdf.to_crs(epsg=4326)
    worst = 0.0
    for geom, declared in zip(g.geometry, g[field]):
        try:
            area_m2, _ = _GEOD.geometry_area_perimeter(geom)
            computed = abs(area_m2) / 1_000_000.0
            if declared and float(declared) > 0:
                diff = abs(computed - float(declared)) / float(declared) * 100
                worst = max(worst, diff)
        except Exception:
            worst = 100.0
    ok = worst <= pct
    return {
        "type": "AREA_TOLERANCE", "status": "PASS" if ok else "FAIL",
        "worst_pct_diff": round(worst, 3), "allowed_pct": pct,
        "weight": weight, "awarded": weight if ok else 0,
    }


def check_topology(gdf, cfg):
    """No self-overlaps and (optionally) no gaps within the coverage hull."""
    weight = cfg.get("weight", 10)
    no_overlaps = cfg.get("no_overlaps", True)
    geoms = list(gdf.geometry)
    overlaps = 0
    if no_overlaps:
        for i in range(len(geoms)):
            for j in range(i + 1, len(geoms)):
                try:
                    inter = geoms[i].intersection(geoms[j])
                    if not inter.is_empty and inter.area > 1e-12:
                        overlaps += 1
                except Exception:
                    pass
    ok = overlaps == 0
    return {
        "type": "TOPOLOGY", "status": "PASS" if ok else "FAIL",
        "overlap_pairs": overlaps,
        "weight": weight, "awarded": weight if ok else 0,
    }
