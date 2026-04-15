-- OpenCare Supabase Schema & RLS Policies
-- Primary Province: Newfoundland and Labrador, Canada
-- Platform Fee: 19%

-- 1. ENUMS
CREATE TYPE user_role AS ENUM ('patient', 'provider', 'admin');
CREATE TYPE provider_type AS ENUM ('doctor', 'nurse_practitioner', 'registered_nurse', 'dietitian', 'mental_health_counselor', 'home_support_worker');
CREATE TYPE verification_status AS ENUM ('pending', 'approved', 'rejected');
CREATE TYPE consultation_type AS ENUM ('video', 'voice', 'text');
CREATE TYPE appointment_type AS ENUM ('urgent', 'scheduled');
CREATE TYPE appointment_status AS ENUM ('pending', 'confirmed', 'in_progress', 'completed', 'cancelled');
CREATE TYPE payment_status AS ENUM ('pending', 'completed', 'refunded', 'failed');
CREATE TYPE document_type AS ENUM ('medical_license', 'liability_insurance', 'government_id');

-- 2. TABLES

-- Users Table (Extends Auth.Users)
CREATE TABLE users (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT UNIQUE NOT NULL,
  role user_role NOT NULL DEFAULT 'patient',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- Patient Profiles
CREATE TABLE patient_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  date_of_birth DATE NOT NULL,
  province TEXT NOT NULL DEFAULT 'Newfoundland and Labrador',
  health_card_number TEXT, -- PRIVACY: Should be encrypted at application level
  emergency_contact_name TEXT,
  emergency_contact_phone TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
  UNIQUE(user_id)
);

-- Provider Profiles
CREATE TABLE provider_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  provider_type provider_type NOT NULL,
  specialty TEXT NOT NULL,
  license_number TEXT NOT NULL,
  province_licensed TEXT[] NOT NULL,
  bio TEXT,
  profile_photo_url TEXT,
  years_of_experience INTEGER DEFAULT 0,
  consultation_fee NUMERIC(10, 2) DEFAULT 0.00,
  languages_spoken TEXT[] DEFAULT '{}',
  verification_status verification_status DEFAULT 'pending',
  rejection_reason TEXT,
  stripe_account_id TEXT,
  is_available_urgently BOOLEAN DEFAULT false,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
  UNIQUE(user_id)
);

-- Provider Documents
CREATE TABLE provider_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id UUID NOT NULL REFERENCES provider_profiles(id) ON DELETE CASCADE,
  document_type document_type NOT NULL,
  storage_url TEXT NOT NULL,
  uploaded_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
  verified BOOLEAN DEFAULT false
);

-- Provider Availability
CREATE TABLE provider_availability (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id UUID NOT NULL REFERENCES provider_profiles(id) ON DELETE CASCADE,
  day_of_week INTEGER NOT NULL CHECK (day_of_week >= 0 AND day_of_week <= 6),
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  is_active BOOLEAN DEFAULT true
);

-- Appointments
CREATE TABLE appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES patient_profiles(id) ON DELETE CASCADE,
  provider_id UUID NOT NULL REFERENCES provider_profiles(id) ON DELETE CASCADE,
  scheduled_at TIMESTAMP WITH TIME ZONE NOT NULL,
  duration_minutes INTEGER NOT NULL DEFAULT 30,
  consultation_type consultation_type NOT NULL,
  appointment_type appointment_type NOT NULL,
  status appointment_status DEFAULT 'pending',
  cancellation_reason TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- Consultations
CREATE TABLE consultations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id UUID NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  started_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()),
  ended_at TIMESTAMP WITH TIME ZONE,
  duration_minutes INTEGER,
  provider_notes TEXT, -- PRIVACY: Sensitive health data
  daily_room_url TEXT,
  recording_url TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- Prescriptions
CREATE TABLE prescriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  consultation_id UUID NOT NULL REFERENCES consultations(id) ON DELETE CASCADE,
  patient_id UUID NOT NULL REFERENCES patient_profiles(id) ON DELETE CASCADE,
  provider_id UUID NOT NULL REFERENCES provider_profiles(id) ON DELETE CASCADE,
  drug_name TEXT NOT NULL,
  dosage TEXT NOT NULL,
  frequency TEXT NOT NULL,
  duration_days INTEGER NOT NULL,
  refills_allowed INTEGER DEFAULT 0,
  instructions TEXT,
  pdf_storage_url TEXT,
  issued_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
  is_valid BOOLEAN DEFAULT true
);

-- Payments
CREATE TABLE payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id UUID NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  patient_id UUID NOT NULL REFERENCES patient_profiles(id) ON DELETE CASCADE,
  provider_id UUID NOT NULL REFERENCES provider_profiles(id) ON DELETE CASCADE,
  gross_amount NUMERIC(10, 2) NOT NULL,
  platform_fee NUMERIC(10, 2) NOT NULL,
  provider_payout NUMERIC(10, 2) NOT NULL,
  stripe_payment_intent_id TEXT,
  stripe_transfer_id TEXT,
  status payment_status DEFAULT 'pending',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- Reviews
CREATE TABLE reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  consultation_id UUID NOT NULL REFERENCES consultations(id) ON DELETE CASCADE,
  patient_id UUID NOT NULL REFERENCES patient_profiles(id) ON DELETE CASCADE,
  provider_id UUID NOT NULL REFERENCES provider_profiles(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
  comment TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- Notifications
CREATE TABLE notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read BOOLEAN DEFAULT false,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- Platform Settings
CREATE TABLE platform_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key TEXT UNIQUE NOT NULL,
  value TEXT NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- 3. ROW LEVEL SECURITY (RLS)

-- Enable RLS on all tables
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE provider_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE provider_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE provider_availability ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE consultations ENABLE ROW LEVEL SECURITY;
ALTER TABLE prescriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_settings ENABLE ROW LEVEL SECURITY;

-- POLICIES

-- Helper functions
-- IMPORTANT: ALL three must be SECURITY DEFINER + STABLE + explicit search_path.
-- Without SECURITY DEFINER they run under the caller's RLS context, causing
-- cross-table policy loops (e.g. is_admin → users → is_admin → ...).
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.users WHERE id = auth.uid() AND role = 'admin');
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

-- Users
CREATE POLICY "Users can read their own data" ON users FOR SELECT USING (auth.uid() = id);
CREATE POLICY "Admins can read all users" ON users FOR SELECT USING (public.is_admin());

-- Patient Profiles
-- THREE policies only. auth.uid() = user_id is a built-in JWT read — it
-- queries NO table and CANNOT recurse.  No admin SELECT policy here;
-- admin access goes through the service-role key which bypasses RLS.
CREATE POLICY "patient_profiles_select" ON patient_profiles
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "patient_profiles_insert" ON patient_profiles
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "patient_profiles_update" ON patient_profiles
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Provider Profiles
CREATE POLICY "Public can read approved provider profiles" ON provider_profiles FOR SELECT USING (verification_status = 'approved');
CREATE POLICY "Providers can read/write their own profile" ON provider_profiles FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Admins can read all provider profiles" ON provider_profiles FOR ALL USING (public.is_admin());

-- Provider Documents
CREATE POLICY "Providers can read/write their own documents" ON provider_documents FOR ALL USING (
  provider_id = public.get_provider_id(auth.uid())
);
CREATE POLICY "Admins can read all provider documents" ON provider_documents FOR ALL USING (public.is_admin());

-- Appointments (use helper functions to avoid recursion)
CREATE POLICY "appointments_patient" ON appointments FOR ALL
  USING (patient_id = public.get_patient_id(auth.uid()));
CREATE POLICY "appointments_provider" ON appointments FOR ALL
  USING (provider_id = public.get_provider_id(auth.uid()));
CREATE POLICY "Admins can read all appointments" ON appointments FOR SELECT USING (public.is_admin());

-- Consultations
CREATE POLICY "consultations_patient" ON consultations FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM appointments
    WHERE id = consultations.appointment_id
    AND patient_id = public.get_patient_id(auth.uid())
  ));
CREATE POLICY "consultations_provider" ON consultations FOR ALL
  USING (EXISTS (
    SELECT 1 FROM appointments
    WHERE id = consultations.appointment_id
    AND provider_id = public.get_provider_id(auth.uid())
  ));
CREATE POLICY "Admins can read all consultations" ON consultations FOR SELECT USING (public.is_admin());

-- Prescriptions
CREATE POLICY "Patients can read their own prescriptions" ON prescriptions FOR SELECT USING (
  patient_id = public.get_patient_id(auth.uid())
);
CREATE POLICY "Providers can read/write their own prescriptions" ON prescriptions FOR ALL USING (
  provider_id = public.get_provider_id(auth.uid())
);
CREATE POLICY "Admins can read all prescriptions" ON prescriptions FOR SELECT USING (public.is_admin());

-- Payments
CREATE POLICY "Patients can read their own payments" ON payments FOR SELECT USING (
  patient_id = public.get_patient_id(auth.uid())
);
CREATE POLICY "Providers can read their own payments" ON payments FOR SELECT USING (
  provider_id = public.get_provider_id(auth.uid())
);
CREATE POLICY "Admins can read all payments" ON payments FOR SELECT USING (public.is_admin());

-- Reviews
CREATE POLICY "Patients can read/write their own reviews" ON reviews FOR ALL USING (
  patient_id = public.get_patient_id(auth.uid())
);
CREATE POLICY "Public can read all reviews" ON reviews FOR SELECT USING (true);

-- Notifications
CREATE POLICY "Users can read/write their own notifications" ON notifications FOR ALL USING (user_id = auth.uid());

-- Platform Settings
CREATE POLICY "Public can read platform settings" ON platform_settings FOR SELECT USING (true);
CREATE POLICY "Admins can write platform settings" ON platform_settings FOR ALL USING (public.is_admin());

-- 4. STORAGE

-- Create provider-documents bucket (private — verification docs only)
INSERT INTO storage.buckets (id, name, public)
VALUES ('provider-documents', 'provider-documents', false)
ON CONFLICT DO NOTHING;

-- Storage RLS: providers can upload/update files inside their own folder (user_id/)
CREATE POLICY "Providers can upload own documents" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'provider-documents'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "Providers can update own documents" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'provider-documents'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "Providers can read own documents" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'provider-documents'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "Admins can read all provider documents" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'provider-documents'
    AND public.is_admin()
  );

-- 5. FUNCTIONS & TRIGGERS

-- Automatically create a user record in the 'users' table when a new user signs up via Supabase Auth
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
  user_role_value user_role;
BEGIN
  BEGIN
    user_role_value := COALESCE((new.raw_user_meta_data->>'role')::user_role, 'patient');
  EXCEPTION WHEN OTHERS THEN
    user_role_value := 'patient';
  END;

  INSERT INTO public.users (id, email, role)
  VALUES (new.id, new.email, user_role_value)
  ON CONFLICT (id) DO NOTHING;

  RETURN new;
EXCEPTION WHEN OTHERS THEN
  RAISE LOG 'handle_new_user error: %', SQLERRM;
  RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

GRANT EXECUTE ON FUNCTION public.handle_new_user() TO postgres, service_role;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
