import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { supabase } from '@/src/lib/supabase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';

const loginSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(1, 'Password is required'),
});

type LoginValues = z.infer<typeof loginSchema>;

export default function Login() {
  const [isLoading, setIsLoading] = useState(false);
  const navigate = useNavigate();

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (values: LoginValues) => {
    console.log('Attempting login for:', values.email);
    setIsLoading(true);
    
    // Safety timeout
    const timeout = setTimeout(() => {
      setIsLoading(false);
      toast.error('Login timed out. Please check your Supabase connection.');
    }, 10000);

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: values.email,
        password: values.password,
      });

      clearTimeout(timeout);
      if (error) {
        console.error('Supabase Auth Error:', error);
        throw error;
      }

      console.log('Auth successful, user ID:', data.user?.id);

      if (data.user) {
        console.log('Fetching role for user...');
        const { data: userData, error: roleError } = await supabase
          .from('users')
          .select('role')
          .eq('id', data.user.id)
          .single();

        if (roleError) {
          console.error('Role Fetch Error:', roleError);
          // If we can't find the role in the 'users' table, check the auth metadata as a backup
          const metadataRole = data.user.user_metadata?.role || 'patient';
          console.log('Falling back to metadata role:', metadataRole);
          toast.success('Login successful!');
          navigate(`/${metadataRole}/dashboard`);
          return;
        }

        console.log('User role found:', userData.role);
        toast.success('Login successful!');
        navigate(`/${userData.role}/dashboard`);
      }
    } catch (error: any) {
      console.error('Login process failed:', error);
      toast.error(error.message || 'Login failed');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-2 text-center">
        <h1 className="text-2xl font-bold">Welcome back</h1>
        <p className="text-slate-500">Enter your credentials to access your account</p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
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
          <div className="flex items-center justify-between">
            <Label htmlFor="password">Password</Label>
            <Link to="/forgot-password" className="text-xs text-primary hover:underline">
              Forgot password?
            </Link>
          </div>
          <Input
            id="password"
            type="password"
            {...register('password')}
          />
          {errors.password && <p className="text-xs text-destructive">{errors.password.message}</p>}
        </div>

        <Button type="submit" className="w-full" disabled={isLoading}>
          {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Sign In
        </Button>
      </form>

      <div className="text-center text-sm">
        Don't have an account?{' '}
        <Link to="/register" className="text-primary font-semibold hover:underline">
          Register
        </Link>
      </div>
    </div>
  );
}
