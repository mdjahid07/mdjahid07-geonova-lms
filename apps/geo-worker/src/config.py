"""Environment configuration for the GeoNova geo-worker."""
import os


def _b(name: str, default: str = "false") -> bool:
    return os.getenv(name, default).lower() in ("1", "true", "yes")


class Config:
    REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379")

    DATABASE_URL = os.getenv(
        "DATABASE_URL", "postgresql://geonova:geonova@localhost:5432/geonova"
    )
    # SQLAlchemy needs the psycopg3 driver prefix.
    SQLALCHEMY_URL = DATABASE_URL.replace(
        "postgresql://", "postgresql+psycopg://"
    ).split("?")[0]
    DB_SCHEMA = "lms"

    S3_ENDPOINT = os.getenv("S3_ENDPOINT", "http://localhost:9000")
    S3_REGION = os.getenv("S3_REGION", "ap-south-1")
    S3_ACCESS_KEY = os.getenv("S3_ACCESS_KEY", "geonova")
    S3_SECRET_KEY = os.getenv("S3_SECRET_KEY", "geonova-secret")
    S3_BUCKET_DATASETS = os.getenv("S3_BUCKET_DATASETS", "geonova-datasets")
    S3_BUCKET_SUBMISSIONS = os.getenv("S3_BUCKET_SUBMISSIONS", "geonova-submissions")

    # Equal-area CRS for area/IoU computation over India (spec 1.3).
    EQUAL_AREA_EPSG = int(os.getenv("EQUAL_AREA_EPSG", "7755"))

    API_URL = os.getenv("API_URL", "http://localhost:4000")
    INTERNAL_API_KEY = os.getenv("INTERNAL_API_KEY", "changeme-internal-key")

    # sandbox limits (spec 13.7)
    MAX_FILE_BYTES = int(os.getenv("DATASET_MAX_FILE_BYTES", str(500 * 1024 * 1024)))
    JOB_TIMEOUT_SEC = int(os.getenv("GEO_JOB_TIMEOUT_SEC", "120"))
    CLAMAV_ENABLED = _b("CLAMAV_ENABLED", "false")


config = Config()
