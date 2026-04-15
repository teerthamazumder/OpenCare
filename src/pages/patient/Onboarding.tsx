import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { supabase } from '@/src/lib/supabase';
import { useAuth } from '@/src/lib/auth-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { 
  Select, 
  SelectContent, 
  SelectItem, 
  SelectTrigger, 
  SelectValue 
} from '@/components/ui/select';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';

const patientSchema = z.object({
  full_name: z.string().min(2, 'Full name is required'),
  date_of_birth: z.string().min(1, 'Date of birth is required'),
  province: z.string().min(1, 'Province is required'),
  health_card_number: z.string().optional(),
  emergency_contact_name: z.string().min(2, 'Emergency contact name is required'),
  emergency_contact_phone: z.string().min(10, 'Emergency contact phone is required'),
});

type PatientValues = z.infer<typeof patientSchema>;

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

export default function PatientOnboarding() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [isLoading, setIsLoading] = useState(false);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<PatientValues>({
    resolver: zodResolver(patientSchema),
    defaultValues: {
      province: 'Newfoundland and Labrador',
    },
  });

  const onSubmit = async (values: PatientValues) => {
    if (!user) {
      console.error('[PatientOnboarding] No authenticated user found during onboarding submit');
      toast.error('No authenticated user found during onboarding submit');
      return;
    }

    console.log('[PatientOnboarding] user.id =', user.id);
    console.log('[PatientOnboarding] user.email =', user.email);

    const payload = { user_id: user.id, ...values };
    console.log('[PatientOnboarding] upsert payload =', payload);

    setIsLoading(true);
    try {
      const { data: upsertData, error } = await supabase
        .from('patient_profiles')
        .upsert(payload, { onConflict: 'user_id' })
        .select();

      console.log('[PatientOnboarding] upsert result data =', upsertData);
      console.log('[PatientOnboarding] upsert result error =', error);

      if (error) throw error;

      toast.success('Profile setup complete!');
      navigate('/patient/dashboard');
    } catch (error: any) {
      console.error('[PatientOnboarding] full error object =', error);
      toast.error(error.message || 'Profile setup failed');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="max-w-xl mx-auto py-12 px-4">
      <div className="mb-8 text-center">
        <h1 className="text-3xl font-bold">Complete Your Profile</h1>
        <p className="text-slate-500 mt-2">Tell us a bit more about yourself to get started</p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6 bg-white p-8 rounded-2xl border border-slate-200 shadow-sm">
        <div className="space-y-2">
          <Label htmlFor="full_name">Full Name</Label>
          <Input id="full_name" {...register('full_name')} />
          {errors.full_name && <p className="text-xs text-destructive">{errors.full_name.message}</p>}
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="date_of_birth">Date of Birth</Label>
            <Input id="date_of_birth" type="date" {...register('date_of_birth')} />
            {errors.date_of_birth && <p className="text-xs text-destructive">{errors.date_of_birth.message}</p>}
          </div>
          <div className="space-y-2">
            <Label>Province</Label>
            <Select onValueChange={(value) => setValue('province', value)} defaultValue="Newfoundland and Labrador">
              <SelectTrigger>
                <SelectValue placeholder="Select province" />
              </SelectTrigger>
              <SelectContent>
                {PROVINCES.map(p => (
                  <SelectItem key={p} value={p}>{p}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="health_card_number">Health Card Number (Optional)</Label>
          <Input id="health_card_number" {...register('health_card_number')} placeholder="Optional" />
          <p className="text-[10px] text-slate-400">PRIVACY: Your health card number is encrypted and only shared with your provider during consultations.</p>
        </div>

        <div className="pt-4 border-t border-slate-100 space-y-4">
          <h3 className="font-semibold">Emergency Contact</h3>
          <div className="space-y-2">
            <Label htmlFor="emergency_contact_name">Contact Name</Label>
            <Input id="emergency_contact_name" {...register('emergency_contact_name')} />
            {errors.emergency_contact_name && <p className="text-xs text-destructive">{errors.emergency_contact_name.message}</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="emergency_contact_phone">Contact Phone</Label>
            <Input id="emergency_contact_phone" {...register('emergency_contact_phone')} />
            {errors.emergency_contact_phone && <p className="text-xs text-destructive">{errors.emergency_contact_phone.message}</p>}
          </div>
        </div>

        <Button type="submit" className="w-full" disabled={isLoading}>
          {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Complete Setup
        </Button>
      </form>
    </div>
  );
}
