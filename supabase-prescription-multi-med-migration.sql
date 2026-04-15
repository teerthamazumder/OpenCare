-- ─────────────────────────────────────────────────────────────────────────────
-- Prescription multi-medication + signature migration
-- Adds a medications JSONB array (for multi-drug prescriptions) and a
-- signature_image TEXT column (base64 data URL of provider's drawn/uploaded sig).
--
-- Legacy single-drug columns are kept for backward compat with old records and
-- the quick PrescriptionWriter modal; the workspace populates both.
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE prescriptions
  ADD COLUMN IF NOT EXISTS medications    JSONB,
  ADD COLUMN IF NOT EXISTS signature_image TEXT;
