-- ============================================================
-- OpenCare — Earnings & Payouts Migration
--
-- Adds:
--   1. stripe_payouts_enabled to provider_profiles
--   2. stripe_fee column to payments (internal, never shown to providers)
--   3. Partial unique index on payments.stripe_payment_intent_id
--   4. payout_transfers table (tracks each provider cash-out)
--   5. RLS policy so providers can read patient names on their appointments
--
-- Safe to re-run (IF NOT EXISTS / IF NOT EXISTS guards throughout).
-- Run in Supabase SQL Editor as the postgres / service role.
-- ============================================================


-- ── 1. stripe_payouts_enabled on provider_profiles ───────────────────────────
--
-- Tracks whether Stripe has enabled payouts for the connected Express account.
-- Updated via the `account.updated` webhook.

ALTER TABLE provider_profiles
  ADD COLUMN IF NOT EXISTS stripe_payouts_enabled BOOLEAN NOT NULL DEFAULT false;


-- ── 2. stripe_fee on payments (internal only) ────────────────────────────────
--
-- Stores the estimated Stripe processing fee for internal accounting.
-- NEVER exposed on provider-facing UI.

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS stripe_fee NUMERIC(10,2) NOT NULL DEFAULT 0.00;


-- ── 3. Partial unique index on payments.stripe_payment_intent_id ─────────────
--
-- Allows idempotent webhook handling: if Stripe replays a payment_intent.succeeded
-- event, we skip the duplicate insert rather than creating a second payment row.
-- Partial so it ignores rows where stripe_payment_intent_id IS NULL (manual/test rows).

CREATE UNIQUE INDEX IF NOT EXISTS payments_stripe_pi_idx
  ON payments(stripe_payment_intent_id)
  WHERE stripe_payment_intent_id IS NOT NULL;


-- ── 4. payout_transfers table ────────────────────────────────────────────────
--
-- Records every time a provider cashes out (Stripe Transfer from platform → provider).
-- One row per Cash Out action. Admin can see all; providers see only their own.

CREATE TABLE IF NOT EXISTS payout_transfers (
  id                 UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id        UUID        NOT NULL REFERENCES provider_profiles(id) ON DELETE CASCADE,
  stripe_transfer_id TEXT        UNIQUE,
  amount             NUMERIC(10,2) NOT NULL,
  currency           TEXT        NOT NULL DEFAULT 'cad',
  status             TEXT        NOT NULL DEFAULT 'pending', -- pending | paid | failed
  created_at         TIMESTAMP WITH TIME ZONE
                                DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

ALTER TABLE payout_transfers ENABLE ROW LEVEL SECURITY;

-- Providers can read their own payout history
DROP POLICY IF EXISTS "Providers can read their own payout_transfers" ON payout_transfers;
CREATE POLICY "Providers can read their own payout_transfers"
  ON payout_transfers FOR SELECT
  USING (provider_id = public.get_provider_id(auth.uid()));

-- Admins can read all
DROP POLICY IF EXISTS "Admins can read all payout_transfers" ON payout_transfers;
CREATE POLICY "Admins can read all payout_transfers"
  ON payout_transfers FOR SELECT
  USING (public.is_admin());


-- ── 5. Provider read of patient names ────────────────────────────────────────
--
-- IMPORTANT: the patient_profiles provider-read policy is managed by
-- supabase-patient-rls-nuclear-fix.sql (uses a SECURITY DEFINER function to
-- avoid infinite recursion).  Do NOT recreate it here.  The original direct
-- EXISTS version caused a recursion loop and has been removed from this file.


-- ── Verification queries (run after migration to confirm) ────────────────────

-- 1. New columns on provider_profiles
SELECT column_name, data_type, column_default
FROM   information_schema.columns
WHERE  table_name = 'provider_profiles'
  AND  column_name = 'stripe_payouts_enabled';

-- 2. New column on payments
SELECT column_name, data_type, column_default
FROM   information_schema.columns
WHERE  table_name = 'payments'
  AND  column_name = 'stripe_fee';

-- 3. payout_transfers exists
SELECT table_name FROM information_schema.tables
WHERE  table_schema = 'public' AND table_name = 'payout_transfers';

-- 4. All payments policies (expect 4: 3 SELECT + 1 INSERT)
SELECT policyname, cmd FROM pg_policies
WHERE  schemaname = 'public' AND tablename = 'payments'
ORDER  BY cmd, policyname;

-- 5. payout_transfers policies (expect 2 SELECT)
SELECT policyname, cmd FROM pg_policies
WHERE  schemaname = 'public' AND tablename = 'payout_transfers'
ORDER  BY cmd, policyname;

-- 6. patient_profiles policies (should now include the provider read policy)
SELECT policyname FROM pg_policies
WHERE  schemaname = 'public' AND tablename = 'patient_profiles'
ORDER  BY policyname;
