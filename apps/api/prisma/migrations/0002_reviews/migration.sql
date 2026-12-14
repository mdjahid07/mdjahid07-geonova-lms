-- Phase 2: course reviews (verified-purchase only). The base schema tracks
-- only denormalized rating_avg/rating_count on courses; this adds the source.
SET search_path TO lms, public;

CREATE TABLE IF NOT EXISTS reviews (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id            UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    user_id              UUID NOT NULL REFERENCES users(id)   ON DELETE CASCADE,
    rating               SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    title                TEXT,
    body                 TEXT,
    is_verified_purchase BOOLEAN NOT NULL DEFAULT TRUE,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (course_id, user_id)   -- one review per learner per course
);
CREATE INDEX IF NOT EXISTS idx_reviews_course ON reviews(course_id, created_at DESC);
