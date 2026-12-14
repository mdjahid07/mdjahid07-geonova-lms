"""Database access for the geo-worker (SQLAlchemy engine + metadata writes)."""
import json
from sqlalchemy import create_engine, text

from .config import config

engine = create_engine(config.SQLALCHEMY_URL, pool_pre_ping=True)


def table_name(dataset_id: str) -> str:
    """Per-dataset PostGIS geometry table, e.g. ds_0189abcd... (hyphens stripped)."""
    return "ds_" + dataset_id.replace("-", "")


def update_vector_metadata(dataset_id: str, meta: dict) -> None:
    """Writes extracted vector metadata + extent polygon (from a bbox) to the row."""
    minx, miny, maxx, maxy = meta["bbox"]
    with engine.begin() as conn:
        conn.execute(
            text(
                """
                UPDATE lms.datasets SET
                    epsg = :epsg,
                    feature_count = :fcount,
                    attribute_schema = CAST(:schema AS jsonb),
                    extent = ST_MakeEnvelope(:minx, :miny, :maxx, :maxy, 4326),
                    updated_at = now()
                WHERE id = CAST(:id AS uuid)
                """
            ),
            {
                "epsg": meta["epsg"],
                "fcount": meta["feature_count"],
                "schema": json.dumps(meta["attribute_schema"]),
                "minx": minx, "miny": miny, "maxx": maxx, "maxy": maxy,
                "id": dataset_id,
            },
        )


def update_raster_metadata(dataset_id: str, meta: dict) -> None:
    minx, miny, maxx, maxy = meta["bbox"]
    with engine.begin() as conn:
        conn.execute(
            text(
                """
                UPDATE lms.datasets SET
                    epsg = :epsg,
                    raster_bands = :bands,
                    pixel_size = :pixel,
                    extent = ST_MakeEnvelope(:minx, :miny, :maxx, :maxy, 4326),
                    updated_at = now()
                WHERE id = CAST(:id AS uuid)
                """
            ),
            {
                "epsg": meta["epsg"], "bands": meta["bands"], "pixel": meta["pixel_size"],
                "minx": minx, "miny": miny, "maxx": maxx, "maxy": maxy, "id": dataset_id,
            },
        )


def get_dataset_storage(dataset_id: str) -> dict | None:
    """Returns {bucket, key, format, kind} for a dataset (used for answer keys)."""
    with engine.begin() as conn:
        row = conn.execute(
            text(
                "SELECT s3_bucket, s3_key, format, kind FROM lms.datasets "
                "WHERE id = CAST(:id AS uuid)"
            ),
            {"id": dataset_id},
        ).fetchone()
    if not row:
        return None
    return {"bucket": row[0], "key": row[1], "format": row[2], "kind": row[3]}


def set_status(dataset_id: str, status: str) -> None:
    with engine.begin() as conn:
        conn.execute(
            text("UPDATE lms.datasets SET status = :s, updated_at = now() WHERE id = CAST(:id AS uuid)"),
            {"s": status, "id": dataset_id},
        )
