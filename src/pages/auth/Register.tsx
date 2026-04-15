import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { supabase } from '@/src/lib/supabase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { toast } from 'sonner';
import { UserRole } from '@/src/types/database';
import { Loader2 } from 'lucide-react';

const registerSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  role: z.enum(['patient', 'provider'] as const),
});

type RegisterValues = z.infer<typeof registerSchema>;

export default function Register() {
  const [isLoading, setIsLoading] = useState(false);
  const navigate = useNavigate();

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      role: 'patient',
    },
  });

  const selectedRole = watch('role');

  const onSubmit = async (values: RegisterValues) => {
    console.log('Attempting registration for:', values.email, 'as', values.role);
    setIsLoading(true);

    // Safety timeout
    const timeout = setTimeout(() => {
      setIsLoading(false);
      toast.error('Registration timed out. Please check your Supabase connection and ensure your URL is correct in Settings > Secrets.');
    }, 30000);

    try {
      const { data, error } = await supabase.auth.signUp({
        email: values.email,
        password: values.password,
        options: {
          data: {
            role: values.role,
          },
        },
      });

      clearTimeout(timeout);
      if (error) {
        console.error('Supabase Registration Error:', error);
        throw error;
      }

      console.log('Registration successful, user ID:', data.user?.id);

      if (data.user) {
        toast.success('Registration successful!');
        
        if (values.role === 'provider') {
          navigate('/provider/onboarding');
        } else {
          navigate('/patient/dashboard');
        }
      }
    } catch (error: any) {
      console.error('Registration process failed:', error);
      if (error.message?.includes('already registered')) {
        toast.error('This email is already registered. Please try logging in instead.', {
          action: {
            label: 'Login',
            onClick: () => navigate('/login')
          }
        });
      } else {
        toast.error(error.message || 'Registration failed');
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-2 text-center">
        <h1 className="text-2xl font-bold">Create an account</h1>
        <p className="text-slate-500">Choose your role to get started</p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="space-y-2">
          <Label>I am a...</Label>
          <RadioGroup 
            defaultValue="patient" 
            onValueChange={(value) => setValue('role', value as any)}
            className="grid grid-cols-2 gap-4"
          >
            <div>
              <RadioGroupItem value="patient" id="patient" className="peer sr-only" />
              <Label
                htmlFor="patient"
                className="flex flex-col items-center justify-between rounded-md border-2 border-muted bg-popover p-4 hover:bg-accent hover:text-accent-foreground peer-data-[state=checked]:border-primary [&:has([data-state=checked])]:border-primary cursor-pointer"
              >
                <span className="text-sm font-semibold">Patient</span>
              </Label>
            </div>
            <div>
              <RadioGroupItem value="provider" id="provider" className="peer sr-only" />
              <Label
                htmlFor="provider"
                className="flex flex-col items-center justify-between rounded-md border-2 border-muted bg-popover p-4 hover:bg-accent hover:text-accent-foreground peer-data-[state=checked]:border-primary [&:has([data-state=checked])]:border-primary cursor-pointer"
              >
                <span className="text-sm font-semibold">Provider</span>
              </Label>
            </div>
          </RadioGroup>
        </div>

        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            placeholder="name@example.com"
            {...register('email')}
          />
          {errors.email && <p className="text-xs text-destructive">{errors.email.message}</p>}
        </div>

        <div className="space-y-2">
          <Label htmlFor="password">Password</Label>
          <Input
            id="password"
            type="password"
            {...register('password')}
          />
          {errors.password && <p className="text-xs text-destructive">{errors.password.message}</p>}
        </div>

        <Button type="submit" className="w-full" disabled={isLoading}>
          {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Register as {selectedRole === 'patient' ? 'Patient' : 'Healthcare Provider'}
        </Button>
      </form>

      <div className="text-center text-sm">
        Already have an account?{' '}
        <Link to="/login" className="text-primary font-semibold hover:underline">
          Login
        </Link>
      </div>
    </div>
  );
}
