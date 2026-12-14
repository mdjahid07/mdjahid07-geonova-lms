# GeoNova Analytics LLP · Institute

This directory is an independent Django deployment of the supplied v3 site. It does not change the older monorepo LMS, import its data or share its accounts. Use **this directory**, its Compose project and its own database. Do not run the repository-root Windows launcher for this site. No production credentials or live customer records are included.

## Run locally

Use Python 3.12 in a new virtual environment. On Windows activate with .venv\Scripts\activate after creating it.

```sh
python -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
python manage.py migrate
python manage.py seed
python manage.py createsuperuser
python manage.py runserver
```

Open http://localhost:8000/ and http://localhost:8000/admin/. For local email, run `python manage.py deliver` in a second activated terminal after registration or a reset. It prints queued mail to that terminal. Keep links private. Local development uses SQLite, console mail and basic PDF screening. Never expose the development server. To exercise the full classroom locally, set a course fee to zero **before** applying, enable Accepting, then approve the application in Admin. No payment is fabricated.

## Website and staff

- The seed command initializes an empty catalog with the eight supplied courses and INR prices. Confirm prices, mode, duration, syllabi and rights to the supplied branding. Toggle Accepting for each confirmed intake. Closing applications does not revoke existing access. No 2025 notices, old dates, fake statistics, affiliations, placement claims or client work are published. Populate Notices, Projects and Careers in Website content. The newest published Home entry controls the headline and introduction. Content is plain text. Dates are interpreted in India time. Project coordinates are optional, public WGS 84 points, never private client sites.
- Superusers manage accounts and courses at /admin/. Keep superuser access limited. Assign the Instructors group to a verified account without staff rights, then select it in that course's Teachers. Removing the group blocks instructor routes. For admissions officers use staff accounts with view/change Application and view Enquiry permissions. Grant only required model permissions. User/group management can convey privileged access. Deactivate accounts to suspend sign-in. Keep password resets attached to controlled email addresses.
- Registration and password recovery use one-hour links. Applications are unique per student and course. Admission documents are optional. Staff review applications and update status and feedback. Fees are frozen at application. The dashboard shows references, student IDs, invoices and receipts. Reuse an application to reconsider a decision. The fee invoice is a printable statement, not a GST tax invoice. Confirm registered address, GST status, refund policy, contract terms, retention and privacy copy before trading.
- Assigned instructors create, order and publish lessons, assignments and written examinations via Dashboard. Use externally hosted HTTPS MP4 and resource URLs, including transcripts in the instructions. Restrict hosting separately for confidential material. The portal controls access to lesson pages but cannot prevent forwarding an external URL. Each assessment accepts one text or PDF submission before its optional deadline. Instructors grade out of 100, provide feedback and record daily attendance. Completed lessons and grades of 50 or higher count toward completion. Issue certificates at 100%. Private-by-link verification is public to anyone with the URL. Use Admin to revoke. Freeze course titles and curricula once certificates are issued. Issue a new course for a new cohort. This release does not provide exam proctoring, automatic grading, video hosting or migration from the existing LMS.
- Use /reports/ for status counts, collected fees and enquiry backlog. Review payments in Applications and Payment events. Reports exclude full refunds. No arbitrary manual paid flag. Manage enquiries in Admin and reply through the business mailbox. Admission decisions, receipts, enrolment requests, verification, resets, grades and certificates use the database-backed email queue. Notices appear on the website and dashboard.
- Public HTTP endpoints include /api/v1/courses/, /api/v1/projects.geojson and /sitemap.xml. /api/v1/me/ requires a session. Browser write endpoints use CSRF and normal form encoding or multipart files. Only the signed webhook bypasses CSRF. See config/urls.py for routes, portal/models.py and portal/migrations/ for the full database schema. In production the public_project_points view contains Point geometries in SRID 4326 when PostGIS is installed before migration 0004. Admin, dashboard and classroom pages use server rendering.

## First production installation

Start with one Linux VM, persistent encrypted disks and Docker Compose v2. Allow memory for ClamAV signatures, PostGIS and workers. Expose only HTTPS/HTTP and tightly restricted administration access. Use a dedicated hostname pointing to this VM. Caddy terminates TLS. Do not expose Gunicorn or trust arbitrary forwarding headers. Put administrator access behind a VPN or identity-aware proxy with MFA before public launch. Use a separate staging installation and database first.

1. Copy this directory to /opt/geonova/releases/initial. From that directory run `umask 077; cp .env.example ../../.env; ln -s ../../.env .env`. Store secrets privately outside releases. Set DOMAIN to the hostname without protocol. Use independent `openssl rand -hex 40` outputs for SECRET_KEY, PGPASSWORD and DB_ADMIN_PASSWORD. Database initialization runs only on a fresh data volume. Rotate established database credentials inside PostgreSQL as well as in configuration.
2. For geonovaanalytics@gmail.com enable two-step verification and provision a Gmail app password if available. Store it in SMTP_PASSWORD without spaces. The worker uses STARTTLS on smtp.gmail.com port 587. Do not use the normal mailbox password. If the account cannot issue app passwords, an alternative authenticated mail provider requires configuration changes. Verify outbound SMTP and mail delivery in staging. Monitor failed deliveries with `docker compose logs mail`. After eight failures investigate queued rows and reset attempts through the Django shell only after resolving the fault. Keep queue access restricted as messages can contain active links.
3. Run the following in this directory. Do not enable admissions until the deployment and gateway checks below succeed.

```sh
docker compose config --quiet
docker compose up -d --build
docker compose ps -a
docker compose exec web python manage.py seed
docker compose exec web python manage.py createsuperuser
docker compose exec web python manage.py check --deploy
docker compose exec db psql -U postgres -d geonova -c 'SELECT PostGIS_Version(); SELECT count(*) FROM institute.public_project_points;'
```

The migrate job must exit successfully. Check web health and ClamAV readiness. The application refuses document uploads if scanning is unavailable. Validate a benign PDF under 5 MiB, browser registration, reset mail, approval, receipt, coursework and revocation. HTTPS is mandatory. HSTS is configured for the host only. Django warnings W005 and W021 remain until subdomain coverage and preload are explicitly appropriate. Set up alerting for web health, disk, backup age, failed mail, error rates and payment discrepancies. For horizontal scaling use shared private document storage, a managed PostGIS database, and a single backup schedule. Add indexing, pagination and capacity limits informed by load measurements.

## Razorpay

Sign into [Razorpay Dashboard](https://dashboard.razorpay.com/app/home). Begin in test mode on staging. Provision the key ID and key secret and put them in RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET. Configure a webhook targeting https://YOUR-HOST/gateway/ including the trailing slash. Select payment.captured and refund.processed. Generate a separate high-entropy webhook secret and set the identical RAZORPAY_WEBHOOK_SECRET. Never paste secrets into chat, source control or browser code. Enable automatic capture, UPI, cards and net banking where supported by the merchant account. Recreate services after configuration changes.

The server creates orders in paise. Checkout supplies the payment ID and signature. The server authenticates the signature with the stored order, fetches payment details and matches capture, currency, amount and order before unlocking content. Signed webhooks provide asynchronous reconciliation. Repeated events do not duplicate credit. For a missed event use `docker compose exec web python manage.py reconcile APPLICATION_NUMBER`. Process refunds via the merchant dashboard. Full refunds disable access. Partial refunds require manual finance review and are not deducted in reports. Reconcile totals with the merchant ledger. Test success, dismissal, decline, delayed capture, replay and refund against the test merchant. Review browser console and provider CSP requirements. Live mode requires merchant activation, confirmed business details and a fresh live key pair and webhook secret. Never reuse test orders in production. Blank Razorpay configuration disables checkout.

[Standard checkout integration](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/) · [Webhook validation](https://razorpay.com/docs/webhooks/validate-test/)

## Backup, recovery and delivery

The backups service writes a daily custom PostgreSQL dump plus private documents to the backups volume with roughly 14 days of local retention. Replicate completed directories to separate encrypted, access-controlled off-site storage with lifecycle rules. Protect .env separately. Check latest timestamps and periodically restore on an isolated host. Start a fresh db service with the same role names, stop all writers, restore with pg_restore --clean --if-exists --exit-on-error as postgres into geonova, then extract private.tar.gz into the documents volume with ownership 10001. Verify courses, admission records, certificates, sample downloads and queue state before restarting workers. Prevent duplicate mail and reconcile gateway events since the snapshot. Never run destructive restore operations against a serving database. Retain previous images, source revision and a pre-migration snapshot for rollback.

The repository workflow .github/workflows/institute.yml runs PostgreSQL and Chromium checks and a Docker build. After review and merge to main, configure a protected GitHub production environment, required reviewers, and DEPLOY_KEY, DEPLOY_DESTINATION (user@host) and DEPLOY_KNOWN_HOSTS (verified host key lines). Use a dedicated deployment identity. Manual dispatch with deploy selected uploads tracked source, rebuilds and checks container health. First installation and DNS are separate. Roll back by redeploying the prior release with its matching database schema. If workflow writes were restricted, copy the included workflow from the source bundle into the repository before enabling Actions.

## Verification

```sh
python manage.py makemigrations --check
python manage.py collectstatic --noinput
python -m pip install playwright
python -m playwright install chromium
BROWSER_TESTS=1 python manage.py test
```

Set PGHOST, PGPORT, PGUSER, PGDATABASE and PGPASSWORD for a disposable PostgreSQL test server with permission to create test databases. Never point tests at production. The browser suite creates disposable records and uses a free course. Gateway tests use local signed fixtures and mocked provider HTTP. Development checks covered Python 3.12, PostgreSQL 16, browser registration through certificate verification, mobile width, role isolation, document authorization, deadlines, payment signatures, refunds, retries, publication filtering and a database dump/restore. Docker, live provider calls, scanner, PostGIS view, off-site recovery, accessibility audit, production load and independent security review require separate validation. No live deployment is claimed.

The globe uses a projected Natural Earth public-domain land dataset. The supplied logo and catalog remain subject to their owner's rights.
