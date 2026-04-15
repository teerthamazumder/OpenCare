-- ============================================================
-- OpenCare — Provider Dashboard & Patients Fix
-- Run this in the Supabase SQL editor (Dashboard → SQL Editor).
-- It is idempotent: safe to re-run.
-- ============================================================

-- ── STEP 1: Verify helper functions are SECURITY DEFINER ────────────────────
-- (recreate them regardless — idempotent)

CREATE OR REPLACE FUNCTION public.get_patient_id(uid uuid)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT id FROM public.patient_profiles WHERE user_id = uid LIMIT 1;
$$;
GRANT EXECUTE ON FUNCTION public.get_patient_id(uuid) TO authenticated, anon;

CREATE OR REPLACE FUNCTION public.get_provider_id(uid uuid)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT id FROM public.provider_profiles WHERE user_id = uid LIMIT 1;
$$;
GRANT EXECUTE ON FUNCTION public.get_provider_id(uuid) TO authenticated, anon;

-- ── STEP 2: Ensure appointments RLS policies exist ───────────────────────────
-- Drop first to avoid "already exists" errors, then recreate.

DROP POLICY IF EXISTS "appointments_patient"  ON public.appointments;
DROP POLICY IF EXISTS "appointments_provider" ON public.appointments;
DROP POLICY IF EXISTS "Admins can read all appointments" ON public.appointments;

CREATE POLICY "appointments_patient" ON public.appointments
  FOR ALL
  USING (patient_id = public.get_patient_id(auth.uid()));

CREATE POLICY "appointments_provider" ON public.appointments
  FOR ALL
  USING (provider_id = public.get_provider_id(auth.uid()));

CREATE POLICY "Admins can read all appointments" ON public.appointments
  FOR SELECT
  USING (public.is_admin());

-- ── STEP 3: Allow providers to read patient profiles via their appointments ──
-- This is required for the Dashboard and My Patients embedded joins to work.
-- If this policy is missing, the patient_profiles join returns an error and
-- loadAppointments() falls back to an empty array.

DROP POLICY IF EXISTS "providers_can_read_appointment_patients" ON public.patient_profiles;

CREATE POLICY "providers_can_read_appointment_patients"
  ON public.patient_profiles
  FOR SELECT
  USING (
    id IN (
      SELECT patient_id
      FROM public.appointments
      WHERE provider_id = public.get_provider_id(auth.uid())
    )
  );

-- ── STEP 4: Diagnostic queries (read these to confirm things are correct) ────

-- 4a. Verify appointments RLS policies
SELECT policyname, cmd, qual AS using_expr
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'appointments'
ORDER BY cmd, policyname;

-- 4b. Verify patient_profiles RLS policies (should see 4 rows after this script)
SELECT policyname, cmd
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'patient_profiles'
ORDER BY cmd, policyname;

-- 4c. Verify helper functions are SECURITY DEFINER
SELECT proname, prosecdef AS is_security_definer
FROM pg_proc
WHERE pronamespace = 'public'::regnamespace
  AND proname IN ('get_patient_id', 'get_provider_id', 'is_admin');

-- 4d. Count appointments in the database (should be > 0 if bookings were made)
SELECT status, COUNT(*) AS count
FROM public.appointments
GROUP BY status;

-- 4e. Confirm that provider_id values in appointments match provider_profiles.id
--     (if this returns 0 rows, appointments have wrong provider_id — a data bug)
SELECT COUNT(*) AS matched_appointments
FROM public.appointments a
JOIN public.provider_profiles pp ON pp.id = a.provider_id;
