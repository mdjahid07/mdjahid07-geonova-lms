"""
GeoNova geo-worker — consumes the `gis-extract` BullMQ queue.

Per job it: downloads the uploaded file from the quarantine bucket, (optionally)
virus-scans it, extracts geospatial metadata, loads vector geometry into a
per-dataset PostGIS table, promotes the file to the serving bucket, and calls
the API's internal /ready endpoint so the layer is published and the dataset
flips to READY. All parsing runs here — never in the API request path.
"""
import asyncio
import os
import subprocess
import tempfile

import requests
from bullmq import Worker

import geopandas as gpd

from .config import config
from .db import (
    get_dataset_storage,
    set_status,
    update_raster_metadata,
    update_vector_metadata,
)
from .extractors import raster as raster_extractor
from .extractors import vector as vector_extractor
from .grading import engine as grading_engine
from .rendering.diff_map import render_diff
from .storage import download, promote, upload_bytes

VECTOR_KINDS = {"VECTOR"}
RASTER_KINDS = {"RASTER"}


def clamscan(path: str) -> None:
    """Optional ClamAV scan (spec 13.7). No-op unless CLAMAV_ENABLED."""
    if not config.CLAMAV_ENABLED:
        return
    result = subprocess.run(["clamdscan", "--no-summary", path], capture_output=True)
    if result.returncode != 0:
        raise ValueError(f"ClamAV rejected the upload: {result.stdout.decode()[:200]}")


def notify_ready(dataset_id: str) -> None:
    resp = requests.post(
        f"{config.API_URL}/v1/internal/datasets/{dataset_id}/ready",
        headers={"X-Internal-Key": config.INTERNAL_API_KEY},
        json={},
        timeout=30,
    )
    resp.raise_for_status()


async def process(job, job_token):
    data = job.data
    dataset_id = data.get("datasetId") or data["dataset_id"]
    bucket = data["bucket"]
    key = data["key"]
    kind = data["kind"]
    serving_bucket = data.get("servingBucket") or data.get("serving_bucket", config.S3_BUCKET_DATASETS)

    print(f"[gis-extract] dataset={dataset_id} kind={kind} key={key}")
    suffix = os.path.splitext(key)[1] or ".dat"
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=True) as tmp:
        try:
            set_status(dataset_id, "SCANNING")
            download(bucket, key, tmp.name)
            clamscan(tmp.name)

            set_status(dataset_id, "EXTRACTING")
            if kind in VECTOR_KINDS:
                meta = vector_extractor.extract_and_load(dataset_id, tmp.name)
                update_vector_metadata(dataset_id, meta)
            elif kind in RASTER_KINDS:
                meta = raster_extractor.extract(tmp.name)
                update_raster_metadata(dataset_id, meta)
            else:
                # SCRIPT / PROJECT_FILE / TABULAR: no geospatial extraction needed.
                pass

            promote(bucket, key, serving_bucket)
            notify_ready(dataset_id)
            print(f"[gis-extract] dataset={dataset_id} READY")
            return {"ok": True}
        except Exception as exc:  # noqa: BLE001
            print(f"[gis-extract] dataset={dataset_id} FAILED: {exc}")
            set_status(dataset_id, "FAILED")
            raise


# ---------------------------------------------------------------------------
# gis-grade: the GIS auto-grading engine (Phase 8)
# ---------------------------------------------------------------------------
def notify_auto_graded(submission_id: str, auto_score: float, auto_report: dict) -> None:
    resp = requests.post(
        f"{config.API_URL}/v1/internal/submissions/{submission_id}/auto-graded",
        headers={"X-Internal-Key": config.INTERNAL_API_KEY},
        json={"autoScore": auto_score, "autoReport": auto_report},
        timeout=30,
    )
    resp.raise_for_status()


async def process_grade(job, job_token):
    data = job.data
    submission_id = data["submissionId"]
    cfg = data.get("autogradeConfig") or {}
    files_meta = data.get("files", [])
    bucket = data["bucket"]
    answer_key_id = data.get("answerKeyDatasetId")

    print(f"[gis-grade] submission={submission_id} checks={len(cfg.get('checks', []))}")
    tmpdir = tempfile.mkdtemp(prefix="grade_")
    role_paths: dict[str, str] = {}
    answer_path = None
    try:
        # Download each learner file by role.
        for f in files_meta:
            role = f["role"]
            if not role.isidentifier(): raise ValueError("Invalid upload role")
            key = f["key"]
            dest = os.path.join(tmpdir, f"{role}_{os.path.basename(key)}")
            download(bucket, key, dest)
            role_paths[role] = dest

        # Download the answer-key dataset (for IoU / Hausdorff).
        if answer_key_id:
            ak = get_dataset_storage(answer_key_id)
            if ak:
                answer_path = os.path.join(tmpdir, f"answer_{os.path.basename(ak['key'])}")
                download(ak["bucket"], ak["key"], answer_path)

        report = grading_engine.run(cfg, role_paths, answer_path)

        # Render + upload the visual diff map when there's an answer key.
        learner_vec = report.pop("_learner_vec", None)
        answer_vec = report.pop("_answer_vec", None)
        wants_diff = report.pop("_wants_diff", False)
        if wants_diff and learner_vec is not None and answer_vec is not None:
            try:
                png = render_diff(learner_vec, answer_vec)
                key = f"submissions/{submission_id}/auto/iou_diff.png"
                upload_bytes(config.S3_BUCKET_SUBMISSIONS, key, png, "image/png")
                report["artifacts"]["diff_map_png_s3"] = key
            except Exception as exc:  # noqa: BLE001
                print(f"[gis-grade] diff-map render failed: {exc}")

        notify_auto_graded(submission_id, report["score"], report)
        print(f"[gis-grade] submission={submission_id} score={report['score']}/{report['max']}")
        return {"ok": True, "score": report["score"]}
    finally:
        try:
            for p in list(role_paths.values()) + ([answer_path] if answer_path else []):
                if p and os.path.exists(p):
                    os.remove(p)
            os.rmdir(tmpdir)
        except Exception:
            pass


def redis_opts() -> dict:
    from urllib.parse import urlparse

    u = urlparse(config.REDIS_URL)
    return {"host": u.hostname or "localhost", "port": u.port or 6379, "password": u.password}


async def main():
    conn = redis_opts()
    extract_worker = Worker("gis-extract", process, {"connection": conn})
    grade_worker = Worker("gis-grade", process_grade, {"connection": conn})
    print("geo-worker listening on queues: gis-extract, gis-grade")
    # Keep the process alive; both workers process in the background.
    while True:
        await asyncio.sleep(3600)


if __name__ == "__main__":
    asyncio.run(main())
