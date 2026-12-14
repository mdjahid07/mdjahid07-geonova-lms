# GeoNova LMS

Geospatial learning platform for GeoNova Analytics LLP · [geonovaanalytics@gmail.com](mailto:geonovaanalytics@gmail.com)

This repository contains the application and deployment files for the supplied Phase 1–11 MVP. The site requires a running server. GitHub Pages cannot run the API, workers or database.

## Start on Windows

1. Install Docker Desktop with Linux containers and Python 3. Start Docker Desktop.
2. Download this repository with **Code → Download ZIP** and extract the folder. Keep it on a private local drive.
3. Double-click **Start-GeoNova.cmd**. The first build downloads images and dependencies. Wait for the browser to open [localhost:3000](http://localhost:3000).
4. For the administrator, use **Log in** with the email and initial password from **SEED_ADMIN_EMAIL** and **SEED_ADMIN_PASSWORD** in the generated local file named **.env**. The default administrator email is geonovaanalytics@gmail.com. The password is generated separately for each new installation. Keep this file private and backed up. Changing it after initialization does not reset an existing password.
5. Use **Stop-GeoNova.cmd** to stop services without deleting courses or accounts.

## Linux or manual installation

Use Docker Engine with Compose v2 and Python 3. Run these commands in the project root.

```sh
python3 setup.py
docker compose config --quiet
docker compose build api geo-worker
docker compose up -d
docker compose ps
curl -fsS http://localhost:3000/api/health
```

Run setup.py once. If startup fails, inspect `docker compose logs --tail 100 api web geo-worker`. Rebuild with the two build and up commands after updating the code. Keep the same Compose project and .env. Back up PostgreSQL, MinIO, GeoServer and JWT key volumes before upgrades. The migrations here target a fresh installation. Review checksums before applying to an older phase database. Never run a volume-deleting reset on an installation with real data.

## First session

- As administrator, open **Studio**, create a free course, add a module and article, submit it for review and publish it. Allow up to one minute for the catalog to refresh. Studio also supports written assignments, single-question quizzes, grading and account search. Review the sample paid course before offering it. It starts in draft in the production setup.
- In another browser profile, register a student. Open **Courses → Introduction to GIS → Enroll free**. Complete the two activities, then open **Dashboard → My certificates**. The verification link is public to anyone with its number and contains the learner name, course and grade.
- Publish only licensed, non-sensitive public GeoJSON through **Datasets**. Instructors can configure more advanced grading and exam features through the API. Run the development API with NODE_ENV=development to inspect Swagger at /docs. Do not expose that development instance publicly.

## Phase coverage

| Phase | Implemented scope |
| --- | --- |
| 1 | Account registration, sign-in, session rotation, role permissions and profiles |
| 2 | Catalog, course and module authoring, lesson content, review and publication |
| 3 | Free enrollment, access checks, progress and signed video integration |
| 4 | Dataset uploads, PostGIS extraction, GeoServer integration, map preview and downloads |
| 5 | Orders, coupons, payment callbacks, invoices and refund APIs |
| 6 | Student dashboard, classroom, study sessions and progress |
| 7 | Assignments, submissions, teacher queue and manual grading |
| 8 | Python GIS checks, scoring and spatial comparison |
| 9 | Banks, timed exams, answer saving and automatic grading |
| 10 | Certificate issuance, public verification, revocation and proctor-event APIs |
| 11 | Next.js website, shared contracts, browser tests and deployment configuration |

## Public deployment

The default installation binds web and storage to localhost. For internet use, provision a Linux server with persistent disks. Point two DNS names to it and use a TLS reverse proxy. Route the LMS hostname to 127.0.0.1 port 3000 and the file hostname to 127.0.0.1 port 9000. Preserve the original storage Host header, query string and upload body. Set APP_URL and S3_ENDPOINT to the corresponding HTTPS origins in .env and recreate services. Keep database, Redis, GeoServer admin and storage console ports private. The worker uses private service addresses. Only publish a GeoServer browser endpoint after configuring suitable layer permissions.

Before accepting real users, configure backups and restore tests, rate limits, trusted client IP forwarding, dependency review, upload isolation and malware scanning. Review payment settings and tax configuration with the business. Configure RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET privately before sales. Use /api/v1/payments/razorpay/webhook for signed callbacks. Test payment, enrollment, refund and reconciliation in a gateway sandbox. Stripe support is API-side. No gateway, Google OAuth, video CDN or mail account is connected by default. SMTP_FROM identifies the sender only.

## Verification and limits

Local checks exercised PostgreSQL/PostGIS migrations, Redis, the API, the Next.js production build, and Chromium learner and administrator workflows. The API suite has 36 integration tests and 9 grading unit tests. Three Python tests cover GIS grading and safe script handling. For repeat browser checks use a disposable test database, the initial administrator environment variables, Playwright and Chromium with infra/scripts/browser-test.py. Run infra/scripts/check-assessment.py with Python requests to exercise a quiz and manual grading. Both scripts create test records.

The Compose specification was validated, but the full container assembly, Windows launcher, live provider calls, storage and GeoServer integration, load and recovery still need deployment testing. SCRIPT_OUTPUT requires manual review until an isolated runner is provided. Certificate verification is online within the running application. Automatic PDF delivery and outbound notification delivery are not implemented. Some advanced controls are available only through APIs. Later roadmap phases 12–20 are outside the supplied snapshots.
