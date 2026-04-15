-- ============================================================
-- OpenCare — RLS Nuclear Fix: patient_profiles recursion
-- Run STEP A first (diagnostic), read the output, then run STEP B.
-- ============================================================


-- ══════════════════════════════════════════════════════════════
-- STEP A  — Diagnostic (run this first, read the output)
-- ══════════════════════════════════════════════════════════════

-- A1. See every policy currently on patient_profiles
SELECT
  policyname,
  cmd,
  qual       AS using_expr,
  with_check AS check_expr
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename  = 'patient_profiles'
ORDER BY cmd, policyname;

-- A2. Confirm whether is_admin() is SECURITY DEFINER
SELECT
  proname          AS function_name,
  prosecdef        AS is_security_definer,   -- must be TRUE
  provolatile      AS volatility             -- should be 's' (stable)
FROM pg_proc
WHERE pronamespace = 'public'::regnamespace
  AND proname IN ('is_admin', 'get_patient_id', 'get_provider_id');

-- ══════════════════════════════════════════════════════════════
-- STEP B  — Nuclear fix  (run this AFTER reading the diagnostic)
-- ══════════════════════════════════════════════════════════════
-- Strategy: zero function calls, zero subqueries on patient_profiles.
-- Admins reach patient data via the service-role key (bypasses RLS),
-- NOT via a SELECT policy that could recurse.
-- ══════════════════════════════════════════════════════════════


-- ── B1. Rebuild helper functions with explicit SECURITY DEFINER ──────────────
-- Even if they were already SECURITY DEFINER this is idempotent.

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


-- ── B2. Drop EVERY policy on patient_profiles ────────────────────────────────
-- We use a DO block so we can enumerate them from pg_policies dynamically
-- (catches any policy name we haven't anticipated).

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


-- ── B3. Recreate exactly THREE policies — NO function calls, NO subqueries ───
--
-- auth.uid() is a lightweight built-in that reads the current JWT; it does
-- NOT query any table and CANNOT recurse.  These three policies are the only
-- ones that will ever exist on patient_profiles after this script runs.

-- Patients read their own profile
CREATE POLICY "patient_profiles_select"
  ON public.patient_profiles
  FOR SELECT
  USING (auth.uid() = user_id);

-- Patients insert their own profile (onboarding)
CREATE POLICY "patient_profiles_insert"
  ON public.patient_profiles
  FOR INSERT
  WITH CHECK (auth.uid() = user_id);

-- Patients update their own profile; WITH CHECK blocks changing user_id
CREATE POLICY "patient_profiles_update"
  ON public.patient_profiles
  FOR UPDATE
  USING    (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- NOTE: No admin SELECT policy.
-- Admins use the Supabase service-role key which bypasses RLS entirely.
-- Never put an admin policy here that calls is_admin() or any function
-- that reads patient_profiles — that is the source of the recursion.


-- ── B4. Verify the result ────────────────────────────────────────────────────
-- Expected output: exactly 3 rows.
-- policyname                  | cmd
-- ----------------------------+--------
-- patient_profiles_insert     | INSERT
-- patient_profiles_select     | SELECT
-- patient_profiles_update     | UPDATE

SELECT policyname, cmd
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'patient_profiles'
ORDER BY cmd;
