-- Phase 5: monotonic sequences for human-readable order & invoice numbers.
SET search_path TO lms, public;

CREATE SEQUENCE IF NOT EXISTS lms.order_seq   START 1;
CREATE SEQUENCE IF NOT EXISTS lms.invoice_seq START 1;
