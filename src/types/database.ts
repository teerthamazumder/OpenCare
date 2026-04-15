export type UserRole = 'patient' | 'provider' | 'admin';

export interface User {
  id: string;
  email: string;
  role: UserRole;
  created_at: string;
}

export type ProviderType = 
  | 'doctor' 
  | 'nurse_practitioner' 
  | 'registered_nurse' 
  | 'dietitian' 
  | 'mental_health_counselor' 
  | 'home_support_worker';

export type VerificationStatus = 'pending' | 'approved' | 'rejected';

export interface PatientProfile {
  id: string;
  user_id: string;
  full_name: string;
  date_of_birth: string;
  province: string;
  health_card_number?: string; // Encrypted in DB
  emergency_contact_name?: string;
  emergency_contact_phone?: string;
  created_at: string;
}

export interface ProviderProfile {
  id: string;
  user_id: string;
  full_name: string;
  provider_type: ProviderType;
  specialty: string;
  license_number: string;
  province_licensed: string[];
  bio: string;
  profile_photo_url?: string;
  years_of_experience: number;
  consultation_fee: number;
  languages_spoken: string[];
  verification_status: VerificationStatus;
  rejection_reason?: string;
  stripe_account_id?: string;
  is_available_urgently: boolean;
  accepting_scheduled_bookings: boolean;
  created_at: string;
}

export type ConsultationType = 'video' | 'voice' | 'text';
export type AppointmentType = 'urgent' | 'scheduled';
export type AppointmentStatus =
  | 'pending'
  | 'accepted'
  | 'confirmed'
  | 'in_progress'
  | 'completed'
  | 'cancelled'
  | 'on_hold'
  | 'rejected';

export interface Appointment {
  id: string;
  patient_id: string;
  provider_id: string;
  scheduled_at: string;
  duration_minutes: number;
  consultation_type: ConsultationType;
  appointment_type: AppointmentType;
  status: AppointmentStatus;
  cancellation_reason?: string;
  patient_notes?: string;
  provider_reason?: string;
  created_at: string;
}

export interface Consultation {
  id: string;
  appointment_id: string;
  started_at: string;
  ended_at?: string;
  duration_minutes?: number;
  provider_notes?: string;
  daily_room_url?: string;
  recording_url?: string;
  created_at: string;
}

export interface Prescription {
  id: string;
  consultation_id: string;
  patient_id: string;
  provider_id: string;
  drug_name: string;
  dosage: string;
  frequency: string;
  duration_days: number;
  refills_allowed: number;
  instructions: string;
  pdf_storage_url?: string;
  issued_at: string;
  is_valid: boolean;
}
