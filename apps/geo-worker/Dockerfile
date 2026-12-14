# GDAL-based image for the GIS brain. osgeo/gdal ships GDAL + PROJ + GEOS.
FROM ghcr.io/osgeo/gdal:ubuntu-small-3.9.2

RUN apt-get update && apt-get install -y --no-install-recommends \
      python3-pip python3-venv && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY apps/geo-worker/requirements.txt ./requirements.txt
RUN pip3 install --no-cache-dir --break-system-packages -r requirements.txt

COPY apps/geo-worker/src ./src

# Run as a non-root user with a read-only-friendly layout (spec 13.7).
RUN useradd -m worker && chown -R worker:worker /app
USER worker

CMD ["python3", "-m", "src.main"]
