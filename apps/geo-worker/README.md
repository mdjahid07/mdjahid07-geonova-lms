# GIS worker

The Python service consumes gis-extract and gis-grade jobs from Redis. It requires PostGIS, private S3-compatible buckets and API callbacks. Set the same INTERNAL_API_KEY on the API and worker. The root Compose file supplies these settings.

Run python -m unittest -v from this directory after installing requirements.txt. Test coverage includes geometry validation, spatial comparisons and missing inputs.

Uploaded Python files receive static analysis only. SCRIPT_OUTPUT needs manual review. Before accepting public uploads, configure malware scanning, network isolation, storage quotas and retention. Do not treat the development container as a sandbox.
