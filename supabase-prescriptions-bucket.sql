-- ─────────────────────────────────────────────────────────────────────────────
-- Prescriptions storage bucket + RLS policies
--
-- Run this in the Supabase SQL Editor (Dashboard → SQL Editor → New query).
-- The bucket is PRIVATE (no anonymous access). Access is controlled by the
-- RLS policies below which verify that the requesting user is either:
--   • the provider who issued the prescription, or
--   • the patient the prescription belongs to, or
--   • an admin.
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Create the bucket (safe to re-run)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'prescriptions',
  'prescriptions',
  false,                          -- private: no public URL access
  10485760,                       -- 10 MB limit per file
  ARRAY['application/pdf', 'image/png', 'image/jpeg', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;


-- ─── RLS policies ─────────────────────────────────────────────────────────────

-- 2. Providers can upload prescription PDFs they generate
--    (any approved provider with a provider_profiles row may insert)
CREATE POLICY "Providers can upload prescription PDFs"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'prescriptions'
    AND EXISTS (
      SELECT 1 FROM public.provider_profiles
      WHERE user_id = auth.uid()
    )
  );

-- 3. Providers can read PDFs for prescriptions they issued
CREATE POLICY "Providers can read own prescription PDFs"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'prescriptions'
    AND EXISTS (
      SELECT 1
      FROM public.prescriptions p
      JOIN public.provider_profiles pp ON pp.id = p.provider_id
      WHERE pp.user_id = auth.uid()
        AND p.pdf_storage_url = name
    )
  );

-- 4. Patients can read PDFs for their own prescriptions
CREATE POLICY "Patients can read own prescription PDFs"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'prescriptions'
    AND EXISTS (
      SELECT 1
      FROM public.prescriptions p
      JOIN public.patient_profiles pat ON pat.id = p.patient_id
      WHERE pat.user_id = auth.uid()
        AND p.pdf_storage_url = name
    )
  );

-- 5. Admins can read all prescription PDFs
CREATE POLICY "Admins can read all prescription PDFs"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'prescriptions'
    AND public.is_admin()
  );
