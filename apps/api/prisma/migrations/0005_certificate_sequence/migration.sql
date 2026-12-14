-- Phase 10: monotonic sequence for certificate numbers (GNA-YYYY-CODE-000123).
SET search_path TO lms, public;
CREATE SEQUENCE IF NOT EXISTS lms.cert_seq START 1;
