import { useState, useEffect } from 'react';
import { supabase } from '@/src/lib/supabase';
import { useAuth } from '@/src/lib/auth-context';
import { Card, CardContent } from '@/components/ui/card';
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
  ChevronRight,
  AlertCircle,
  Loader2,
  PauseCircle,
  XCircle,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';

// ─── Status badge styles ──────────────────────────────────────────────────────

const STATUS_BADGE: Record<string, string> = {
  pending:    'bg-yellow-100 text-yellow-700 border-yellow-200',
  accepted:   'bg-blue-100 text-blue-700 border-blue-200',
  confirmed:  'bg-blue-100 text-blue-700 border-blue-200',
  in_progress:'bg-purple-100 text-purple-700 border-purple-200',
  completed:  'bg-green-100 text-green-700 border-green-200',
  cancelled:  'bg-slate-100 text-slate-600 border-slate-200',
  on_hold:    'bg-amber-100 text-amber-700 border-amber-200',
  rejected:   'bg-red-100 text-red-700 border-red-200',
};

const CONSULTATION_ICON: Record<string, React.ReactNode> = {
  video: <Video className="w-4 h-4" />,
  voice: <Mic className="w-4 h-4" />,
  text:  <MessageSquare className="w-4 h-4" />,
};

const ACTIVE_STATUSES = ['pending', 'accepted', 'confirmed', 'in_progress'];

// ─────────────────────────────────────────────────────────────────────────────

export default function PatientAppointments() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [appointments, setAppointments] = useState<any[]>([]);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [confirmApt, setConfirmApt] = useState<any | null>(null);

  useEffect(() => {
    if (user) fetchAppointments();
  }, [user]);

  const fetchAppointments = async () => {
    setLoading(true);
    try {
      const { data: profile, error: profileError } = await supabase
        .from('patient_profiles')
        .select('id')
        .eq('user_id', user!.id)
        .maybeSingle();

      console.log('[Appointments] profile fetch →', { profile, profileError });
      if (profileError) throw profileError;
      if (!profile) {
        setAppointments([]);
        return;
      }

      const { data, error } = await supabase
        .from('appointments')
        .select(`
          *,
          provider_profiles(
            full_name,
            provider_type,
            specialty
          )
        `)
        .eq('patient_id', profile.id)
        .order('scheduled_at', { ascending: false });

      console.log('[Appointments] query result →', { count: data?.length, data, error });
      if (error) throw error;
      setAppointments(data || []);
    } catch (error: any) {
      console.error('[Appointments] fetch error:', error);
      toast.error('Failed to fetch appointments');
    } finally {
      setLoading(false);
    }
  };

  const handleCancel = async (apt: any) => {
    setConfirmApt(null);
    setCancellingId(apt.id);
    try {
      const { error } = await supabase
        .from('appointments')
        .update({ status: 'cancelled', cancellation_reason: 'Cancelled by patient' })
        .eq('id', apt.id);

      if (error) throw error;

      // TODO: Refund handling — trigger Stripe refund when live payments are integrated.
      await supabase
        .from('payments')
        .update({ status: 'refunded' })
        .eq('appointment_id', apt.id)
        .eq('status', 'completed');

      setAppointments((prev) =>
        prev.map((a) => (a.id === apt.id ? { ...a, status: 'cancelled' } : a)),
      );
      toast.success('Appointment cancelled.');
    } catch (err: any) {
      toast.error(err.message || 'Failed to cancel appointment.');
    } finally {
      setCancellingId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  // ── Partition appointments into sections ──────────────────────────────────
  // Upcoming: any appointment with an active status (pending / confirmed /
  // accepted / in_progress).  We do NOT filter by date here because urgent
  // appointments are booked with scheduled_at = now(), which can already be
  // slightly in the past by the time this page renders.
  const upcoming = appointments.filter((a) => ACTIVE_STATUSES.includes(a.status));
  const statusUpdates = appointments.filter(
    (a) => a.status === 'on_hold' || a.status === 'rejected',
  );
  // Past: completed or cancelled — anything not active, on_hold, or rejected
  const past = appointments.filter(
    (a) =>
      !ACTIVE_STATUSES.includes(a.status) &&
      a.status !== 'on_hold' &&
      a.status !== 'rejected',
  );

  return (
    <div className="space-y-10">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">My Appointments</h1>
        <p className="text-slate-500">Manage your upcoming and past healthcare consultations.</p>
      </div>

      {/* ── Upcoming Appointments ── */}
      <section className="space-y-4">
        <h2 className="text-xl font-semibold flex items-center gap-2">
          <Calendar className="w-5 h-5 text-primary" />
          Upcoming
        </h2>
        {upcoming.length === 0 ? (
          <Card className="border-dashed border-2 bg-slate-50">
            <CardContent className="flex flex-col items-center justify-center py-12 text-center">
              <div className="w-12 h-12 bg-white rounded-full flex items-center justify-center shadow-sm mb-4">
                <Calendar className="w-6 h-6 text-slate-400" />
              </div>
              <h3 className="font-medium text-slate-900">No upcoming appointments</h3>
              <p className="text-slate-500 text-sm mt-1 mb-6">
                Book a consultation with one of our verified providers.
              </p>
              <Button asChild>
                <Link to="/patient/browse">Browse Providers</Link>
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {upcoming.map((apt) => {
              const provider = apt.provider_profiles;
              const scheduledAt = new Date(apt.scheduled_at);
              return (
                <Card key={apt.id} className="hover:border-primary/50 transition-colors">
                  <CardContent className="p-6">
                    <div className="flex justify-between items-start mb-4">
                      <div className="flex gap-4">
                        <div className="w-12 h-12 bg-primary/10 rounded-full flex items-center justify-center text-primary font-bold text-lg">
                          {provider.full_name.charAt(0)}
                        </div>
                        <div>
                          <h3 className="font-bold text-lg">{provider.full_name}</h3>
                          <p className="text-sm text-slate-500 capitalize">
                            {provider.provider_type.replace(/_/g, ' ')} • {provider.specialty}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border capitalize ${
                          STATUS_BADGE[apt.status] ?? 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {apt.status.replace('_', ' ')}
                      </span>
                    </div>

                    <div className="space-y-2 py-4 border-y border-slate-100">
                      <div className="flex items-center gap-2 text-sm text-slate-600">
                        <Calendar className="w-4 h-4 text-slate-400" />
                        {scheduledAt.toLocaleDateString(undefined, {
                          weekday: 'long',
                          month: 'long',
                          day: 'numeric',
                        })}
                      </div>
                      <div className="flex items-center gap-2 text-sm text-slate-600">
                        <Clock className="w-4 h-4 text-slate-400" />
                        {scheduledAt.toLocaleTimeString(undefined, {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                      <div className="flex items-center gap-2 text-sm text-slate-600">
                        <span className="text-slate-400">
                          {CONSULTATION_ICON[apt.consultation_type] ?? <Video className="w-4 h-4" />}
                        </span>
                        <span className="capitalize">{apt.consultation_type} Consultation</span>
                      </div>
                    </div>

                    {apt.status === 'pending' && (
                      <p className="mt-3 text-xs text-amber-600 bg-amber-50 rounded-lg px-3 py-2">
                        Waiting for provider to review your booking request.
                      </p>
                    )}

                    <div className="mt-4 flex gap-3">
                      {apt.status === 'accepted' && (
                        <Button className="flex-1" asChild>
                          <Link to={`/patient/waiting-room/${apt.id}`}>Join Room</Link>
                        </Button>
                      )}
                      <Button variant="outline" className="flex-1" asChild>
                        <Link to={`/patient/appointments/${apt.id}`}>
                          View Details
                          <ChevronRight className="w-4 h-4 ml-1" />
                        </Link>
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-red-600 border-red-200 hover:bg-red-50 shrink-0"
                        onClick={() => setConfirmApt(apt)}
                        disabled={cancellingId === apt.id}
                      >
                        {cancellingId === apt.id
                          ? <Loader2 className="w-4 h-4 animate-spin" />
                          : 'Cancel'}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* ── Status Updates (on_hold / rejected) ── */}
      {statusUpdates.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-xl font-semibold flex items-center gap-2">
            <AlertCircle className="w-5 h-5 text-amber-500" />
            Status Updates
          </h2>
          <div className="space-y-3">
            {statusUpdates.map((apt) => {
              const provider = apt.provider_profiles;
              const isRejected = apt.status === 'rejected';
              return (
                <Card
                  key={apt.id}
                  className={`border-2 ${isRejected ? 'border-red-200' : 'border-amber-200'}`}
                >
                  <CardContent className="p-5">
                    <div className="flex items-start justify-between gap-4 mb-3">
                      <div className="flex items-center gap-3">
                        <div
                          className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm shrink-0 ${
                            isRejected ? 'bg-red-100 text-red-600' : 'bg-amber-100 text-amber-600'
                          }`}
                        >
                          {isRejected ? (
                            <XCircle className="w-5 h-5" />
                          ) : (
                            <PauseCircle className="w-5 h-5" />
                          )}
                        </div>
                        <div>
                          <p className="font-semibold text-slate-900">{provider.full_name}</p>
                          <p className="text-xs text-slate-500 capitalize">
                            {provider.provider_type.replace(/_/g, ' ')} • {provider.specialty}
                          </p>
                          <p className="text-xs text-slate-400 mt-0.5">
                            {new Date(apt.scheduled_at).toLocaleDateString(undefined, {
                              month: 'short',
                              day: 'numeric',
                            })}{' '}
                            at{' '}
                            {new Date(apt.scheduled_at).toLocaleTimeString(undefined, {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border capitalize shrink-0 ${
                          STATUS_BADGE[apt.status]
                        }`}
                      >
                        {apt.status.replace('_', ' ')}
                      </span>
                    </div>

                    {/* Provider reason */}
                    {apt.provider_reason ? (
                      <div
                        className={`p-3 rounded-lg text-sm mb-3 ${
                          isRejected
                            ? 'bg-red-50 border border-red-100 text-red-800'
                            : 'bg-amber-50 border border-amber-100 text-amber-800'
                        }`}
                      >
                        <p className="text-xs font-semibold uppercase tracking-wide mb-1">
                          Provider's Note
                        </p>
                        <p>{apt.provider_reason}</p>
                      </div>
                    ) : (
                      <div
                        className={`p-3 rounded-lg text-sm mb-3 ${
                          isRejected
                            ? 'bg-red-50 border border-red-100 text-red-700'
                            : 'bg-amber-50 border border-amber-100 text-amber-700'
                        }`}
                      >
                        <p className="text-xs">
                          {isRejected
                            ? 'Your booking request was rejected by the provider.'
                            : 'Your booking request is on hold pending provider review.'}
                        </p>
                      </div>
                    )}

                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" className="flex-1" asChild>
                        <Link to={`/patient/appointments/${apt.id}`}>
                          View Details
                        </Link>
                      </Button>
                      {isRejected && (
                        <Button size="sm" className="flex-1" asChild>
                          <Link to="/patient/browse">Find Another Provider</Link>
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </section>
      )}

      {/* Cancel confirmation dialog */}
      <Dialog open={!!confirmApt} onOpenChange={(open) => !open && setConfirmApt(null)}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Cancel this appointment?</DialogTitle>
            <DialogDescription>
              {confirmApt && (
                <>
                  Your appointment with{' '}
                  <span className="font-semibold text-foreground">
                    {confirmApt.provider_profiles?.full_name}
                  </span>{' '}
                  on{' '}
                  {new Date(confirmApt.scheduled_at).toLocaleDateString('en-CA', {
                    weekday: 'long',
                    month: 'long',
                    day: 'numeric',
                  })}{' '}
                  will be cancelled. This action cannot be undone.
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmApt(null)}>
              Keep Appointment
            </Button>
            <Button
              variant="destructive"
              onClick={() => confirmApt && handleCancel(confirmApt)}
            >
              Yes, Cancel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Past & Cancelled ── */}
      <section className="space-y-4">
        <h2 className="text-xl font-semibold text-slate-600">Past & Cancelled</h2>
        <Card>
          <CardContent className="p-0">
            <div className="divide-y divide-slate-100">
              {past.length === 0 ? (
                <div className="p-8 text-center text-slate-500">No past appointments found.</div>
              ) : (
                past.map((apt) => {
                  const provider = apt.provider_profiles;
                  return (
                    <div
                      key={apt.id}
                      className="p-4 flex items-center justify-between hover:bg-slate-50 transition-colors"
                    >
                      <div className="flex items-center gap-4">
                        <div className="w-10 h-10 bg-slate-100 rounded-full flex items-center justify-center text-slate-500 font-medium">
                          {provider.full_name.charAt(0)}
                        </div>
                        <div>
                          <p className="font-medium">{provider.full_name}</p>
                          <p className="text-xs text-slate-500">
                            {new Date(apt.scheduled_at).toLocaleDateString()} •{' '}
                            {apt.consultation_type}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-4">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border capitalize ${
                            STATUS_BADGE[apt.status] ?? 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {apt.status.replace('_', ' ')}
                        </span>
                        <Button variant="ghost" size="icon" asChild>
                          <Link to={`/patient/appointments/${apt.id}`}>
                            <ChevronRight className="w-4 h-4" />
                          </Link>
                        </Button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
