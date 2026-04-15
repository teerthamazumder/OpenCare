-- ============================================================
-- OpenCare: Appointment Flow Migration
-- Adds accepted / on_hold / rejected statuses + provider_reason
-- + patient_notes columns to the appointments table.
--
-- Run this once in the Supabase SQL editor.
-- ============================================================

-- 1. Extend appointment_status enum with the three new values.
--    IF NOT EXISTS prevents errors if values were already added.
ALTER TYPE appointment_status ADD VALUE IF NOT EXISTS 'accepted';
ALTER TYPE appointment_status ADD VALUE IF NOT EXISTS 'on_hold';
ALTER TYPE appointment_status ADD VALUE IF NOT EXISTS 'rejected';

-- 2. Add provider_reason — text the provider enters when putting an
--    appointment on hold or rejecting it.
ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS provider_reason TEXT;

-- 3. Add patient_notes — optional context the patient provides when
--    submitting a booking request.
ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS patient_notes TEXT;

-- 4. RLS verification — the existing "appointments_provider" policy is
--    already FOR ALL (covers SELECT + INSERT + UPDATE + DELETE) using
--    provider_id = get_provider_id(auth.uid()), so providers can already
--    UPDATE status/provider_reason on their own appointment rows.
--
--    Run the query below to confirm:
--    SELECT policyname, cmd FROM pg_policies
--    WHERE tablename = 'appointments'
--    ORDER BY policyname;
--
-- 5. (Optional) Backfill: map old 'confirmed' → 'accepted' if you want
--    the new vocabulary everywhere.  Comment out if you prefer to keep
--    existing confirmed rows as-is.
--
-- UPDATE appointments
--   SET status = 'accepted'
-- WHERE status = 'confirmed';
