-- ============================================================
-- OpenCare — patient_profiles RLS Clean Reset
-- Fixes: "infinite recursion detected in policy for relation patient_profiles"
--
-- Root cause: get_patient_id() lost SECURITY DEFINER, causing this loop:
--   patient_profiles SELECT
--   → providers_can_read_appointment_patients (queries appointments)
--   → appointments_patient policy (calls get_patient_id)
--   → get_patient_id (without SECURITY DEFINER, runs under caller RLS)
--   → patient_profiles SELECT  ← infinite recursion
--
-- Fix: guarantee SECURITY DEFINER on all helpers, then rebuild all
--       patient_profiles policies from scratch.
--
-- Safe to re-run (idempotent).
-- ============================================================


-- ── STEP 1: Rebuild ALL helper functions with explicit SECURITY DEFINER ───────
--
-- SECURITY DEFINER means the function runs as its owner (postgres/admin),
-- which bypasses RLS entirely. This breaks every potential recursion loop.
-- We recreate all three regardless — the CREATE OR REPLACE is idempotent.

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users WHERE id = auth.uid() AND role = 'admin'
  );
$$;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, anon;

-- get_patient_id: queries patient_profiles — MUST be SECURITY DEFINER
-- so it never triggers patient_profiles RLS from within a patient_profiles policy.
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

-- get_provider_id: queries provider_profiles — SECURITY DEFINER for consistency.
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


-- ── STEP 2: Verify helper functions are SECURITY DEFINER ─────────────────────
-- Expected: is_security_definer = true for all three rows.
-- Read this output before continuing.

SELECT
  proname          AS function_name,
  prosecdef        AS is_security_definer,
  provolatile      AS volatility   -- 's' = STABLE (correct)
FROM pg_proc
WHERE pronamespace = 'public'::regnamespace
  AND proname IN ('is_admin', 'get_patient_id', 'get_provider_id')
ORDER BY proname;


-- ── STEP 3: Drop EVERY policy on patient_profiles ────────────────────────────
-- Dynamic DROP catches any mystery policies created outside these migration files.

DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'patient_profiles'
  LOOP
    EXECUTE format(
      'DROP POLICY IF EXISTS %I ON public.patient_profiles',
      pol.policyname
    );
    RAISE NOTICE 'Dropped policy: %', pol.policyname;
  END LOOP;
END;
$$;


-- ── STEP 4: Recreate exactly FOUR safe policies ───────────────────────────────
--
-- auth.uid() is a lightweight JWT read — it queries NO table and CANNOT recurse.
-- get_provider_id() is SECURITY DEFINER — it bypasses RLS on provider_profiles.
-- The subquery in providers_can_read_appointment_patients goes to appointments,
-- which calls get_patient_id (SECURITY DEFINER) — bypasses RLS on patient_profiles.
-- No recursion is possible in this configuration.

-- 4a. Patients read their own profile
CREATE POLICY "patient_profiles_select"
  ON public.patient_profiles
  FOR SELECT
  USING (auth.uid() = user_id);

-- 4b. Patients insert their own profile (onboarding)
CREATE POLICY "patient_profiles_insert"
  ON public.patient_profiles
  FOR INSERT
  WITH CHECK (auth.uid() = user_id);

-- 4c. Patients update their own profile (WITH CHECK blocks user_id changes)
CREATE POLICY "patient_profiles_update"
  ON public.patient_profiles
  FOR UPDATE
  USING    (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 4d. Providers can read patient profiles linked to their appointments.
--     Safe because:
--       - get_provider_id() is SECURITY DEFINER → bypasses RLS
--       - The appointments subquery triggers appointments_patient policy,
--         which calls get_patient_id() — also SECURITY DEFINER → no loop.
--     NOT recursive.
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

-- NOTE: No admin SELECT policy on patient_profiles.
-- Admin access uses the Supabase service-role key, which bypasses RLS entirely.
-- Adding an admin policy here that calls is_admin() → users → (anything that
-- could chain back) is how this class of bugs is introduced. Do not add one.


-- ── STEP 5: Verify result ─────────────────────────────────────────────────────
-- Expected output: exactly 4 rows.
--
-- policyname                              | cmd
-- ----------------------------------------+--------
-- patient_profiles_insert                 | INSERT
-- providers_can_read_appointment_patients | SELECT
-- patient_profiles_select                 | SELECT
-- patient_profiles_update                 | UPDATE

SELECT policyname, cmd
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'patient_profiles'
ORDER BY cmd, policyname;
