import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase } from '@/src/lib/supabase';
import { useAuth } from '@/src/lib/auth-context';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Loader2, Clock, Video, Mic, MessageSquare, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';

export default function WaitingRoom() {
  const { appointmentId } = useParams<{ appointmentId: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [appointment, setAppointment] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [providerPresent, setProviderPresent] = useState(false);

  useEffect(() => {
    if (appointmentId) fetchAppointment();
  }, [appointmentId]);

  const fetchAppointment = async () => {
    try {
      const { data, error } = await supabase
        .from('appointments')
        .select('*, provider_profiles(*)')
        .eq('id', appointmentId)
        .single();

      if (error) throw error;
      setAppointment(data);

      // Subscribe to presence
      const channel = supabase.channel(`presence-${appointmentId}`, {
        config: { presence: { key: user?.id } }
      });

      channel
        .on('presence', { event: 'sync' }, () => {
          const state = channel.presenceState();
          const providerId = data.provider_profiles.user_id;
          const isProviderPresent = Object.values(state).some((presences: any) => 
            presences.some((p: any) => p.user_id === providerId)
          );
          setProviderPresent(isProviderPresent);
          
          if (isProviderPresent) {
            toast.success('Your provider has joined! Starting consultation...');
            setTimeout(() => {
              navigate(`/patient/consultation/${appointmentId}`);
            }, 2000);
          }
        })
        .subscribe(async (status) => {
          if (status === 'SUBSCRIBED') {
            await channel.track({ user_id: user?.id, role: 'patient' });
          }
        });

      return () => {
        supabase.removeChannel(channel);
      };
    } catch (error: any) {
      toast.error('Failed to load appointment details');
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto py-20 px-4">
      <Card className="border-slate-200 shadow-xl overflow-hidden">
        <div className="bg-primary p-8 text-white text-center">
          <div className="w-20 h-20 bg-white/20 rounded-full flex items-center justify-center mx-auto mb-4">
            <Clock className="w-10 h-10 animate-pulse" />
          </div>
          <h1 className="text-3xl font-bold">Waiting Room</h1>
          <p className="text-primary-foreground/80 mt-2">Your consultation will begin shortly</p>
        </div>
        <CardContent className="p-8 space-y-8">
          <div className="flex items-center justify-between p-6 bg-slate-50 rounded-2xl border border-slate-100">
            <div className="space-y-1">
              <p className="text-sm text-slate-500 font-medium uppercase tracking-wider">Provider</p>
              <h3 className="text-xl font-bold">{appointment?.provider_profiles?.full_name}</h3>
              <p className="text-sm text-primary font-medium">{appointment?.provider_profiles?.specialty}</p>
            </div>
            <div className="text-right space-y-1">
              <p className="text-sm text-slate-500 font-medium uppercase tracking-wider">Type</p>
              <div className="flex items-center gap-2 justify-end">
                {appointment?.consultation_type === 'video' && <Video className="w-4 h-4" />}
                {appointment?.consultation_type === 'voice' && <Mic className="w-4 h-4" />}
                {appointment?.consultation_type === 'text' && <MessageSquare className="w-4 h-4" />}
                <span className="font-bold capitalize">{appointment?.consultation_type}</span>
              </div>
            </div>
          </div>

          <div className="space-y-4 text-center">
            <div className="inline-flex items-center gap-2 px-4 py-2 bg-amber-50 text-amber-700 rounded-full text-sm font-medium border border-amber-100">
              <Loader2 className="w-4 h-4 animate-spin" />
              Waiting for provider to join...
            </div>
            <p className="text-slate-500 text-sm max-w-sm mx-auto">
              Please stay on this page. Your browser will automatically transition to the consultation room once your provider is ready.
            </p>
          </div>

          <div className="pt-8 border-t border-slate-100 grid grid-cols-2 gap-4">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-green-600 shrink-0" />
              <div className="space-y-1">
                <p className="text-xs font-bold">Secure & Private</p>
                <p className="text-[10px] text-slate-500">HIPAA-eligible encrypted connection</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Video className="w-5 h-5 text-primary shrink-0" />
              <div className="space-y-1">
                <p className="text-xs font-bold">Check Equipment</p>
                <p className="text-[10px] text-slate-500">Ensure your camera and mic are enabled</p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
      
      <div className="mt-8 text-center">
        <Button variant="ghost" className="text-slate-400 hover:text-destructive" onClick={() => navigate(-1)}>
          Cancel and Return
        </Button>
      </div>
    </div>
  );
}
