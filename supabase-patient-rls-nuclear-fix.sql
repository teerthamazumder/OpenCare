-- ============================================================
-- OpenCare — patient_profiles RLS Nuclear Fix (definitive)
--
-- Root cause of "infinite recursion detected in policy for
-- relation patient_profiles":
--
--   Patient SELECT patient_profiles
--   → evaluates ALL SELECT policies, including
--     providers_can_read_appointment_patients
--   → that policy subquery hits appointments
--   → appointments_patient policy calls get_patient_id()
--   → get_patient_id() queries patient_profiles         ← loop
--
-- The fix: the provider policy must NEVER — directly or through
-- any call chain — query patient_profiles.  We do that by
-- wrapping the entire provider check in a SECURITY DEFINER
-- function that only touches appointments + provider_profiles.
--
-- Safe to re-run (idempotent).
-- ============================================================


-- ── STEP 1: Rebuild helper functions with explicit SECURITY DEFINER ───────────
-- These are used by other policies (appointments, etc.).  We recreate them
-- here to guarantee SECURITY DEFINER is set in the live database.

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


-- ── STEP 2: New provider-patient check function ───────────────────────────────
-- This function is SECURITY DEFINER and only queries appointments +
-- provider_profiles.  It NEVER queries patient_profiles.
-- That is what breaks the recursion loop permanently.
--
-- Logic: "does the current user (as a provider) have at least one
-- appointment whose patient_id matches the patient_profiles.id we
-- are checking access for?"

CREATE OR REPLACE FUNCTION public.provider_can_read_patient(p_patient_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM   public.appointments    a
    JOIN   public.provider_profiles pp ON pp.id = a.provider_id
    WHERE  a.patient_id  = p_patient_id
      AND  pp.user_id    = auth.uid()
  );
$$;
GRANT EXECUTE ON FUNCTION public.provider_can_read_patient(uuid) TO authenticated, anon;


-- ── STEP 3: Verify all helper functions are SECURITY DEFINER ─────────────────
-- Expected: is_security_definer = true for all four rows.

SELECT
  proname         AS function_name,
  prosecdef       AS is_security_definer,
  provolatile     AS volatility
FROM pg_proc
WHERE pronamespace = 'public'::regnamespace
  AND proname IN (
        'is_admin',
        'get_patient_id',
        'get_provider_id',
        'provider_can_read_patient'
      )
ORDER BY proname;


-- ── STEP 4: Drop EVERY policy on patient_profiles ────────────────────────────
-- Dynamic enumeration catches any mystery policies added outside these files.

DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM   pg_policies
    WHERE  schemaname = 'public'
      AND  tablename  = 'patient_profiles'
  LOOP
    EXECUTE format(
      'DROP POLICY IF EXISTS %I ON public.patient_profiles',
      pol.policyname
    );
    RAISE NOTICE 'Dropped policy: %', pol.policyname;
  END LOOP;
END;
$$;


-- ── STEP 5: Recreate exactly FOUR clean policies ──────────────────────────────

-- 5a. Patient reads their own row (auth.uid() never queries any table)
CREATE POLICY "patient_profiles_select"
  ON public.patient_profiles
  FOR SELECT
  USING (auth.uid() = user_id);

-- 5b. Patient inserts their own row (onboarding / Complete Profile)
CREATE POLICY "patient_profiles_insert"
  ON public.patient_profiles
  FOR INSERT
  WITH CHECK (auth.uid() = user_id);

-- 5c. Patient updates their own row (WITH CHECK blocks user_id hijacking)
CREATE POLICY "patient_profiles_update"
  ON public.patient_profiles
  FOR UPDATE
  USING     (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 5d. Provider reads patient profiles linked to their appointments.
--     provider_can_read_patient() is SECURITY DEFINER and queries ONLY
--     appointments + provider_profiles — no patient_profiles reference,
--     no recursion possible.
CREATE POLICY "providers_can_read_appointment_patients"
  ON public.patient_profiles
  FOR SELECT
  USING (public.provider_can_read_patient(id));

-- NOTE: No admin SELECT policy here.
-- Admin access uses the Supabase service-role key which bypasses RLS
-- entirely.  An admin policy that calls is_admin() can re-introduce a
-- recursion chain if is_admin() ever touches patient_profiles.  Don't add one.


-- ── STEP 6: Verify final state ────────────────────────────────────────────────
-- Expected: exactly 4 rows.
--
-- policyname                              | cmd
-- ----------------------------------------+--------
-- patient_profiles_insert                 | INSERT
-- providers_can_read_appointment_patients | SELECT
-- patient_profiles_select                 | SELECT
-- patient_profiles_update                 | UPDATE

SELECT policyname, cmd
FROM   pg_policies
WHERE  schemaname = 'public'
  AND  tablename  = 'patient_profiles'
ORDER  BY cmd, policyname;
