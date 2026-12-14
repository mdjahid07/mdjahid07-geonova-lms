"""
GIS auto-grading engine. Runs the configured check library against a learner's
submission files, produces a weighted score + per-check report, and renders a
visual diff map when an IoU/answer-key check is present.

Input:
  autograde_config: {"checks": [{type, weight, ...}, ...]}
  files: {role: local_path}  (OUTPUT_VECTOR, OUTPUT_RASTER, SCRIPT, ...)
  answer_gdf: GeoDataFrame | None  (loaded from answer_key_dataset)
Output:
  {score, max, passed, checks[], artifacts{}, runtime_ms}
"""
from __future__ import annotations

import time

import geopandas as gpd

from ..validators import vector_checks as vc
from ..validators import iou as iou_checks
from ..validators import raster_checks as rc
from ..validators import script_checks as sc

VECTOR_TYPES = {
    "CRS", "GEOMETRY_VALID", "FEATURE_COUNT", "ATTRIBUTE_SCHEMA",
    "GEOMETRY_TYPE", "AREA_TOLERANCE", "TOPOLOGY",
}
ANSWER_KEY_TYPES = {"IOU", "HAUSDORFF"}
RASTER_TYPES = {"RASTER_STATS", "RASTER_ALIGN"}
SCRIPT_TYPES = {"NO_HARDCODE", "SCRIPT_OUTPUT"}


def _load_vector(path):
    return gpd.read_file(path)


def run(autograde_config: dict, files: dict, answer_path: str | None):
    start = time.time()
    checks_cfg = autograde_config.get("checks", [])

    learner_vec = None
    if "OUTPUT_VECTOR" in files:
        try:
            learner_vec = _load_vector(files["OUTPUT_VECTOR"])
        except Exception:
            learner_vec = None
    answer_vec = None
    if answer_path:
        try:
            answer_vec = _load_vector(answer_path)
        except Exception:
            answer_vec = None

    results = []
    for cfg in checks_cfg:
        t = cfg.get("type")
        try:
            r = _run_one(t, cfg, files, learner_vec, answer_vec)
        except Exception as exc:  # a broken check fails closed, never crashes grading
            r = {"type": t, "status": "FAIL", "note": f"error: {exc}",
                 "weight": cfg.get("weight", 0), "awarded": 0}
        if r:
            results.append(r)

    max_score = sum(r.get("weight", 0) for r in results)
    score = round(sum(r.get("awarded", 0) for r in results), 2)
    # "passed" = every non-partial check passed and score ≥ 50% of max.
    passed = bool(results) and all(r.get("status") == "PASS" for r in results) and (
        max_score == 0 or score >= max_score * 0.5
    )

    report = {
        "score": score,
        "max": max_score,
        "passed": passed,
        "checks": results,
        "artifacts": {},
        "runtime_ms": int((time.time() - start) * 1000),
    }
    # Attach the loaded frames so the worker can render the diff map.
    report["_learner_vec"] = learner_vec
    report["_answer_vec"] = answer_vec
    report["_wants_diff"] = any(c.get("type") in ANSWER_KEY_TYPES for c in checks_cfg)
    return report


def _run_one(t, cfg, files, learner_vec, answer_vec):
    if t in VECTOR_TYPES:
        if learner_vec is None:
            return {"type": t, "status": "FAIL", "note": "no vector output",
                    "weight": cfg.get("weight", 0), "awarded": 0}
        return {
            "CRS": vc.check_crs,
            "GEOMETRY_VALID": vc.check_geometry_valid,
            "FEATURE_COUNT": vc.check_feature_count,
            "ATTRIBUTE_SCHEMA": vc.check_attribute_schema,
            "GEOMETRY_TYPE": vc.check_geometry_type,
            "AREA_TOLERANCE": vc.check_area_tolerance,
            "TOPOLOGY": vc.check_topology,
        }[t](learner_vec, cfg)

    if t in ANSWER_KEY_TYPES:
        if learner_vec is None or answer_vec is None:
            return {"type": t, "status": "FAIL", "note": "missing vector/answer key",
                    "weight": cfg.get("weight", 0), "awarded": 0}
        return (iou_checks.check_iou if t == "IOU" else iou_checks.check_hausdorff)(
            learner_vec, answer_vec, cfg
        )

    if t == "RASTER_STATS":
        return rc.check_raster_stats(files["OUTPUT_RASTER"], cfg)
    if t == "RASTER_ALIGN":
        return rc.check_raster_align(files["OUTPUT_RASTER"], files.get("REF_RASTER"), cfg)

    if t == "NO_HARDCODE":
        return sc.check_no_hardcode(files.get("SCRIPT"), cfg)
    if t == "SCRIPT_OUTPUT":
        return sc.check_script_output(files.get("SCRIPT"), cfg)

    return {"type": t, "status": "FAIL", "note": "unknown check type",
            "weight": cfg.get("weight", 0), "awarded": 0}
