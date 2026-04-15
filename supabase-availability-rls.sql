-- ============================================================
-- OpenCare: Provider Availability RLS Policies
-- Run this once in the Supabase SQL Editor.
--
-- The provider_availability table was created in the base schema
-- with RLS enabled but no policies defined. This migration adds
-- the required policies so providers can manage their own
-- availability slots via the app.
-- ============================================================

-- Providers can read their own availability
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'provider_availability'
      AND policyname = 'availability_provider_select'
  ) THEN
    EXECUTE $policy$
      CREATE POLICY availability_provider_select ON provider_availability
        FOR SELECT
        USING (provider_id = public.get_provider_id(auth.uid()))
    $policy$;
    RAISE NOTICE 'Created availability_provider_select policy';
  END IF;
END $$;

-- Providers can insert their own availability
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'provider_availability'
      AND policyname = 'availability_provider_insert'
  ) THEN
    EXECUTE $policy$
      CREATE POLICY availability_provider_insert ON provider_availability
        FOR INSERT
        WITH CHECK (provider_id = public.get_provider_id(auth.uid()))
    $policy$;
    RAISE NOTICE 'Created availability_provider_insert policy';
  END IF;
END $$;

-- Providers can update their own availability
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'provider_availability'
      AND policyname = 'availability_provider_update'
  ) THEN
    EXECUTE $policy$
      CREATE POLICY availability_provider_update ON provider_availability
        FOR UPDATE
        USING (provider_id = public.get_provider_id(auth.uid()))
        WITH CHECK (provider_id = public.get_provider_id(auth.uid()))
    $policy$;
    RAISE NOTICE 'Created availability_provider_update policy';
  END IF;
END $$;

-- Providers can delete their own availability
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'provider_availability'
      AND policyname = 'availability_provider_delete'
  ) THEN
    EXECUTE $policy$
      CREATE POLICY availability_provider_delete ON provider_availability
        FOR DELETE
        USING (provider_id = public.get_provider_id(auth.uid()))
    $policy$;
    RAISE NOTICE 'Created availability_provider_delete policy';
  END IF;
END $$;

-- Public (patients) can read active availability slots (needed for booking)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'provider_availability'
      AND policyname = 'availability_public_read_active'
  ) THEN
    EXECUTE $policy$
      CREATE POLICY availability_public_read_active ON provider_availability
        FOR SELECT
        USING (is_active = true)
    $policy$;
    RAISE NOTICE 'Created availability_public_read_active policy';
  END IF;
END $$;

-- ── Done ─────────────────────────────────────────────────────────────────────
-- After running this migration, providers can:
--   • Read, insert, update, delete their own availability rows
--   • The Schedule page "Availability" panel will work correctly
-- Patients can:
--   • Read active availability slots when browsing providers for booking
