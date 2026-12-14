-- Phase 9: freeze the per-attempt paper (question ids + marks) so grading is
-- deterministic for blueprint-sampled exams, and enforce a single open attempt.
SET search_path TO lms, public;

ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS paper JSONB;

-- At most one IN_PROGRESS attempt per (exam, user) — the single-active rule.
CREATE UNIQUE INDEX IF NOT EXISTS uq_attempt_single_open
  ON exam_attempts (exam_id, user_id)
  WHERE status = 'IN_PROGRESS';
