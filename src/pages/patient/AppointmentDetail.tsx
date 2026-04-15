import { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { supabase } from '@/src/lib/supabase';
import { useAuth } from '@/src/lib/auth-context';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Calendar,
  Clock,
  Video,
  Mic,
  MessageSquare,
  ArrowLeft,
  Loader2,
  AlertCircle,
  User,
  Stethoscope,
  MapPin,
} from 'lucide-react';
import { toast } from 'sonner';

const STATUS_STYLES: Record<string, string> = {
  pending:     'bg-yellow-100 text-yellow-700 border-yellow-200',
  accepted:    'bg-blue-100 text-blue-700 border-blue-200',
  confirmed:   'bg-blue-100 text-blue-700 border-blue-200',
  in_progress: 'bg-purple-100 text-purple-700 border-purple-200',
  completed:   'bg-green-100 text-green-700 border-green-200',
  cancelled:   'bg-slate-100 text-slate-600 border-slate-200',
  on_hold:     'bg-amber-100 text-amber-700 border-amber-200',
  rejected:    'bg-red-100 text-red-700 border-red-200',
};

const CONSULTATION_ICONS: Record<string, React.ReactNode> = {
  video: <Video className="w-4 h-4" />,
  voice: <Mic  className="w-4 h-4" />,
  text:  <MessageSquare className="w-4 h-4" />,
};

export default function AppointmentDetail() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [appointment, setAppointment] = useState<any>(null);
  const [cancelling, setCancelling] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  console.log('[AppointmentDetail] rendering id=', id, 'user=', user?.id);

  useEffect(() => {
    if (user && id) fetchAppointment();
  }, [user, id]);

  const fetchAppointment = async () => {
    setLoading(true);
    try {
      // Resolve patient_profiles.id for the current auth user
      const { data: profile, error: profileError } = await supabase
        .from('patient_profiles')
        .select('id')
        .eq('user_id', user!.id)
        .maybeSingle();

      if (profileError) throw profileError;
      if (!profile) {
        toast.error('Patient profile not found.');
        navigate('/patient/dashboard');
        return;
      }

      const { data, error } = await supabase
        .from('appointments')
        .select(`
          *,
          provider_profiles(
            full_name,
            provider_type,
            specialty,
            province_licensed,
            bio,
            profile_photo_url,
            years_of_experience,
            consultation_fee
          )
        `)
        .eq('id', id)
        .eq('patient_id', profile.id)   // scoped to this patient only
        .maybeSingle();

      if (error) throw error;
      if (!data) {
        toast.error('Appointment not found or access denied.');
        navigate('/patient/appointments');
        return;
      }

      console.log('[AppointmentDetail] fetched:', data);
      setAppointment(data);
    } catch (err: any) {
      console.error('[AppointmentDetail] fetch error:', err);
      toast.error(err.message || 'Failed to load appointment.');
    } finally {
      setLoading(false);
    }
  };

  const handleCancel = async () => {
    if (!appointment) return;
    setConfirmOpen(false);
    setCancelling(true);
    try {
      const { error } = await supabase
        .from('appointments')
        .update({ status: 'cancelled', cancellation_reason: 'Cancelled by patient' })
        .eq('id', appointment.id);

      if (error) throw error;

      // TODO: Refund handling — when Stripe is live, check for an associated
      // payment record and trigger a refund via the payments table / Stripe API.
      // For now, mark any completed payment as refunded so it shows correctly.
      await supabase
        .from('payments')
        .update({ status: 'refunded' })
        .eq('appointment_id', appointment.id)
        .eq('status', 'completed');

      toast.success('Appointment cancelled.');
      setAppointment({ ...appointment, status: 'cancelled' });
    } catch (err: any) {
      toast.error(err.message || 'Failed to cancel appointment.');
    } finally {
      setCancelling(false);
    }
  };

  // ── Loading ───────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!appointment) {
    return (
      <div className="max-w-xl mx-auto py-20 text-center space-y-4">
        <AlertCircle className="w-12 h-12 text-slate-300 mx-auto" />
        <p className="text-slate-500">Appointment not found.</p>
        <Button asChild variant="outline">
          <Link to="/patient/appointments">Back to Appointments</Link>
        </Button>
      </div>
    );
  }

  const provider     = appointment.provider_profiles;
  const scheduledAt  = new Date(appointment.scheduled_at);
  const ACTIVE_STATUSES = ['pending', 'accepted', 'confirmed', 'in_progress'];
  const isCancellable = ACTIVE_STATUSES.includes(appointment.status);
  const isJoinable   = appointment.status === 'accepted' &&
    scheduledAt.getTime() - Date.now() < 15 * 60 * 1000;

  // ── Detail view ───────────────────────────────────────────────────────────

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      {/* Back link */}
      <Button variant="ghost" size="sm" asChild className="-ml-2">
        <Link to="/patient/appointments">
          <ArrowLeft className="w-4 h-4 mr-1" />
          Back to Appointments
        </Link>
      </Button>

      {/* Header */}
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold tracking-tight">Appointment Details</h1>
        <span
          className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold border capitalize ${
            STATUS_STYLES[appointment.status] ?? 'bg-slate-100 text-slate-600'
          }`}
        >
          {appointment.status.replace('_', ' ')}
        </span>
      </div>

      {/* Provider card */}
      <Card className="border-slate-200">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold text-slate-500 uppercase tracking-wide">
            Provider
          </CardTitle>
        </CardHeader>
        <CardContent className="flex items-start gap-4">
          <div className="w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center text-primary text-xl font-bold shrink-0">
            {provider?.full_name?.[0] ?? '?'}
          </div>
          <div className="space-y-1">
            <p className="font-bold text-lg">{provider?.full_name}</p>
            <p className="text-sm text-primary font-medium capitalize">
              {provider?.provider_type?.replace(/_/g, ' ')}
            </p>
            <p className="text-sm text-slate-500">{provider?.specialty}</p>
            {provider?.province_licensed?.length > 0 && (
              <p className="text-xs text-slate-400 flex items-center gap-1 mt-1">
                <MapPin className="w-3 h-3" />
                {provider.province_licensed.join(', ')}
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Appointment info */}
      <Card className="border-slate-200">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold text-slate-500 uppercase tracking-wide">
            Appointment Info
          </CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-slate-100 rounded-lg flex items-center justify-center shrink-0">
              <Calendar className="w-4 h-4 text-slate-500" />
            </div>
            <div>
              <p className="text-xs text-slate-400">Date</p>
              <p className="font-medium">
                {scheduledAt.toLocaleDateString('en-CA', {
                  weekday: 'long',
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric',
                })}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-slate-100 rounded-lg flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4 text-slate-500" />
            </div>
            <div>
              <p className="text-xs text-slate-400">Time</p>
              <p className="font-medium">
                {scheduledAt.toLocaleTimeString('en-CA', { hour: '2-digit', minute: '2-digit' })}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-slate-100 rounded-lg flex items-center justify-center shrink-0">
              {CONSULTATION_ICONS[appointment.consultation_type] ?? <Video className="w-4 h-4 text-slate-500" />}
            </div>
            <div>
              <p className="text-xs text-slate-400">Consultation Type</p>
              <p className="font-medium capitalize">{appointment.consultation_type}</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-slate-100 rounded-lg flex items-center justify-center shrink-0">
              <Stethoscope className="w-4 h-4 text-slate-500" />
            </div>
            <div>
              <p className="text-xs text-slate-400">Appointment Type</p>
              <p className="font-medium capitalize">{appointment.appointment_type}</p>
            </div>
          </div>

          {appointment.duration_minutes && (
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 bg-slate-100 rounded-lg flex items-center justify-center shrink-0">
                <Clock className="w-4 h-4 text-slate-500" />
              </div>
              <div>
                <p className="text-xs text-slate-400">Duration</p>
                <p className="font-medium">{appointment.duration_minutes} minutes</p>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Provider reason — shown for on_hold / rejected */}
      {(appointment.status === 'on_hold' || appointment.status === 'rejected') && (
        <Card
          className={`border-2 ${
            appointment.status === 'rejected' ? 'border-red-200 bg-red-50' : 'border-amber-200 bg-amber-50'
          }`}
        >
          <CardContent className="p-4 flex items-start gap-3">
            <AlertCircle
              className={`w-5 h-5 shrink-0 mt-0.5 ${
                appointment.status === 'rejected' ? 'text-red-500' : 'text-amber-500'
              }`}
            />
            <div>
              <p className={`font-semibold text-sm ${appointment.status === 'rejected' ? 'text-red-700' : 'text-amber-700'}`}>
                {appointment.status === 'rejected'
                  ? 'Appointment Rejected'
                  : 'Appointment On Hold'}
              </p>
              <p className={`text-sm mt-1 ${appointment.status === 'rejected' ? 'text-red-700' : 'text-amber-700'}`}>
                {appointment.provider_reason ||
                  (appointment.status === 'rejected'
                    ? 'This appointment was rejected by the provider.'
                    : 'The provider has put this appointment on hold and will follow up shortly.')}
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Patient notes — your reason for visit */}
      {appointment.patient_notes && (
        <Card className="border-slate-200">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold text-slate-500 uppercase tracking-wide">
              Your Notes
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-slate-700 leading-relaxed">{appointment.patient_notes}</p>
          </CardContent>
        </Card>
      )}

      {/* Actions */}
      <div className="flex flex-col sm:flex-row gap-3">
        {isJoinable && (
          <Button asChild className="flex-1 bg-green-600 hover:bg-green-700">
            <Link to={`/patient/waiting-room/${appointment.id}`}>
              <Video className="w-4 h-4 mr-2" />
              Join Waiting Room
            </Link>
          </Button>
        )}

        {isCancellable && (
          <Button
            variant="outline"
            className="flex-1 text-red-600 border-red-200 hover:bg-red-50"
            onClick={() => setConfirmOpen(true)}
            disabled={cancelling}
          >
            {cancelling && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
            Cancel Appointment
          </Button>
        )}

        <Button variant="outline" asChild className="flex-1">
          <Link to="/patient/browse">Book Another</Link>
        </Button>
      </div>

      {/* Cancel confirmation dialog */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Cancel this appointment?</DialogTitle>
            <DialogDescription>
              This will cancel your appointment with{' '}
              <span className="font-semibold text-foreground">{provider?.full_name}</span> on{' '}
              {scheduledAt.toLocaleDateString('en-CA', {
                weekday: 'long',
                month: 'long',
                day: 'numeric',
              })}
              . This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)} disabled={cancelling}>
              Keep Appointment
            </Button>
            <Button
              variant="destructive"
              onClick={handleCancel}
              disabled={cancelling}
            >
              {cancelling && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Yes, Cancel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
