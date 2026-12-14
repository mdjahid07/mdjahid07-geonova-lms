"""
Spatial accuracy checks against an answer key — the strongest signal in the
engine (and, with per-learner AOI seeding, the anti-cheating mechanism, spec 13.5).
"""
from __future__ import annotations

from shapely.ops import unary_union

from ..config import config


def _equal_area(gdf):
    return gdf.to_crs(epsg=config.EQUAL_AREA_EPSG)


def check_iou(learner, answer, cfg):
    """
    Intersection-over-union of the learner geometry vs the answer key.
    Marks scale linearly from `min` (threshold) → 1.0 for partial credit.
    """
    weight = cfg.get("weight", 30)
    min_iou = cfg.get("min", 0.95)

    lu = unary_union(list(_equal_area(learner).geometry))
    au = unary_union(list(_equal_area(answer).geometry))
    inter = lu.intersection(au).area
    union = lu.union(au).area
    iou = (inter / union) if union > 0 else 0.0

    if iou >= min_iou:
        # Linear partial credit above the threshold.
        span = max(1e-9, 1.0 - min_iou)
        awarded = round(weight * min(1.0, (iou - min_iou) / span * 0.5 + 0.5), 2)
        status = "PASS"
    else:
        awarded = 0
        status = "FAIL"
    return {
        "type": "IOU", "status": status, "min": min_iou,
        "actual": round(iou, 4), "weight": weight, "awarded": awarded,
        "note": f"{round(iou,3)} IoU → {awarded}/{weight}",
    }


def check_hausdorff(learner, answer, cfg):
    """Boundary accuracy for digitization tasks (max Hausdorff distance, metres)."""
    weight = cfg.get("weight", 10)
    max_m = cfg.get("max_m", 25)
    lu = unary_union(list(_equal_area(learner).geometry))
    au = unary_union(list(_equal_area(answer).geometry))
    try:
        dist = lu.hausdorff_distance(au)
    except Exception:
        dist = float("inf")
    ok = dist <= max_m
    return {
        "type": "HAUSDORFF", "status": "PASS" if ok else "FAIL",
        "max_m": max_m, "actual_m": round(dist, 2) if dist != float("inf") else None,
        "weight": weight, "awarded": weight if ok else 0,
    }
