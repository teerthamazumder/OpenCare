import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { supabase } from '@/src/lib/supabase';
import { useAuth } from '@/src/lib/auth-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { toast } from 'sonner';
import { Loader2, Upload, CheckCircle2, AlertCircle } from 'lucide-react';
import { ProviderType } from '@/src/types/database';

const onboardingSchema = z.object({
  full_name: z.string().min(2, 'Full name is required'),
  provider_type: z.enum(['doctor', 'nurse_practitioner', 'registered_nurse', 'dietitian', 'mental_health_counselor', 'home_support_worker'] as const),
  specialty: z.string().min(2, 'Specialty is required'),
  license_number: z.string().min(2, 'License number is required'),
  province_licensed: z.array(z.string()).min(1, 'Select at least one province'),
  bio: z.string().min(50, 'Bio must be at least 50 characters'),
  years_of_experience: z.coerce.number().min(0),
  consultation_fee: z.coerce.number().min(0),
  languages_spoken: z.array(z.string()).min(1, 'Select at least one language'),
});

type OnboardingValues = z.infer<typeof onboardingSchema>;

const PROVINCES = [
  'Newfoundland and Labrador',
  'Nova Scotia',
  'Prince Edward Island',
  'New Brunswick',
  'Quebec',
  'Ontario',
  'Manitoba',
  'Saskatchewan',
  'Alberta',
  'British Columbia',
];

const LANGUAGES = ['English', 'French', 'Spanish', 'Mandarin', 'Arabic', 'Hindi', 'Punjabi'];

export default function Onboarding() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [documents, setDocuments] = useState<{ [key: string]: File | null }>({
    medical_license: null,
    liability_insurance: null,
    government_id: null,
  });

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    trigger,
    formState: { errors },
  } = useForm<OnboardingValues>({
    resolver: zodResolver(onboardingSchema) as any,
    defaultValues: {
      full_name: '',
      provider_type: 'doctor',
      specialty: '',
      license_number: '',
      province_licensed: ['Newfoundland and Labrador'],
      bio: '',
      years_of_experience: 1,
      consultation_fee: 50,
      languages_spoken: ['English'],
    },
  });

  const selectedProvinces = watch('province_licensed');
  const selectedLanguages = watch('languages_spoken');

  const handleFileChange = (type: string, e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setDocuments(prev => ({ ...prev, [type]: e.target.files![0] }));
    }
  };

  const uploadDocument = async (providerId: string, documentType: string, file: File) => {
    // Upload to 'provider-documents' bucket using user.id/documentType as the path
    const { data, error } = await supabase.storage
      .from('provider-documents')
      .upload(`${user!.id}/${documentType}`, file, { upsert: true });

    if (error) throw new Error(`Failed to upload ${documentType}: ${error.message}`);

    console.log(`Uploaded ${documentType}:`, data);

    // Remove any existing record for this provider+type, then insert fresh
    await supabase
      .from('provider_documents')
      .delete()
      .eq('provider_id', providerId)
      .eq('document_type', documentType);

    const { error: dbError } = await supabase
      .from('provider_documents')
      .insert({
        provider_id: providerId,
        document_type: documentType,
        storage_url: data.path,
      });

    if (dbError) throw new Error(`Failed to save ${documentType} record: ${dbError.message}`);
  };

  const onSubmit = async (values: OnboardingValues) => {
    if (!user) return;

    if (!documents.medical_license || !documents.liability_insurance || !documents.government_id) {
      toast.error('Please upload all required documents');
      return;
    }

    setIsLoading(true);
    try {
      // Step 1: Create or update provider profile with verification_status = 'pending'
      const { data: profile, error: profileError } = await supabase
        .from('provider_profiles')
        .upsert(
          {
            user_id: user.id,
            ...values,
            verification_status: 'pending',
          },
          { onConflict: 'user_id' }
        )
        .select()
        .single();

      if (profileError) throw new Error(`Profile save failed: ${profileError.message}`);

      console.log('Provider profile saved:', profile);

      // Step 2: Upload all 3 documents to Supabase Storage
      setIsUploading(true);
      await Promise.all([
        uploadDocument(profile.id, 'medical_license', documents.medical_license!),
        uploadDocument(profile.id, 'liability_insurance', documents.liability_insurance!),
        uploadDocument(profile.id, 'government_id', documents.government_id!),
      ]);

      // Step 3: Confirm verification_status is 'pending' (already set above, explicit update for clarity)
      const { error: statusError } = await supabase
        .from('provider_profiles')
        .update({ verification_status: 'pending' })
        .eq('user_id', user.id);

      if (statusError) throw new Error(`Status update failed: ${statusError.message}`);

      toast.success('Application submitted! Your documents are under review.');

      // Step 4: Navigate to dashboard
      navigate('/provider/dashboard');
    } catch (error: any) {
      console.error('Onboarding error:', error);
      toast.error(error.message || 'Onboarding failed. Please try again.');
    } finally {
      setIsLoading(false);
      setIsUploading(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto py-12 px-4">
      <div className="mb-8 text-center">
        <h1 className="text-3xl font-bold">Provider Onboarding</h1>
        <p className="text-slate-500 mt-2">Complete your profile to start practicing on OpenCare</p>

        <div className="flex items-center justify-center mt-6 gap-2">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className={`h-2 w-12 rounded-full transition-colors ${step >= i ? 'bg-primary' : 'bg-slate-200'}`}
            />
          ))}
        </div>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-8 bg-white p-8 rounded-2xl border border-slate-200 shadow-sm">
        {step === 1 && (
          <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
            <h2 className="text-xl font-semibold">Personal & Professional Info</h2>

            <div className="space-y-2">
              <Label htmlFor="full_name">Full Name (as it appears on license)</Label>
              <Input id="full_name" {...register('full_name')} />
              {errors.full_name && <p className="text-xs text-destructive">{errors.full_name.message}</p>}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Provider Type</Label>
                <Select onValueChange={(value) => setValue('provider_type', value as any)}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select type" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="doctor">Doctor</SelectItem>
                    <SelectItem value="nurse_practitioner">Nurse Practitioner</SelectItem>
                    <SelectItem value="registered_nurse">Registered Nurse</SelectItem>
                    <SelectItem value="dietitian">Dietitian</SelectItem>
                    <SelectItem value="mental_health_counselor">Mental Health Counselor</SelectItem>
                    <SelectItem value="home_support_worker">Home Support Worker</SelectItem>
                  </SelectContent>
                </Select>
                {errors.provider_type && <p className="text-xs text-destructive">{errors.provider_type.message}</p>}
              </div>
              <div className="space-y-2">
                <Label htmlFor="specialty">Specialty</Label>
                <Input id="specialty" {...register('specialty')} placeholder="e.g. Family Medicine" />
                {errors.specialty && <p className="text-xs text-destructive">{errors.specialty.message}</p>}
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="license_number">License Number</Label>
              <Input id="license_number" {...register('license_number')} />
              {errors.license_number && <p className="text-xs text-destructive">{errors.license_number.message}</p>}
            </div>

            <div className="space-y-2">
              <Label>Provinces Licensed In</Label>
              <div className="grid grid-cols-2 gap-2 mt-2">
                {PROVINCES.map((province) => (
                  <div key={province} className="flex items-center space-x-2">
                    <Checkbox
                      id={province}
                      checked={selectedProvinces.includes(province)}
                      onCheckedChange={(checked) => {
                        const current = selectedProvinces;
                        if (checked) {
                          setValue('province_licensed', [...current, province]);
                        } else {
                          setValue('province_licensed', current.filter(p => p !== province));
                        }
                      }}
                    />
                    <Label htmlFor={province} className="text-sm font-normal cursor-pointer">{province}</Label>
                  </div>
                ))}
              </div>
              {errors.province_licensed && <p className="text-xs text-destructive">{errors.province_licensed.message}</p>}
            </div>

            <Button type="button" className="w-full" onClick={async () => {
              const valid = await trigger(['full_name', 'provider_type', 'specialty', 'license_number', 'province_licensed']);
              if (valid) setStep(2);
            }}>Next Step</Button>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
            <h2 className="text-xl font-semibold">Experience & Pricing</h2>

            <div className="space-y-2">
              <Label htmlFor="bio">Professional Bio (min 50 chars)</Label>
              <Textarea
                id="bio"
                {...register('bio')}
                placeholder="Describe your experience, approach to care, and background..."
                className="h-32"
              />
              {errors.bio && <p className="text-xs text-destructive">{errors.bio.message}</p>}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="years_of_experience">Years of Experience</Label>
                <Input id="years_of_experience" type="number" {...register('years_of_experience')} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="consultation_fee">Consultation Fee (CAD)</Label>
                <Input id="consultation_fee" type="number" step="0.01" {...register('consultation_fee')} />
              </div>
            </div>

            <div className="space-y-2">
              <Label>Languages Spoken</Label>
              <div className="flex flex-wrap gap-3 mt-2">
                {LANGUAGES.map((lang) => (
                  <div key={lang} className="flex items-center space-x-2">
                    <Checkbox
                      id={lang}
                      checked={selectedLanguages.includes(lang)}
                      onCheckedChange={(checked) => {
                        const current = selectedLanguages;
                        if (checked) {
                          setValue('languages_spoken', [...current, lang]);
                        } else {
                          setValue('languages_spoken', current.filter(l => l !== lang));
                        }
                      }}
                    />
                    <Label htmlFor={lang} className="text-sm font-normal cursor-pointer">{lang}</Label>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex gap-4">
              <Button type="button" variant="outline" className="flex-1" onClick={() => setStep(1)}>Back</Button>
              <Button type="button" className="flex-1" onClick={async () => {
                const valid = await trigger(['bio', 'years_of_experience', 'consultation_fee', 'languages_spoken']);
                if (valid) setStep(3);
              }}>Next Step</Button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
            <h2 className="text-xl font-semibold">Document Verification</h2>
            <p className="text-sm text-slate-500">Please upload clear copies of your credentials. These will be reviewed by our admin team.</p>

            <div className="space-y-4">
              {[
                { id: 'medical_license', label: 'Medical License / Certification' },
                { id: 'liability_insurance', label: 'Liability Insurance' },
                { id: 'government_id', label: 'Government Issued ID' },
              ].map((doc) => (
                <div key={doc.id} className="p-4 border border-slate-200 rounded-lg space-y-3">
                  <div className="flex items-center justify-between">
                    <Label className="font-medium">{doc.label}</Label>
                    {documents[doc.id] ? (
                      <CheckCircle2 className="w-5 h-5 text-green-500" />
                    ) : (
                      <AlertCircle className="w-5 h-5 text-amber-500" />
                    )}
                  </div>
                  <div className="flex items-center gap-4">
                    <Input
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png"
                      className="hidden"
                      id={`file-${doc.id}`}
                      onChange={(e) => handleFileChange(doc.id, e)}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="w-full"
                      onClick={() => document.getElementById(`file-${doc.id}`)?.click()}
                    >
                      <Upload className="w-4 h-4 mr-2" />
                      {documents[doc.id] ? documents[doc.id]?.name : 'Upload File'}
                    </Button>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex gap-4 pt-4">
              <Button type="button" variant="outline" className="flex-1" onClick={() => setStep(2)}>Back</Button>
              <Button type="submit" className="flex-1" disabled={isLoading}>
                {isLoading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {isUploading ? 'Uploading Documents...' : 'Submitting...'}
                  </>
                ) : 'Submit Application'}
              </Button>
            </div>
          </div>
        )}
      </form>
    </div>
  );
}
