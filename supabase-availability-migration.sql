-- ─────────────────────────────────────────────────────────────────────────────
-- Availability separation migration
--
-- Separates "live now / available for immediate consultation" from
-- "accepting future scheduled bookings".
--
-- Run this in the Supabase SQL Editor.
-- ─────────────────────────────────────────────────────────────────────────────

-- Add the new column (safe to re-run)
ALTER TABLE public.provider_profiles
  ADD COLUMN IF NOT EXISTS accepting_scheduled_bookings BOOLEAN NOT NULL DEFAULT true;

-- Backfill: providers who were using is_available_urgently as "accepting bookings"
-- are assumed to be accepting scheduled bookings too.
-- (is_available_urgently will now mean only "live right now")
UPDATE public.provider_profiles
SET accepting_scheduled_bookings = true
WHERE accepting_scheduled_bookings IS NULL;
