# geo-worker — the GIS brain

Python + GDAL worker. Consumes BullMQ queues produced by the API:

- **`gis-extract`** (Phase 4): on dataset upload, extracts CRS / extent /
  feature count / attribute schema (vector) or bands / pixel size (raster),
  loads vector geometry into `lms.ds_<id>` in PostGIS, promotes the file from
  the quarantine bucket to the serving bucket, and calls the API's internal
  `/ready` endpoint so the layer is published on GeoServer.
- **`gis-grade`** (Phase 8): the auto-grading engine. Downloads the learner's
  submission files + the answer-key dataset, runs the configured check library,
  produces a weighted score + per-check `auto_report`, renders a **visual diff
  map** (learner blue, answer key red, symmetric difference hatched), and calls
  the API's internal `/auto-graded` endpoint.

  **Check library** (`src/validators/`, driven by `assignments.autograde_config`):
  CRS, GEOMETRY_VALID, FEATURE_COUNT, ATTRIBUTE_SCHEMA, GEOMETRY_TYPE,
  AREA_TOLERANCE (geodesic), TOPOLOGY (overlaps), IOU + HAUSDORFF (vs answer key,
  computed in equal-area EPSG:7755), RASTER_STATS, RASTER_ALIGN, NO_HARDCODE
  (AST scan), SCRIPT_OUTPUT (sandboxed stdout hash). Each check returns
  `{status, weight, awarded, ...}`; the engine sums `awarded`. IoU gives linear
  partial credit above its threshold. A broken check fails closed — it never
  crashes the grading run.

  Per-learner AOI seeding (spec 13.5) makes IoU the anti-cheating mechanism: a
  copied output geometry fails against a slightly different answer key.

## Security (spec 13.7)

Every uploaded file is treated as hostile: size cap, magic-byte handling by
GDAL, optional ClamAV scan, non-root user, hard job timeout. In production the
container runs network-isolated (egress only to Redis, Postgres, S3, and the
API) with CPU/RAM caps and a read-only root FS.

## Local run

```bash
cd apps/geo-worker
pip install -r requirements.txt          # or use the Dockerfile
REDIS_URL=redis://localhost:6379 \
DATABASE_URL=postgresql://geonova:geonova@localhost:5432/geonova \
S3_ENDPOINT=http://localhost:9000 \
python -m src.main
```

Compose runs it automatically (`geo-worker` service).
