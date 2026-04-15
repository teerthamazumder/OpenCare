-- ============================================================
-- OpenCare — Allow providers to read patient profiles
-- for appointments where they are the assigned provider.
--
-- Run this in the Supabase SQL editor.
-- Also required: enable Realtime on the `appointments` table
-- in Supabase Dashboard → Database → Replication.
-- ============================================================

-- Providers can SELECT patient profiles for their own appointments.
-- No recursion risk because get_provider_id() is SECURITY DEFINER
-- and reads provider_profiles without triggering any RLS chain.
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

-- Verify: should now show 4 policies on patient_profiles
SELECT policyname, cmd
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename  = 'patient_profiles'
ORDER BY cmd, policyname;
