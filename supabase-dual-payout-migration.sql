-- ============================================================
-- OpenCare — Dual Payout System Migration
-- Supports Stripe Connect payouts AND manual payouts
-- (Interac e-Transfer / Bank Transfer) with admin approval.
--
-- Run AFTER supabase-earnings-migration.sql
-- Safe to re-run (IF NOT EXISTS / DROP IF EXISTS guards).
-- ============================================================

-- ── 1. New ENUM types ─────────────────────────────────────────────────────────

-- payout_method: how the provider wants to receive funds
DO $$ BEGIN
  CREATE TYPE payout_method AS ENUM ('stripe', 'interac', 'bank_transfer');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- payout_request_status: lifecycle of a payout request
DO $$ BEGIN
  CREATE TYPE payout_request_status AS ENUM (
    'pending',     -- submitted, awaiting admin review (manual only)
    'approved',    -- admin approved, not yet sent
    'processing',  -- being transferred (Stripe: immediate, manual: in-bank)
    'paid',        -- funds sent to provider
    'rejected',    -- admin rejected the request
    'failed'       -- transfer failed (Stripe error or bank return)
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


-- ── 2. payout_requests table ─────────────────────────────────────────────────
-- Single source of truth for all payout events (both Stripe and manual).
-- Internal fee fields (platform_fee, stripe_fee) live ONLY in the payments
-- table. payout_requests only stores provider-visible amounts.

CREATE TABLE IF NOT EXISTS payout_requests (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id      UUID        NOT NULL REFERENCES provider_profiles(id) ON DELETE CASCADE,
  amount           NUMERIC(10,2) NOT NULL,                        -- net provider amount
  payout_method    payout_method NOT NULL,
  payout_status    payout_request_status NOT NULL DEFAULT 'pending',
  payout_details   JSONB,                                         -- method-specific details (see below)
  -- Stripe: { stripe_transfer_id }
  -- Interac: { interac_email }
  -- Bank: { bank_name, transit_number, institution_number, account_holder, account_last4 }
  requested_at     TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc', NOW()) NOT NULL,
  processed_at     TIMESTAMP WITH TIME ZONE,
  admin_notes      TEXT,
  reference_number TEXT,
  stripe_transfer_id TEXT,
  created_at       TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc', NOW()) NOT NULL
);

ALTER TABLE payout_requests ENABLE ROW LEVEL SECURITY;

-- Providers can read their own requests
DROP POLICY IF EXISTS "Providers can read their own payout_requests" ON payout_requests;
CREATE POLICY "Providers can read their own payout_requests"
  ON payout_requests FOR SELECT
  USING (provider_id = public.get_provider_id(auth.uid()));

-- Admins can read and update all requests
DROP POLICY IF EXISTS "Admins can manage all payout_requests" ON payout_requests;
CREATE POLICY "Admins can manage all payout_requests"
  ON payout_requests FOR ALL
  USING (public.is_admin());


-- ── 3. Link payments to payout_requests ─────────────────────────────────────
-- When a payout request is created, pending payments are linked to it so they
-- can't be double-counted in a second request.
-- On request paid → payments become 'completed'
-- On request rejected/failed → payments unlinked (available again)

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS payout_request_id UUID REFERENCES payout_requests(id);


-- ── 4. Extra Stripe tracking on provider_profiles ────────────────────────────

ALTER TABLE provider_profiles
  ADD COLUMN IF NOT EXISTS stripe_charges_enabled   BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS stripe_onboarding_complete BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS stripe_last_payout_at    TIMESTAMP WITH TIME ZONE;
-- Note: stripe_payouts_enabled was added in supabase-earnings-migration.sql


-- ── 5. Postgres trigger: auto-complete payments when payout is paid ───────────
-- Fires after payout_requests.payout_status changes.
--   → 'paid'           : marks linked payments 'completed', sets last_payout_at
--   → 'rejected|failed': unlinks payments so they become available again

CREATE OR REPLACE FUNCTION public.handle_payout_request_status_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Request paid: mark linked payments completed and record last payout timestamp
  IF NEW.payout_status = 'paid' AND OLD.payout_status <> 'paid' THEN
    UPDATE payments
    SET
      status = 'completed',
      stripe_transfer_id = COALESCE(NEW.stripe_transfer_id, stripe_transfer_id)
    WHERE payout_request_id = NEW.id
      AND status = 'pending';

    UPDATE provider_profiles
    SET stripe_last_payout_at = NOW()
    WHERE id = NEW.provider_id;
  END IF;

  -- Request rejected or failed: unlink payments so provider can try again
  IF NEW.payout_status IN ('rejected', 'failed')
     AND OLD.payout_status NOT IN ('rejected', 'failed') THEN
    UPDATE payments
    SET payout_request_id = NULL
    WHERE payout_request_id = NEW.id
      AND status = 'pending';
  END IF;

  RETURN NEW;
END;
$$;

GRANT EXECUTE ON FUNCTION public.handle_payout_request_status_change() TO postgres, service_role;

DROP TRIGGER IF EXISTS on_payout_request_status_change ON payout_requests;
CREATE TRIGGER on_payout_request_status_change
  AFTER UPDATE OF payout_status ON payout_requests
  FOR EACH ROW EXECUTE FUNCTION public.handle_payout_request_status_change();


-- ── 6. Admin can read provider names in payout_requests join ─────────────────
-- (provider_profiles already has an admin policy; this is a reminder/confirmation)
-- Admins can already read all provider_profiles via the existing
-- "Admins can read all provider profiles" policy — no new policy needed.


-- ── Verification queries ──────────────────────────────────────────────────────

-- 1. New columns on provider_profiles
SELECT column_name FROM information_schema.columns
WHERE  table_name = 'provider_profiles'
  AND  column_name IN ('stripe_charges_enabled', 'stripe_onboarding_complete', 'stripe_last_payout_at');

-- 2. New column on payments
SELECT column_name FROM information_schema.columns
WHERE  table_name = 'payments' AND column_name = 'payout_request_id';

-- 3. payout_requests exists
SELECT table_name FROM information_schema.tables
WHERE  table_schema = 'public' AND table_name = 'payout_requests';

-- 4. Trigger exists
SELECT trigger_name FROM information_schema.triggers
WHERE  event_object_table = 'payout_requests'
  AND  trigger_name = 'on_payout_request_status_change';

-- 5. payout_requests RLS policies
SELECT policyname, cmd FROM pg_policies
WHERE  schemaname = 'public' AND tablename = 'payout_requests'
ORDER  BY cmd, policyname;
