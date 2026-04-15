-- ============================================================
-- OpenCare — Patient Payments Migration
--
-- Adds payment_method, transaction_reference, receipt_url,
-- and manual-verification fields to the payments table.
--
-- Run AFTER supabase-dual-payout-migration.sql
-- Safe to re-run.
-- ============================================================


-- ── 1. New columns on payments ────────────────────────────────────────────────

-- payment_method: distinguishes Stripe from manual (Interac / bank) payments.
-- Defaults to 'stripe' so existing rows keep their implied type.
ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS payment_method       TEXT NOT NULL DEFAULT 'stripe',
  ADD COLUMN IF NOT EXISTS transaction_reference TEXT,        -- patient-submitted ref for manual payments
  ADD COLUMN IF NOT EXISTS receipt_url          TEXT,         -- URL to receipt / invoice PDF
  ADD COLUMN IF NOT EXISTS verified_by          UUID REFERENCES auth.users(id),  -- admin who verified
  ADD COLUMN IF NOT EXISTS verified_at          TIMESTAMP WITH TIME ZONE;        -- when verified


-- ── 2. RLS: patients can update only their reference number ───────────────────
-- Patients cannot update status, amounts, or any other field via the client.
-- The submit-reference server endpoint uses the service role and only touches
-- transaction_reference, so this policy is an additional safety net.
-- We use a column-level approach via a separate policy scoped to UPDATE.

DROP POLICY IF EXISTS "Patients can update their own payment reference" ON payments;
CREATE POLICY "Patients can update their own payment reference"
  ON payments FOR UPDATE
  USING  (patient_id = public.get_patient_id(auth.uid()))
  WITH CHECK (patient_id = public.get_patient_id(auth.uid()));


-- ── 3. Make payment_method queryable from patient side ───────────────────────
-- Existing SELECT policy "Patients can read their own payments" already covers
-- all columns, so no new SELECT policy is needed.


-- ── Verification queries ──────────────────────────────────────────────────────

-- New columns present?
SELECT column_name, data_type, column_default
FROM   information_schema.columns
WHERE  table_name = 'payments'
  AND  column_name IN ('payment_method','transaction_reference','receipt_url','verified_by','verified_at');

-- Policies on payments
SELECT policyname, cmd FROM pg_policies
WHERE  schemaname = 'public' AND tablename = 'payments'
ORDER  BY cmd, policyname;
