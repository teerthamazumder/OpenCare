-- ─────────────────────────────────────────────────────────────────────────────
-- Prescription fields migration
-- Adds strength, route, quantity, warnings, and provider_number columns
-- to the prescriptions table to support the full prescription workspace.
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE prescriptions
  ADD COLUMN IF NOT EXISTS strength       TEXT,
  ADD COLUMN IF NOT EXISTS route          TEXT,
  ADD COLUMN IF NOT EXISTS quantity       TEXT,
  ADD COLUMN IF NOT EXISTS warnings       TEXT,
  ADD COLUMN IF NOT EXISTS provider_number TEXT;
