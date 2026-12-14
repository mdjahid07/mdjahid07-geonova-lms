-- =====================================================================
-- GeoNova Analytics LLP — LMS Database Schema
-- PostgreSQL 16 + PostGIS 3.4
-- Phase 4 deliverable. Runnable DDL.
--
-- Conventions:
--   * UUID v7 primary keys (time-sortable, index-friendly)
--   * snake_case, plural table names
--   * created_at / updated_at on every mutable table
--   * soft delete via deleted_at where content must survive audit
--   * money stored as BIGINT paise/cents. NEVER float.
--   * all spatial columns SRID 4326 unless stated
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS "postgis";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "citext";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";      -- fuzzy course search
CREATE EXTENSION IF NOT EXISTS "btree_gin";

-- UUIDv7 helper (use pg_uuidv7 ext in prod; fallback below)
-- CREATE EXTENSION IF NOT EXISTS pg_uuidv7;

CREATE SCHEMA IF NOT EXISTS lms;
SET search_path TO lms, public;

-- =====================================================================
-- 1. IDENTITY, ROLES, PERMISSIONS
-- =====================================================================

CREATE TYPE user_status   AS ENUM ('PENDING','ACTIVE','SUSPENDED','DELETED');
CREATE TYPE auth_provider AS ENUM ('LOCAL','GOOGLE','LINKEDIN','SAML');

CREATE TABLE users (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email             CITEXT NOT NULL UNIQUE,
    email_verified_at TIMESTAMPTZ,
    password_hash     TEXT,                       -- NULL for OAuth-only
    full_name         TEXT NOT NULL,
    phone             TEXT,
    phone_verified_at TIMESTAMPTZ,
    avatar_url        TEXT,
    bio               TEXT,
    country           CHAR(2) DEFAULT 'IN',
    state             TEXT,
    city              TEXT,
    location          GEOMETRY(Point, 4326),      -- for geo-distribution analytics
    timezone          TEXT DEFAULT 'Asia/Kolkata',
    locale            TEXT DEFAULT 'en-IN',
    status            user_status NOT NULL DEFAULT 'PENDING',
    mfa_secret        TEXT,
    mfa_enabled       BOOLEAN NOT NULL DEFAULT FALSE,
    last_login_at     TIMESTAMPTZ,
    org_id            UUID,                       -- FK added after organizations
    referral_code     TEXT UNIQUE,
    referred_by       UUID REFERENCES users(id),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at        TIMESTAMPTZ
);
CREATE INDEX idx_users_status     ON users(status) WHERE deleted_at IS NULL;
CREATE INDEX idx_users_org        ON users(org_id);
CREATE INDEX idx_users_location   ON users USING GIST(location);
CREATE INDEX idx_users_name_trgm  ON users USING GIN(full_name gin_trgm_ops);

CREATE TABLE user_identities (          -- OAuth links
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider      auth_provider NOT NULL,
    provider_uid  TEXT NOT NULL,
    raw_profile   JSONB,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(provider, provider_uid)
);

CREATE TABLE roles (
    id          SMALLSERIAL PRIMARY KEY,
    code        TEXT NOT NULL UNIQUE,   -- SUPER_ADMIN, ADMIN, INSTRUCTOR, STUDENT, CORPORATE_ADMIN, EMPLOYER
    name        TEXT NOT NULL,
    description TEXT
);

CREATE TABLE permissions (
    id     SERIAL PRIMARY KEY,
    code   TEXT NOT NULL UNIQUE,        -- course:publish, exam:grade, payment:refund ...
    domain TEXT NOT NULL
);

CREATE TABLE role_permissions (
    role_id       SMALLINT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    permission_id INT      NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
    PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE user_roles (
    user_id    UUID     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role_id    SMALLINT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    scope_id   UUID,                    -- optional: instructor-of-course-X scoping
    granted_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, role_id)
);

CREATE TABLE refresh_tokens (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash  TEXT NOT NULL,           -- SHA-256 of the token; never store raw
    family_id   UUID NOT NULL,           -- rotation family for reuse detection
    user_agent  TEXT,
    ip          INET,
    expires_at  TIMESTAMPTZ NOT NULL,
    revoked_at  TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_refresh_user ON refresh_tokens(user_id) WHERE revoked_at IS NULL;

-- Corporate / university tenants
CREATE TABLE organizations (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name          TEXT NOT NULL,
    type          TEXT NOT NULL CHECK (type IN ('CORPORATE','UNIVERSITY','GOVERNMENT')),
    gstin         TEXT,
    billing_email CITEXT,
    seats_total   INT NOT NULL DEFAULT 0,
    seats_used    INT NOT NULL DEFAULT 0,
    contract_start DATE,
    contract_end   DATE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (seats_used <= seats_total)
);
ALTER TABLE users ADD CONSTRAINT fk_users_org
    FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE SET NULL;

CREATE TABLE instructor_profiles (
    user_id        UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    headline       TEXT,
    expertise      TEXT[],
    qualifications TEXT,
    experience_yrs INT,
    linkedin_url   TEXT,
    scholar_url    TEXT,
    rating_avg     NUMERIC(3,2) DEFAULT 0,
    students_count INT DEFAULT 0,
    revenue_share_pct NUMERIC(5,2) DEFAULT 0,
    payout_details JSONB,               -- encrypted at app layer
    is_verified    BOOLEAN DEFAULT FALSE
);

-- =====================================================================
-- 2. CATALOG: CATEGORIES, COURSES, MODULES, LESSONS
-- =====================================================================

CREATE TYPE course_status  AS ENUM ('DRAFT','IN_REVIEW','PUBLISHED','ARCHIVED');
CREATE TYPE course_level   AS ENUM ('BEGINNER','INTERMEDIATE','ADVANCED','EXPERT');
CREATE TYPE course_mode    AS ENUM ('SELF_PACED','LIVE_COHORT','HYBRID');
CREATE TYPE lesson_type    AS ENUM ('VIDEO','ARTICLE','PDF','DATASET','QUIZ','ASSIGNMENT','LIVE_CLASS','CODE_LAB','EXTERNAL');

CREATE TABLE categories (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    parent_id   UUID REFERENCES categories(id) ON DELETE SET NULL,
    slug        TEXT NOT NULL UNIQUE,   -- google-earth-engine, arcgis-pro, qgis, python-for-gis ...
    name        TEXT NOT NULL,
    icon        TEXT,
    description TEXT,
    sort_order  INT DEFAULT 0,
    is_active   BOOLEAN DEFAULT TRUE
);

CREATE TABLE courses (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug              TEXT NOT NULL UNIQUE,
    title             TEXT NOT NULL,
    subtitle          TEXT,
    description       TEXT,
    category_id       UUID REFERENCES categories(id),
    owner_id          UUID NOT NULL REFERENCES users(id),   -- lead instructor
    level             course_level NOT NULL DEFAULT 'BEGINNER',
    mode              course_mode  NOT NULL DEFAULT 'SELF_PACED',
    language          TEXT DEFAULT 'en',
    thumbnail_url     TEXT,
    promo_video_url   TEXT,
    outcomes          TEXT[],
    prerequisites     TEXT[],
    software_required TEXT[],                -- QGIS 3.34, ArcGIS Pro 3.2, Python 3.11
    duration_minutes  INT DEFAULT 0,         -- denormalized rollup
    lesson_count      INT DEFAULT 0,
    price_amount      BIGINT NOT NULL DEFAULT 0,   -- paise
    price_currency    CHAR(3) NOT NULL DEFAULT 'INR',
    mrp_amount        BIGINT,                -- strike-through price
    status            course_status NOT NULL DEFAULT 'DRAFT',
    published_at      TIMESTAMPTZ,
    version           INT NOT NULL DEFAULT 1,
    -- completion criteria
    pass_percentage   NUMERIC(5,2) DEFAULT 60,
    min_progress_pct  NUMERIC(5,2) DEFAULT 90,
    cert_enabled      BOOLEAN DEFAULT TRUE,
    -- stats (denormalized, refreshed by job)
    rating_avg        NUMERIC(3,2) DEFAULT 0,
    rating_count      INT DEFAULT 0,
    enrollment_count  INT DEFAULT 0,
    seo_meta          JSONB,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at        TIMESTAMPTZ
);
CREATE INDEX idx_courses_status_cat ON courses(status, category_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_courses_title_trgm ON courses USING GIN(title gin_trgm_ops);
CREATE INDEX idx_courses_owner      ON courses(owner_id);

CREATE TABLE course_instructors (      -- co-instructors
    course_id  UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    user_id    UUID NOT NULL REFERENCES users(id)   ON DELETE CASCADE,
    role       TEXT DEFAULT 'CO_INSTRUCTOR',
    PRIMARY KEY (course_id, user_id)
);

CREATE TABLE modules (                  -- a.k.a. sections
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id   UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    title       TEXT NOT NULL,
    description TEXT,
    sort_order  INT NOT NULL DEFAULT 0,
    -- drip
    unlock_after_days INT,               -- days after enrollment
    unlock_at         TIMESTAMPTZ,       -- absolute date (cohorts)
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(course_id, sort_order)
);

CREATE TABLE lessons (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    module_id      UUID NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
    course_id      UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE, -- denorm for fast queries
    title          TEXT NOT NULL,
    type           lesson_type NOT NULL,
    sort_order     INT NOT NULL DEFAULT 0,
    is_preview     BOOLEAN NOT NULL DEFAULT FALSE,
    duration_sec   INT DEFAULT 0,
    -- content payload varies by type
    video_provider TEXT,                  -- BUNNY | VIMEO | YOUTUBE_PRIVATE
    video_id       TEXT,
    content_md     TEXT,                  -- ARTICLE
    attachment_url TEXT,                  -- PDF
    external_url   TEXT,
    metadata       JSONB DEFAULT '{}',    -- code lab config, starter code, etc.
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at     TIMESTAMPTZ,
    UNIQUE(module_id, sort_order)
);
CREATE INDEX idx_lessons_course ON lessons(course_id) WHERE deleted_at IS NULL;

-- =====================================================================
-- 3. GIS DATASETS  (the differentiator)
-- =====================================================================

CREATE TYPE dataset_format AS ENUM (
    'SHAPEFILE','GEOJSON','GEOPACKAGE','KML','GEOTIFF','DEM','LAS','CSV',
    'MAPINFO_TAB','QGIS_PROJECT','ARCGIS_PROJECT','GEE_SCRIPT','PYTHON_SCRIPT','ARCPY_SCRIPT','NOTEBOOK','OTHER'
);
CREATE TYPE dataset_kind AS ENUM ('VECTOR','RASTER','POINT_CLOUD','TABULAR','SCRIPT','PROJECT_FILE');

CREATE TABLE datasets (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title          TEXT NOT NULL,
    description    TEXT,
    kind           dataset_kind   NOT NULL,
    format         dataset_format NOT NULL,
    -- storage
    s3_bucket      TEXT NOT NULL,
    s3_key         TEXT NOT NULL,
    file_size_bytes BIGINT NOT NULL,
    checksum_sha256 TEXT,
    -- geospatial metadata (extracted by GDAL worker on upload)
    epsg           INT,
    extent         GEOMETRY(Polygon, 4326),
    feature_count  BIGINT,
    attribute_schema JSONB,             -- [{name, type}]
    raster_bands   INT,
    pixel_size     NUMERIC,
    -- governance
    source         TEXT,                -- OSM / Bhuvan / Survey of India / Sentinel-2 / GeoNova
    license        TEXT NOT NULL DEFAULT 'GeoNova Educational Use Only',
    is_public      BOOLEAN NOT NULL DEFAULT FALSE,
    citation_required BOOLEAN DEFAULT FALSE,
    version        TEXT DEFAULT '1.0',
    download_count INT DEFAULT 0,
    uploaded_by    UUID REFERENCES users(id),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at     TIMESTAMPTZ
);
CREATE INDEX idx_datasets_extent ON datasets USING GIST(extent);
CREATE INDEX idx_datasets_kind   ON datasets(kind, format);

CREATE TABLE dataset_links (            -- attach dataset to course/module/lesson/assignment
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dataset_id   UUID NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
    entity_type  TEXT NOT NULL CHECK (entity_type IN ('COURSE','MODULE','LESSON','ASSIGNMENT','EXAM','RESEARCH')),
    entity_id    UUID NOT NULL,
    is_required  BOOLEAN DEFAULT TRUE,
    UNIQUE(dataset_id, entity_type, entity_id)
);
CREATE INDEX idx_dataset_links_entity ON dataset_links(entity_type, entity_id);

CREATE TABLE dataset_downloads (        -- audit + quota + anti-piracy
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dataset_id  UUID NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
    user_id     UUID NOT NULL REFERENCES users(id)    ON DELETE CASCADE,
    ip          INET,
    user_agent  TEXT,
    bytes_served BIGINT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_dl_user_time ON dataset_downloads(user_id, created_at DESC);

-- =====================================================================
-- 4. ENROLLMENT & PROGRESS
-- =====================================================================

CREATE TYPE enrollment_status AS ENUM ('ACTIVE','COMPLETED','EXPIRED','CANCELLED','REFUNDED');

CREATE TABLE batches (                  -- live cohorts
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id   UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    code        TEXT NOT NULL,          -- QGIS-2026-JUL-A
    start_date  DATE NOT NULL,
    end_date    DATE,
    seats_total INT,
    seats_taken INT DEFAULT 0,
    instructor_id UUID REFERENCES users(id),
    timezone    TEXT DEFAULT 'Asia/Kolkata',
    is_open     BOOLEAN DEFAULT TRUE,
    UNIQUE(course_id, code)
);

CREATE TABLE enrollments (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id        UUID NOT NULL REFERENCES users(id)   ON DELETE CASCADE,
    course_id      UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    batch_id       UUID REFERENCES batches(id),
    order_id       UUID,                -- FK added after orders
    org_id         UUID REFERENCES organizations(id),   -- corporate seat
    status         enrollment_status NOT NULL DEFAULT 'ACTIVE',
    course_version INT NOT NULL DEFAULT 1,
    progress_pct   NUMERIC(5,2) NOT NULL DEFAULT 0,
    last_lesson_id UUID REFERENCES lessons(id),
    expires_at     TIMESTAMPTZ,         -- lifetime = NULL
    completed_at   TIMESTAMPTZ,
    enrolled_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(user_id, course_id)
);
CREATE INDEX idx_enroll_user   ON enrollments(user_id, status);
CREATE INDEX idx_enroll_course ON enrollments(course_id, status);

CREATE TABLE lesson_progress (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    enrollment_id   UUID NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
    lesson_id       UUID NOT NULL REFERENCES lessons(id)     ON DELETE CASCADE,
    watched_seconds INT NOT NULL DEFAULT 0,
    last_position   INT NOT NULL DEFAULT 0,
    completed       BOOLEAN NOT NULL DEFAULT FALSE,
    completed_at    TIMESTAMPTZ,
    first_seen_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(enrollment_id, lesson_id)
);
CREATE INDEX idx_lp_lesson ON lesson_progress(lesson_id) WHERE completed = TRUE;

CREATE TABLE study_sessions (           -- study-hours analytics
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id     UUID REFERENCES courses(id),
    started_at    TIMESTAMPTZ NOT NULL,
    ended_at      TIMESTAMPTZ,
    duration_sec  INT
);
CREATE INDEX idx_study_user_time ON study_sessions(user_id, started_at DESC);

-- =====================================================================
-- 5. ASSIGNMENTS & SUBMISSIONS (incl. GIS practical grading)
-- =====================================================================

CREATE TYPE submission_status AS ENUM ('DRAFT','SUBMITTED','AUTO_GRADED','UNDER_REVIEW','GRADED','RESUBMIT','LATE');

CREATE TABLE assignments (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id       UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    lesson_id       UUID REFERENCES lessons(id) ON DELETE SET NULL,
    title           TEXT NOT NULL,
    instructions_md TEXT NOT NULL,
    max_score       NUMERIC(6,2) NOT NULL DEFAULT 100,
    weight_pct      NUMERIC(5,2) DEFAULT 0,     -- toward final grade
    due_at          TIMESTAMPTZ,
    late_penalty_pct_per_day NUMERIC(5,2) DEFAULT 0,
    allow_resubmit  BOOLEAN DEFAULT TRUE,
    max_attempts    INT DEFAULT 3,
    -- expected deliverables
    required_files  JSONB,   -- [{"role":"OUTPUT_VECTOR","formats":["GEOJSON","GEOPACKAGE"],"required":true}, ...]
    -- auto-validation config for GIS practicals
    autograde_config JSONB,  -- see doc: {checks:[{type:"CRS",expect:4326},{type:"FEATURE_COUNT",expect:14,tolerance:0},
                             --            {type:"GEOMETRY_VALID"},{type:"IOU",answer_key_dataset_id:"...",min:0.95,weight:40}]}
    answer_key_dataset_id UUID REFERENCES datasets(id),
    rubric          JSONB,   -- [{"criterion":"Cartography","max":10}, ...]
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE submissions (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    assignment_id  UUID NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
    user_id        UUID NOT NULL REFERENCES users(id)       ON DELETE CASCADE,
    enrollment_id  UUID NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
    attempt_no     INT NOT NULL DEFAULT 1,
    status         submission_status NOT NULL DEFAULT 'DRAFT',
    notes_md       TEXT,
    submitted_at   TIMESTAMPTZ,
    -- grading
    auto_score     NUMERIC(6,2),
    auto_report    JSONB,              -- per-check pass/fail + measured values
    manual_score   NUMERIC(6,2),
    rubric_scores  JSONB,
    final_score    NUMERIC(6,2),
    feedback_md    TEXT,
    graded_by      UUID REFERENCES users(id),
    graded_at      TIMESTAMPTZ,
    plagiarism_score NUMERIC(5,2),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(assignment_id, user_id, attempt_no)
);
CREATE INDEX idx_sub_grading_queue ON submissions(status, submitted_at)
    WHERE status IN ('SUBMITTED','AUTO_GRADED','UNDER_REVIEW');

CREATE TABLE submission_files (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    submission_id UUID NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
    role          TEXT NOT NULL,        -- OUTPUT_VECTOR | OUTPUT_RASTER | MAP_IMAGE | SCRIPT | REPORT
    filename      TEXT NOT NULL,
    s3_key        TEXT NOT NULL,
    mime_type     TEXT,
    size_bytes    BIGINT,
    -- extracted by GDAL worker
    epsg          INT,
    geom_type     TEXT,
    feature_count BIGINT,
    extent        GEOMETRY(Polygon, 4326),
    is_geom_valid BOOLEAN,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_subfiles_sub ON submission_files(submission_id);

-- =====================================================================
-- 6. EXAMINATION ENGINE
-- =====================================================================

CREATE TYPE question_type AS ENUM ('MCQ','MSQ','TRUE_FALSE','FILL_BLANK','DESCRIPTIVE','PRACTICAL_GIS','CODE');
CREATE TYPE exam_type     AS ENUM ('QUIZ','MODULE_TEST','FINAL_EXAM','PRACTICAL','MOCK');
CREATE TYPE attempt_status AS ENUM ('IN_PROGRESS','SUBMITTED','AUTO_GRADED','UNDER_REVIEW','GRADED','ABANDONED','VOIDED');

CREATE TABLE question_banks (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id   UUID REFERENCES courses(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    owner_id    UUID REFERENCES users(id),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE questions (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bank_id        UUID NOT NULL REFERENCES question_banks(id) ON DELETE CASCADE,
    type           question_type NOT NULL,
    stem_md        TEXT NOT NULL,
    image_url      TEXT,
    difficulty     SMALLINT CHECK (difficulty BETWEEN 1 AND 5),
    bloom_level    TEXT,
    tags           TEXT[],
    default_marks  NUMERIC(6,2) NOT NULL DEFAULT 1,
    negative_marks NUMERIC(6,2) NOT NULL DEFAULT 0,
    -- objective answers
    options        JSONB,   -- [{"id":"a","text":"EPSG:4326","is_correct":true}, ...]
    correct_text   TEXT[],  -- FILL_BLANK accepted answers (case/space normalized)
    -- descriptive / practical
    model_answer_md TEXT,
    autograde_config JSONB, -- same shape as assignments.autograde_config for PRACTICAL_GIS
    dataset_id     UUID REFERENCES datasets(id),
    explanation_md TEXT,
    created_by     UUID REFERENCES users(id),
    is_active      BOOLEAN DEFAULT TRUE,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_q_bank_type ON questions(bank_id, type) WHERE is_active;
CREATE INDEX idx_q_tags      ON questions USING GIN(tags);

CREATE TABLE exams (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id         UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    module_id         UUID REFERENCES modules(id) ON DELETE SET NULL,
    title             TEXT NOT NULL,
    type              exam_type NOT NULL DEFAULT 'QUIZ',
    instructions_md   TEXT,
    duration_minutes  INT NOT NULL,
    total_marks       NUMERIC(7,2) NOT NULL,
    pass_percentage   NUMERIC(5,2) NOT NULL DEFAULT 60,
    max_attempts      INT NOT NULL DEFAULT 1,
    negative_marking  BOOLEAN DEFAULT FALSE,
    shuffle_questions BOOLEAN DEFAULT TRUE,
    shuffle_options   BOOLEAN DEFAULT TRUE,
    show_result_immediately BOOLEAN DEFAULT TRUE,
    show_correct_answers    BOOLEAN DEFAULT FALSE,
    -- proctoring
    proctoring_enabled BOOLEAN DEFAULT FALSE,
    proctor_config     JSONB,  -- {webcam:true, snapshot_interval_sec:60, block_copy:true, fullscreen:true, max_tab_switches:3}
    -- windowing
    available_from    TIMESTAMPTZ,
    available_to      TIMESTAMPTZ,
    -- blueprint: pick N questions per tag/difficulty from bank
    blueprint         JSONB,  -- [{"bank_id":"..","type":"MCQ","difficulty":3,"count":20,"marks":2}, ...]
    status            TEXT DEFAULT 'DRAFT',
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE exam_questions (           -- fixed-paper exams (blueprint = NULL)
    exam_id     UUID NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    question_id UUID NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    marks       NUMERIC(6,2) NOT NULL,
    sort_order  INT NOT NULL DEFAULT 0,
    PRIMARY KEY (exam_id, question_id)
);

CREATE TABLE exam_attempts (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    exam_id        UUID NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    enrollment_id  UUID REFERENCES enrollments(id) ON DELETE CASCADE,
    attempt_no     INT NOT NULL DEFAULT 1,
    status         attempt_status NOT NULL DEFAULT 'IN_PROGRESS',
    question_order UUID[],              -- frozen randomized paper for this attempt
    started_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at     TIMESTAMPTZ NOT NULL,   -- SERVER-side deadline. Never trust client clock.
    submitted_at   TIMESTAMPTZ,
    auto_score     NUMERIC(7,2),
    manual_score   NUMERIC(7,2),
    total_score    NUMERIC(7,2),
    percentage     NUMERIC(5,2),
    is_passed      BOOLEAN,
    graded_at      TIMESTAMPTZ,
    graded_by      UUID REFERENCES users(id),
    integrity_score NUMERIC(5,2) DEFAULT 100,  -- reduced by proctor events
    ip             INET,
    UNIQUE(exam_id, user_id, attempt_no)
);
CREATE INDEX idx_attempt_user ON exam_attempts(user_id, exam_id);
CREATE INDEX idx_attempt_open ON exam_attempts(status, expires_at) WHERE status = 'IN_PROGRESS';

CREATE TABLE exam_attempt_answers (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    attempt_id     UUID NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
    question_id    UUID NOT NULL REFERENCES questions(id),
    -- polymorphic answer payload
    selected_options TEXT[],            -- MCQ/MSQ/TF
    text_answer     TEXT,               -- FILL_BLANK / DESCRIPTIVE / CODE
    file_s3_keys    TEXT[],             -- PRACTICAL_GIS
    marks_awarded   NUMERIC(6,2),
    is_correct      BOOLEAN,
    auto_report     JSONB,
    grader_feedback TEXT,
    time_spent_sec  INT,
    answered_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(attempt_id, question_id)
);

CREATE TABLE proctor_events (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    attempt_id  UUID NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
    event_type  TEXT NOT NULL,   -- TAB_SWITCH | WINDOW_BLUR | FULLSCREEN_EXIT | COPY | PASTE |
                                 -- MULTIPLE_FACES | NO_FACE | SNAPSHOT | DEVTOOLS_OPEN
    severity    TEXT NOT NULL DEFAULT 'LOW',  -- LOW|MEDIUM|HIGH
    snapshot_s3_key TEXT,
    payload     JSONB,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_proctor_attempt ON proctor_events(attempt_id, severity);

-- =====================================================================
-- 7. CERTIFICATES
-- =====================================================================

CREATE TYPE certificate_status AS ENUM ('PENDING','ISSUED','REVOKED');

CREATE TABLE certificate_templates (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name        TEXT NOT NULL,
    html_template TEXT NOT NULL,        -- handlebars
    background_url TEXT,
    signatories JSONB,                  -- [{"name":"Md Jahid","title":"Director","signature_url":"..."}]
    is_default  BOOLEAN DEFAULT FALSE
);

CREATE TABLE certificates (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    certificate_no  TEXT NOT NULL UNIQUE,   -- GNA-2026-QGIS-004412
    user_id         UUID NOT NULL REFERENCES users(id),
    course_id       UUID NOT NULL REFERENCES courses(id),
    enrollment_id   UUID NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
    template_id     UUID REFERENCES certificate_templates(id),
    status          certificate_status NOT NULL DEFAULT 'PENDING',
    -- immutable snapshot at issue time
    learner_name    TEXT NOT NULL,
    course_title    TEXT NOT NULL,
    instructor_name TEXT,
    final_score     NUMERIC(5,2),
    grade           TEXT,                   -- A+/A/B/...
    issued_at       TIMESTAMPTZ,
    expires_at      TIMESTAMPTZ,            -- NULL = lifetime
    -- verification
    pdf_s3_key      TEXT,
    qr_url          TEXT,
    content_hash    TEXT,                   -- sha256 of canonical JSON payload → blockchain-ready
    signature       TEXT,                   -- detached digital signature (base64)
    blockchain_tx   TEXT,                   -- v2: Polygon anchor tx hash
    blockchain_anchored_at TIMESTAMPTZ,
    revoked_at      TIMESTAMPTZ,
    revoke_reason   TEXT,
    verify_count    INT DEFAULT 0,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(user_id, course_id)
);
CREATE INDEX idx_cert_status ON certificates(status);

CREATE TABLE certificate_verifications (   -- who checked this cert
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    certificate_id UUID NOT NULL REFERENCES certificates(id) ON DELETE CASCADE,
    ip             INET,
    user_agent     TEXT,
    verified_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- =====================================================================
-- 8. PAYMENTS, ORDERS, INVOICES, COUPONS
-- =====================================================================

CREATE TYPE order_status   AS ENUM ('PENDING','PAID','FAILED','CANCELLED','REFUNDED','PARTIALLY_REFUNDED');
CREATE TYPE payment_status AS ENUM ('CREATED','AUTHORIZED','CAPTURED','FAILED','REFUNDED');
CREATE TYPE payment_gateway AS ENUM ('RAZORPAY','STRIPE','MANUAL','OFFLINE_PO');

CREATE TABLE coupons (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code           TEXT NOT NULL UNIQUE,
    type           TEXT NOT NULL CHECK (type IN ('PERCENT','FLAT','SCHOLARSHIP','REFERRAL','CORPORATE')),
    value          NUMERIC(10,2) NOT NULL,     -- percent or paise
    max_discount   BIGINT,
    min_order      BIGINT DEFAULT 0,
    usage_limit    INT,
    usage_count    INT DEFAULT 0,
    per_user_limit INT DEFAULT 1,
    applicable_course_ids UUID[],
    valid_from     TIMESTAMPTZ,
    valid_until    TIMESTAMPTZ,
    is_active      BOOLEAN DEFAULT TRUE,
    created_by     UUID REFERENCES users(id),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE orders (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_no        TEXT NOT NULL UNIQUE,      -- GNA-ORD-2026-000123
    user_id         UUID NOT NULL REFERENCES users(id),
    org_id          UUID REFERENCES organizations(id),
    status          order_status NOT NULL DEFAULT 'PENDING',
    currency        CHAR(3) NOT NULL DEFAULT 'INR',
    subtotal        BIGINT NOT NULL,
    discount        BIGINT NOT NULL DEFAULT 0,
    tax             BIGINT NOT NULL DEFAULT 0,   -- GST 18%
    total           BIGINT NOT NULL,
    coupon_id       UUID REFERENCES coupons(id),
    idempotency_key TEXT UNIQUE,
    gateway         payment_gateway,
    gateway_order_id TEXT,
    billing_address JSONB,
    place_of_supply TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_orders_user ON orders(user_id, created_at DESC);
CREATE INDEX idx_orders_status ON orders(status) WHERE status = 'PENDING';

CREATE TABLE order_items (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id    UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    course_id   UUID REFERENCES courses(id),
    batch_id    UUID REFERENCES batches(id),
    title       TEXT NOT NULL,           -- snapshot
    unit_price  BIGINT NOT NULL,
    quantity    INT NOT NULL DEFAULT 1,
    line_total  BIGINT NOT NULL
);

ALTER TABLE enrollments ADD CONSTRAINT fk_enroll_order
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL;

CREATE TABLE payments (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id           UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    gateway            payment_gateway NOT NULL,
    gateway_payment_id TEXT,
    status             payment_status NOT NULL DEFAULT 'CREATED',
    amount             BIGINT NOT NULL,
    currency           CHAR(3) NOT NULL DEFAULT 'INR',
    method             TEXT,               -- upi | card | netbanking | emi | wallet
    error_code         TEXT,
    error_description  TEXT,
    raw_payload        JSONB,
    captured_at        TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(gateway, gateway_payment_id)
);

CREATE TABLE refunds (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_id        UUID NOT NULL REFERENCES payments(id),
    amount            BIGINT NOT NULL,
    reason            TEXT,
    gateway_refund_id TEXT,
    status            TEXT NOT NULL DEFAULT 'PENDING',
    requested_by      UUID REFERENCES users(id),
    approved_by       UUID REFERENCES users(id),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    processed_at      TIMESTAMPTZ
);

CREATE TABLE invoices (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_no   TEXT NOT NULL UNIQUE,     -- GNA/2026-27/000123
    order_id     UUID NOT NULL REFERENCES orders(id),
    user_id      UUID NOT NULL REFERENCES users(id),
    gstin        TEXT,
    hsn_sac      TEXT DEFAULT '999293',    -- commercial training services
    taxable_value BIGINT NOT NULL,
    cgst         BIGINT DEFAULT 0,
    sgst         BIGINT DEFAULT 0,
    igst         BIGINT DEFAULT 0,
    total        BIGINT NOT NULL,
    pdf_s3_key   TEXT,
    issued_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE webhook_events (            -- idempotency + replay safety
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    gateway      TEXT NOT NULL,
    event_id     TEXT NOT NULL,
    event_type   TEXT NOT NULL,
    payload      JSONB NOT NULL,
    signature_ok BOOLEAN NOT NULL,
    processed_at TIMESTAMPTZ,
    error        TEXT,
    received_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(gateway, event_id)
);

-- =====================================================================
-- 9. LIVE CLASSES & ATTENDANCE
-- =====================================================================

CREATE TYPE live_provider AS ENUM ('ZOOM','GOOGLE_MEET','MS_TEAMS');

CREATE TABLE live_classes (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id      UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    batch_id       UUID REFERENCES batches(id) ON DELETE CASCADE,
    lesson_id      UUID REFERENCES lessons(id) ON DELETE SET NULL,
    instructor_id  UUID NOT NULL REFERENCES users(id),
    title          TEXT NOT NULL,
    agenda         TEXT,
    provider       live_provider NOT NULL,
    provider_meeting_id TEXT,
    join_url       TEXT,
    host_url       TEXT,
    passcode       TEXT,
    scheduled_at   TIMESTAMPTZ NOT NULL,
    duration_min   INT NOT NULL DEFAULT 60,
    status         TEXT NOT NULL DEFAULT 'SCHEDULED',  -- SCHEDULED|LIVE|ENDED|CANCELLED
    recording_url  TEXT,
    recording_processed BOOLEAN DEFAULT FALSE,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_live_upcoming ON live_classes(scheduled_at) WHERE status = 'SCHEDULED';

CREATE TABLE attendance (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    live_class_id   UUID NOT NULL REFERENCES live_classes(id) ON DELETE CASCADE,
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    joined_at       TIMESTAMPTZ,
    left_at         TIMESTAMPTZ,
    duration_min    INT DEFAULT 0,
    attendance_pct  NUMERIC(5,2) DEFAULT 0,
    is_present      BOOLEAN GENERATED ALWAYS AS (attendance_pct >= 75) STORED,
    source          TEXT DEFAULT 'AUTO',   -- AUTO (provider report) | MANUAL
    UNIQUE(live_class_id, user_id)
);

CREATE TABLE live_polls (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    live_class_id UUID NOT NULL REFERENCES live_classes(id) ON DELETE CASCADE,
    question      TEXT NOT NULL,
    options       JSONB NOT NULL,
    results       JSONB,
    launched_at   TIMESTAMPTZ,
    closed_at     TIMESTAMPTZ
);

-- =====================================================================
-- 10. COMMUNITY / FORUM
-- =====================================================================

CREATE TABLE forums (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug        TEXT NOT NULL UNIQUE,
    name        TEXT NOT NULL,
    scope       TEXT NOT NULL CHECK (scope IN ('GLOBAL','COURSE','RESEARCH','JOBS','KNOWLEDGE_BASE')),
    course_id   UUID REFERENCES courses(id) ON DELETE CASCADE,
    is_active   BOOLEAN DEFAULT TRUE
);

CREATE TABLE threads (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    forum_id     UUID NOT NULL REFERENCES forums(id) ON DELETE CASCADE,
    lesson_id    UUID REFERENCES lessons(id) ON DELETE SET NULL,
    user_id      UUID NOT NULL REFERENCES users(id),
    title        TEXT NOT NULL,
    body_md      TEXT NOT NULL,
    tags         TEXT[],
    is_question  BOOLEAN DEFAULT TRUE,
    is_resolved  BOOLEAN DEFAULT FALSE,
    is_pinned    BOOLEAN DEFAULT FALSE,
    is_locked    BOOLEAN DEFAULT FALSE,
    upvotes      INT DEFAULT 0,
    reply_count  INT DEFAULT 0,
    view_count   INT DEFAULT 0,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at   TIMESTAMPTZ
);
CREATE INDEX idx_threads_forum ON threads(forum_id, created_at DESC) WHERE deleted_at IS NULL;

CREATE TABLE replies (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    thread_id   UUID NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
    parent_id   UUID REFERENCES replies(id) ON DELETE CASCADE,
    user_id     UUID NOT NULL REFERENCES users(id),
    body_md     TEXT NOT NULL,
    is_accepted BOOLEAN DEFAULT FALSE,
    is_instructor_answer BOOLEAN DEFAULT FALSE,
    upvotes     INT DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at  TIMESTAMPTZ
);

CREATE TABLE reports (                  -- moderation
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    entity_type TEXT NOT NULL,
    entity_id   UUID NOT NULL,
    reporter_id UUID NOT NULL REFERENCES users(id),
    reason      TEXT NOT NULL,
    status      TEXT DEFAULT 'OPEN',
    resolved_by UUID REFERENCES users(id),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- =====================================================================
-- 11. RESEARCH PORTAL
-- =====================================================================

CREATE TABLE research_items (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    type          TEXT NOT NULL CHECK (type IN ('PAPER','DISSERTATION','THESIS','CONFERENCE','PREPRINT','DATASET','TOOL')),
    title         TEXT NOT NULL,
    abstract      TEXT,
    authors       TEXT[],
    submitted_by  UUID REFERENCES users(id),
    supervisor_id UUID REFERENCES users(id),
    year          INT,
    doi           TEXT,
    keywords      TEXT[],
    study_area    GEOMETRY(Polygon, 4326),   -- searchable "papers about this region"
    pdf_s3_key    TEXT,
    dataset_id    UUID REFERENCES datasets(id),
    citation_apa  TEXT,
    citation_bibtex TEXT,
    status        TEXT DEFAULT 'PENDING',    -- PENDING|APPROVED|REJECTED
    download_count INT DEFAULT 0,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_research_area ON research_items USING GIST(study_area);
CREATE INDEX idx_research_kw   ON research_items USING GIN(keywords);

-- =====================================================================
-- 12. PLACEMENT CELL
-- =====================================================================

CREATE TABLE employers (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    company_name TEXT NOT NULL,
    website      TEXT,
    logo_url     TEXT,
    industry     TEXT,
    is_verified  BOOLEAN DEFAULT FALSE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE jobs (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    employer_id   UUID NOT NULL REFERENCES employers(id) ON DELETE CASCADE,
    title         TEXT NOT NULL,
    type          TEXT NOT NULL CHECK (type IN ('FULL_TIME','PART_TIME','INTERNSHIP','CONTRACT')),
    description_md TEXT,
    skills        TEXT[],
    required_certificates UUID[],       -- course_ids
    location      TEXT,
    location_geom GEOMETRY(Point,4326),
    is_remote     BOOLEAN DEFAULT FALSE,
    ctc_min       BIGINT,
    ctc_max       BIGINT,
    experience_min INT DEFAULT 0,
    openings      INT DEFAULT 1,
    status        TEXT DEFAULT 'OPEN',
    expires_at    TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_jobs_skills ON jobs USING GIN(skills);

CREATE TABLE resumes (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title       TEXT,
    data        JSONB NOT NULL,          -- structured resume
    template    TEXT DEFAULT 'modern',
    pdf_s3_key  TEXT,
    is_primary  BOOLEAN DEFAULT TRUE,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE portfolios (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    slug         TEXT NOT NULL UNIQUE,
    headline     TEXT,
    about_md     TEXT,
    is_public    BOOLEAN DEFAULT FALSE,
    project_ids  UUID[],                 -- submissions promoted to portfolio
    certificate_ids UUID[],
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE job_applications (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id       UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    resume_id    UUID REFERENCES resumes(id),
    status       TEXT NOT NULL DEFAULT 'APPLIED',  -- APPLIED|SHORTLISTED|INTERVIEW|OFFER|REJECTED|JOINED
    cover_note   TEXT,
    employer_notes TEXT,
    applied_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(job_id, user_id)
);

-- =====================================================================
-- 13. GAMIFICATION
-- =====================================================================

CREATE TABLE badges (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code        TEXT NOT NULL UNIQUE,
    name        TEXT NOT NULL,
    description TEXT,
    icon_url    TEXT,
    criteria    JSONB NOT NULL,   -- {"type":"COURSE_COMPLETE","course_id":"..."} | {"type":"STREAK","days":30}
    xp_reward   INT DEFAULT 0
);

CREATE TABLE user_badges (
    user_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    badge_id  UUID NOT NULL REFERENCES badges(id) ON DELETE CASCADE,
    earned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, badge_id)
);

CREATE TABLE xp_ledger (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    delta      INT NOT NULL,
    reason     TEXT NOT NULL,
    entity_type TEXT,
    entity_id  UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_xp_user ON xp_ledger(user_id, created_at DESC);

-- =====================================================================
-- 14. NOTIFICATIONS, AUDIT, CMS, ANALYTICS
-- =====================================================================

CREATE TABLE notifications (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    channel     TEXT NOT NULL,   -- IN_APP|EMAIL|WHATSAPP|SMS|PUSH
    template    TEXT NOT NULL,
    title       TEXT,
    body        TEXT,
    payload     JSONB,
    status      TEXT NOT NULL DEFAULT 'QUEUED',  -- QUEUED|SENT|FAILED|READ
    sent_at     TIMESTAMPTZ,
    read_at     TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_notif_user_unread ON notifications(user_id) WHERE read_at IS NULL;

CREATE TABLE audit_logs (
    id          BIGSERIAL,
    actor_id    UUID REFERENCES users(id),
    actor_role  TEXT,
    action      TEXT NOT NULL,    -- course.publish, payment.refund, user.suspend
    entity_type TEXT NOT NULL,
    entity_id   UUID,
    before      JSONB,
    after       JSONB,
    ip          INET,
    user_agent  TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY(id,created_at)
) PARTITION BY RANGE (created_at);
CREATE TABLE audit_logs_2026 PARTITION OF audit_logs
    FOR VALUES FROM ('2026-01-01') TO ('2027-01-01');
CREATE TABLE audit_logs_other PARTITION OF audit_logs DEFAULT;
CREATE INDEX idx_audit_entity ON audit_logs(entity_type, entity_id);

CREATE TABLE cms_pages (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug        TEXT NOT NULL UNIQUE,
    type        TEXT NOT NULL,  -- BLOG|TESTIMONIAL|SUCCESS_STORY|FAQ|LANDING|LEGAL
    title       TEXT NOT NULL,
    body_md     TEXT,
    cover_url   TEXT,
    author_id   UUID REFERENCES users(id),
    metadata    JSONB,
    is_published BOOLEAN DEFAULT FALSE,
    published_at TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE course_reviews (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id   UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    enrollment_id UUID NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,  -- verified purchase
    rating      SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    title       TEXT,
    body        TEXT,
    is_approved BOOLEAN DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(course_id, user_id)
);

-- Analytics: raw event stream (append-only, partitioned, later ETL'd to warehouse)
CREATE TABLE events (
    id          BIGSERIAL,
    user_id     UUID,
    session_id  UUID,
    event_name  TEXT NOT NULL,   -- lesson.play, lesson.complete, cart.add, checkout.start ...
    properties  JSONB,
    ip          INET,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (id, created_at)
) PARTITION BY RANGE (created_at);
CREATE TABLE events_2026_07 PARTITION OF events
    FOR VALUES FROM ('2026-07-01') TO ('2026-08-01');
CREATE INDEX idx_events_name_time ON events(event_name, created_at DESC);

CREATE TABLE feature_flags (
    key         TEXT PRIMARY KEY,
    is_enabled  BOOLEAN NOT NULL DEFAULT FALSE,
    rollout_pct SMALLINT DEFAULT 0,
    conditions  JSONB,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- =====================================================================
-- 15. MATERIALIZED VIEWS FOR DASHBOARDS
-- =====================================================================

CREATE MATERIALIZED VIEW mv_course_stats AS
SELECT
    c.id AS course_id,
    COUNT(DISTINCT e.id)                                        AS enrollments,
    COUNT(DISTINCT e.id) FILTER (WHERE e.status='COMPLETED')    AS completions,
    ROUND(AVG(e.progress_pct), 2)                               AS avg_progress,
    COUNT(DISTINCT cert.id)                                     AS certificates_issued,
    COALESCE(SUM(oi.line_total), 0)                             AS gross_revenue
FROM courses c
LEFT JOIN enrollments e   ON e.course_id = c.id
LEFT JOIN certificates cert ON cert.course_id = c.id AND cert.status='ISSUED'
LEFT JOIN order_items oi  ON oi.course_id = c.id
GROUP BY c.id;
CREATE UNIQUE INDEX ON mv_course_stats(course_id);

CREATE MATERIALIZED VIEW mv_learner_geo AS   -- choropleth of learners across India
SELECT
    u.state,
    COUNT(*)                                     AS learners,
    COUNT(*) FILTER (WHERE e.status='COMPLETED') AS completions,
    ST_Centroid(ST_Collect(u.location))          AS centroid
FROM users u
LEFT JOIN enrollments e ON e.user_id = u.id
WHERE u.country = 'IN' AND u.location IS NOT NULL
GROUP BY u.state;

-- Refresh both CONCURRENTLY via BullMQ cron every 15 min.

-- =====================================================================
-- 16. SEED
-- =====================================================================
INSERT INTO roles (code, name) VALUES
    ('SUPER_ADMIN','Super Admin'),
    ('ADMIN','Admin'),
    ('INSTRUCTOR','Instructor'),
    ('STUDENT','Student'),
    ('CORPORATE_ADMIN','Corporate Admin'),
    ('EMPLOYER','Employer');

INSERT INTO categories (slug, name, sort_order) VALUES
    ('google-earth-engine','Google Earth Engine',1),
    ('arcgis-pro','ArcGIS Pro',2),
    ('arcgis-desktop','ArcGIS Desktop',3),
    ('qgis','QGIS',4),
    ('python-for-gis','Python for GIS',5),
    ('arcpy-automation','ArcPy Automation',6),
    ('remote-sensing','Remote Sensing',7),
    ('machine-learning-gis','Machine Learning for GIS',8),
    ('deep-learning-gis','Deep Learning for GIS',9),
    ('ai-automation-gis','AI & Automation for GIS',10),
    ('web-gis-development','Web GIS Development',11),
    ('postgis','PostGIS',12),
    ('geoserver','GeoServer',13),
    ('openlayers','OpenLayers',14),
    ('leaflet','Leaflet',15),
    ('drone-mapping','Drone Mapping',16),
    ('digital-image-processing','Digital Image Processing',17),
    ('urban-planning-gis','Urban Planning GIS',18),
    ('hydrology-gis','Hydrology GIS',19),
    ('climate-change-gis','Climate Change GIS',20),
    ('disaster-management-gis','Disaster Management GIS',21),
    ('agriculture-gis','Agriculture GIS',22),
    ('lulc-mapping','Land Use Land Cover Mapping',23),
    ('spatial-statistics','Spatial Statistics',24),
    ('research-methodology','Research Methodology',25),
    ('dissertation-guidance','Dissertation Guidance',26);
