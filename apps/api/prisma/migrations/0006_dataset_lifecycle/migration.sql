ALTER TABLE lms.datasets ADD COLUMN IF NOT EXISTS layer_name TEXT,
 ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'QUARANTINE';
CREATE INDEX IF NOT EXISTS datasets_status_idx ON lms.datasets(status, is_public) WHERE deleted_at IS NULL;
