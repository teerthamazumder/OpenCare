-- ============================================================
-- OpenCare — Definitive RLS Fix + Payment Proof Support
--
-- Fixes:
--   1. "infinite recursion detected in policy for relation
--      patient_profiles" — caused by get_patient_id() lacking
--      SECURITY DEFINER in the live database.
--   2. Missing INSERT policy on payments (patients can insert).
--   3. Adds proof_url column for patient-uploaded transfer proof.
--   4. Creates payment-proofs storage bucket with RLS.
--
-- Safe to re-run (idempotent).
-- Run in Supabase SQL Editor BEFORE testing booking flow.
-- ============================================================


-- ── PART 1: Fix all helper functions (SECURITY DEFINER) ──────────────────────
--
-- SECURITY DEFINER makes each function run as its owner (postgres),
-- bypassing RLS on the tables it queries.  This is what breaks the
-- recursion chain permanently.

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

-- provider_can_read_patient: checks provider access WITHOUT touching patient_profiles.
-- This is the key to eliminating the recursion chain in the provider SELECT policy.
CREATE OR REPLACE FUNCTION public.provider_can_read_patient(p_patient_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM   public.appointments     a
    JOIN   public.provider_profiles pp ON pp.id = a.provider_id
    WHERE  a.patient_id = p_patient_id
      AND  pp.user_id   = auth.uid()
  );
$$;
GRANT EXECUTE ON FUNCTION public.provider_can_read_patient(uuid) TO authenticated, anon;


-- ── PART 2: Verify SECURITY DEFINER is set ────────────────────────────────────
-- After running, confirm all four rows show is_security_definer = true.

SELECT
  proname        AS function_name,
  prosecdef      AS is_security_definer
FROM pg_proc
WHERE pronamespace = 'public'::regnamespace
  AND proname IN ('is_admin', 'get_patient_id', 'get_provider_id', 'provider_can_read_patient')
ORDER BY proname;


-- ── PART 3: Drop ALL policies on patient_profiles ────────────────────────────
-- Dynamically drops every policy so no legacy policy can re-introduce recursion.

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


-- ── PART 4: Recreate exactly FOUR clean patient_profiles policies ─────────────

-- Patients read their own row — auth.uid() touches no table, zero recursion risk.
CREATE POLICY "patient_profiles_select"
  ON public.patient_profiles
  FOR SELECT
  USING (auth.uid() = user_id);

-- Patients insert their own row during onboarding.
CREATE POLICY "patient_profiles_insert"
  ON public.patient_profiles
  FOR INSERT
  WITH CHECK (auth.uid() = user_id);

-- Patients update their own row (WITH CHECK blocks user_id hijacking).
CREATE POLICY "patient_profiles_update"
  ON public.patient_profiles
  FOR UPDATE
  USING     (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Providers can read patient profiles linked to their appointments.
-- provider_can_read_patient() is SECURITY DEFINER and queries ONLY
-- appointments + provider_profiles — patient_profiles is never touched.
CREATE POLICY "providers_can_read_appointment_patients"
  ON public.patient_profiles
  FOR SELECT
  USING (public.provider_can_read_patient(id));

-- NOTE: No admin SELECT policy.
-- Admin access uses the service-role key which bypasses RLS entirely.


-- ── PART 5: Ensure payments INSERT policy exists ──────────────────────────────
-- Without this, Pay & Book fails with "new row violates row-level security
-- policy for table payments".

DROP POLICY IF EXISTS "Patients can insert own payments" ON public.payments;
CREATE POLICY "Patients can insert own payments"
  ON public.payments
  FOR INSERT
  WITH CHECK (patient_id = public.get_patient_id(auth.uid()));


-- ── PART 6: Add proof_url column to payments ──────────────────────────────────
-- Stores the URL of the patient-uploaded transfer proof screenshot.
-- Distinct from receipt_url (which is the system-generated invoice PDF).

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS proof_url TEXT;


-- ── PART 7: Create payment-proofs storage bucket ─────────────────────────────
-- Public bucket — URLs are unguessable (UUID-based paths).
-- This lets admins view proofs without signed URL expiry issues.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'payment-proofs',
  'payment-proofs',
  true,
  5242880,  -- 5 MB per file
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf']
)
ON CONFLICT (id) DO NOTHING;


-- ── PART 8: Storage RLS policies for payment-proofs ──────────────────────────
-- Path convention: {auth.uid()}/{paymentId}.{ext}
-- The first folder segment must equal the uploader's user ID.

DROP POLICY IF EXISTS "Patients can upload payment proofs"  ON storage.objects;
DROP POLICY IF EXISTS "Patients can update own payment proofs" ON storage.objects;

CREATE POLICY "Patients can upload payment proofs"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'payment-proofs'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

CREATE POLICY "Patients can update own payment proofs"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'payment-proofs'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );


-- ── PART 9: Verification queries ─────────────────────────────────────────────

-- patient_profiles policies (expect exactly 4)
SELECT policyname, cmd
FROM   pg_policies
WHERE  schemaname = 'public' AND tablename = 'patient_profiles'
ORDER  BY cmd, policyname;

-- payments policies (expect: SELECT ×3, INSERT ×1, UPDATE ×1)
SELECT policyname, cmd
FROM   pg_policies
WHERE  schemaname = 'public' AND tablename = 'payments'
ORDER  BY cmd, policyname;

-- proof_url column present?
SELECT column_name, data_type
FROM   information_schema.columns
WHERE  table_name = 'payments' AND column_name = 'proof_url';
