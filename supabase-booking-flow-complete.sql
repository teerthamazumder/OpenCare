-- ============================================================
-- OpenCare: Complete Booking Flow Migration
-- Run this once in the Supabase SQL Editor.
--
-- What this migration does:
--   1. Extends appointment_status enum with accepted/on_hold/rejected
--   2. Adds provider_reason column (why provider held/rejected)
--   3. Adds patient_notes column (patient's reason for visit)
--   4. Verifies RLS policies are correct for provider read/update
--   5. Adds a helper index for fast provider appointment queries
-- ============================================================

-- ── 1. Extend appointment_status enum ────────────────────────────────────────
-- IF NOT EXISTS prevents errors on re-run.

ALTER TYPE appointment_status ADD VALUE IF NOT EXISTS 'accepted';
ALTER TYPE appointment_status ADD VALUE IF NOT EXISTS 'on_hold';
ALTER TYPE appointment_status ADD VALUE IF NOT EXISTS 'rejected';

-- ── 2. Add provider_reason column ────────────────────────────────────────────
-- Populated when a provider puts an appointment on_hold or rejects it.
-- Visible to the patient on their appointments page.

ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS provider_reason TEXT;

-- ── 3. Add patient_notes column ──────────────────────────────────────────────
-- Populated by the patient during booking (optional reason/details).
-- Visible to the provider on the booking request card.

ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS patient_notes TEXT;

-- ── 4. RLS Policy Verification ───────────────────────────────────────────────
-- The existing policies already cover the new flow:
--
--   appointments_patient  → FOR ALL WHERE patient_id = get_patient_id(auth.uid())
--     Patients can SELECT their own appointments (reads provider_reason, patient_notes)
--     Patients can UPDATE (cancel) their own appointments
--
--   appointments_provider → FOR ALL WHERE provider_id = get_provider_id(auth.uid())
--     Providers can SELECT their pending booking requests
--     Providers can UPDATE status, provider_reason on their own rows
--
-- Run this to confirm both policies exist:
--   SELECT policyname, cmd, qual
--   FROM pg_policies
--   WHERE tablename = 'appointments'
--   ORDER BY policyname;
--
-- If "appointments_provider" is missing, create it:

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'appointments'
      AND policyname = 'appointments_provider'
  ) THEN
    EXECUTE $policy$
      CREATE POLICY appointments_provider ON appointments
        FOR ALL
        USING (provider_id = get_provider_id(auth.uid()))
        WITH CHECK (provider_id = get_provider_id(auth.uid()));
    $policy$;
    RAISE NOTICE 'Created missing appointments_provider RLS policy';
  ELSE
    RAISE NOTICE 'appointments_provider policy already exists — no action needed';
  END IF;
END;
$$;

-- ── 5. Notification INSERT for providers (optional) ───────────────────────────
-- When a patient books, insert a notification for the provider so they see
-- a badge. This requires the notifications table to exist.
-- Uncomment and adapt if you want server-side notifications:
--
-- CREATE OR REPLACE FUNCTION notify_provider_on_booking()
-- RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER AS $$
-- DECLARE
--   v_provider_user_id UUID;
-- BEGIN
--   SELECT user_id INTO v_provider_user_id
--   FROM provider_profiles WHERE id = NEW.provider_id;
--
--   IF v_provider_user_id IS NOT NULL THEN
--     INSERT INTO notifications (user_id, type, title, message)
--     VALUES (
--       v_provider_user_id,
--       'booking_request',
--       'New Booking Request',
--       'A patient has submitted a booking request for ' ||
--         to_char(NEW.scheduled_at AT TIME ZONE 'UTC', 'Mon DD at HH24:MI')
--     );
--   END IF;
--   RETURN NEW;
-- END;
-- $$;
--
-- DROP TRIGGER IF EXISTS on_booking_request ON appointments;
-- CREATE TRIGGER on_booking_request
--   AFTER INSERT ON appointments
--   FOR EACH ROW
--   WHEN (NEW.status = 'pending')
--   EXECUTE FUNCTION notify_provider_on_booking();

-- ── 6. Index for fast provider dashboard queries ──────────────────────────────
CREATE INDEX IF NOT EXISTS idx_appointments_provider_status
  ON appointments (provider_id, status, scheduled_at);

CREATE INDEX IF NOT EXISTS idx_appointments_patient_status
  ON appointments (patient_id, status, scheduled_at);

-- ── Done ─────────────────────────────────────────────────────────────────────
-- After running this migration:
--   • Patients can add a "reason for visit" when booking
--   • Providers see Accept / Hold / Reject on each pending request
--   • Hold and Reject open a reason modal — the reason is stored in provider_reason
--   • Patients see on_hold / rejected status + provider reason on their Appointments page
--   • AppointmentDetail shows provider_reason as an alert and patient_notes as a card
