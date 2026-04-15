import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/src/lib/supabase';
import { useAuth } from '@/src/lib/auth-context';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Users,
  Calendar,
  DollarSign,
  Clock,
  Video,
  Loader2,
  AlertCircle,
  TrendingUp,
  CheckCircle,
  XCircle,
  PauseCircle,
  Bell,
  FileText,
  Stethoscope,
} from 'lucide-react';
import { toast } from 'sonner';

// ─── helpers ────────────────────────────────────────────────────────────────

function isToday(dateStr: string) {
  const d = new Date(dateStr);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

function fmtDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString('en-CA', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

function fmtTime(dateStr: string) {
  return new Date(dateStr).toLocaleTimeString('en-CA', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

// ─── component ───────────────────────────────────────────────────────────────

export default function ProviderDashboard() {
  const { user } = useAuth();

  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<any>(null);
  const [allAppointments, setAll] = useState<any[]>([]);
  const [totalEarnings, setEarnings] = useState(0);
  const [processingId, setProcessing] = useState<string | null>(null);

  // ── reason modal state ────────────────────────────────────────────────────
  const [reasonModal, setReasonModal] = useState<{
    open: boolean;
    action: 'hold' | 'reject';
    appointmentId: string;
    patientName: string;
  } | null>(null);
  const [reasonText, setReasonText] = useState('');
  const [submittingReason, setSubmittingReason] = useState(false);

  // ── derived lists ─────────────────────────────────────────────────────────
  const pending = allAppointments.filter((a) => a.status === 'pending');
  const todayConfirmed = allAppointments.filter(
    (a) =>
      isToday(a.scheduled_at) &&
      ['accepted', 'confirmed', 'in_progress'].includes(a.status),
  );
  const uniquePatients = new Set(
    allAppointments
      .filter((a) => !['cancelled', 'rejected'].includes(a.status))
      .map((a) => a.patient_id),
  ).size;

  // ── data loaders ──────────────────────────────────────────────────────────
  const loadAppointments = async (profileId: string): Promise<any[]> => {
    const { data, error } = await supabase
      .from('appointments')
      .select('*, patient_profiles(full_name, date_of_birth)')
      .eq('provider_id', profileId)
      .order('scheduled_at', { ascending: true });

    if (error) {
      console.error('appointments fetch error:', error);
      return [];
    }
    return data || [];
  };

  // ── initial load ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    const boot = async () => {
      setLoading(true);
      try {
        const { data: prof } = await supabase
          .from('provider_profiles')
          .select('*')
          .eq('user_id', user.id)
          .maybeSingle();

        if (cancelled) return;
        setProfile(prof);
        if (!prof) return;

        const appts = await loadAppointments(prof.id);
        if (cancelled) return;
        setAll(appts);

        const { data: pays } = await supabase
          .from('payments')
          .select('provider_payout')
          .eq('provider_id', prof.id)
          .eq('status', 'completed');

        if (cancelled) return;
        setEarnings(pays?.reduce((s, p) => s + p.provider_payout, 0) ?? 0);
      } catch (err) {
        console.error('Dashboard boot error:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    boot();
    return () => { cancelled = true; };
  }, [user?.id]);

  // ── realtime ──────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!profile?.id) return;

    const ch = supabase
      .channel(`dash_${profile.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'appointments',
          filter: `provider_id=eq.${profile.id}`,
        },
        async () => {
          const appts = await loadAppointments(profile.id);
          setAll(appts);
        },
      )
      .subscribe();

    return () => { supabase.removeChannel(ch); };
  }, [profile?.id]);

  // ── actions ───────────────────────────────────────────────────────────────
  const handleAccept = async (id: string) => {
    setProcessing(id);
    const { error } = await supabase
      .from('appointments')
      .update({ status: 'accepted' })
      .eq('id', id);
    setProcessing(null);
    if (error) {
      toast.error('Failed to accept appointment');
    } else {
      setAll((prev) => prev.map((a) => (a.id === id ? { ...a, status: 'accepted' } : a)));
      toast.success('Appointment accepted');
    }
  };

  const openReasonModal = (
    action: 'hold' | 'reject',
    appointmentId: string,
    patientName: string,
  ) => {
    setReasonText('');
    setReasonModal({ open: true, action, appointmentId, patientName });
  };

  const submitReason = async () => {
    if (!reasonModal) return;
    setSubmittingReason(true);
    const newStatus = reasonModal.action === 'hold' ? 'on_hold' : 'rejected';
    const { error } = await supabase
      .from('appointments')
      .update({
        status: newStatus,
        provider_reason: reasonText.trim() || null,
      })
      .eq('id', reasonModal.appointmentId);
    setSubmittingReason(false);
    if (error) {
      toast.error(
        `Failed to ${reasonModal.action === 'hold' ? 'put on hold' : 'reject'} appointment`,
      );
    } else {
      const { action, appointmentId } = reasonModal;
      const newStatus = action === 'hold' ? 'on_hold' : 'rejected';
      setAll((prev) =>
        prev.map((a) =>
          a.id === appointmentId
            ? { ...a, status: newStatus, provider_reason: reasonText.trim() || null }
            : a,
        ),
      );
      toast.success(
        action === 'hold'
          ? 'Appointment placed on hold. Patient has been notified.'
          : 'Appointment rejected. Patient has been notified.',
      );
      setReasonModal(null);
    }
  };

  // ── loading / gate screens ────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="max-w-2xl mx-auto py-20 text-center space-y-6">
        <div className="w-20 h-20 bg-primary/10 rounded-full flex items-center justify-center mx-auto">
          <AlertCircle className="w-10 h-10 text-primary" />
        </div>
        <div className="space-y-2">
          <h1 className="text-3xl font-bold">Welcome to OpenCare</h1>
          <p className="text-slate-500">You haven't completed your provider onboarding yet.</p>
        </div>
        <Button asChild size="lg">
          <Link to="/provider/onboarding">Complete Onboarding</Link>
        </Button>
      </div>
    );
  }

  if (profile.verification_status === 'pending') {
    return (
      <div className="max-w-2xl mx-auto py-20 text-center space-y-6">
        <div className="w-20 h-20 bg-amber-100 rounded-full flex items-center justify-center mx-auto">
          <Clock className="w-10 h-10 text-amber-600" />
        </div>
        <div className="space-y-2">
          <h1 className="text-3xl font-bold">Verification Pending</h1>
          <p className="text-slate-500 max-w-md mx-auto">
            Our team is reviewing your application. This usually takes 24–48 hours.
          </p>
        </div>
        <Button variant="outline" asChild>
          <Link to="/provider/application-review">Review My Application</Link>
        </Button>
      </div>
    );
  }

  // ── main dashboard ────────────────────────────────────────────────────────

  return (
    <div className="space-y-8">

      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">
            Welcome back, {profile.full_name.split(' ')[0]}
          </h1>
          <p className="text-slate-500">Here's your practice at a glance.</p>
        </div>
        <Badge className="bg-green-100 text-green-700 hover:bg-green-100 border-none px-3 py-1 w-fit">
          <span className="w-2 h-2 rounded-full bg-green-500 mr-2 animate-pulse" />
          Active & Online
        </Badge>
      </div>

      {/* ── Stats row ── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card className="border-slate-200">
          <CardContent className="p-6 flex items-center gap-4">
            <div className="w-12 h-12 bg-blue-50 rounded-xl flex items-center justify-center text-blue-600">
              <Users className="w-6 h-6" />
            </div>
            <div>
              <p className="text-sm text-slate-500 font-medium">Total Patients</p>
              <h3 className="text-2xl font-bold">{uniquePatients}</h3>
            </div>
          </CardContent>
        </Card>

        <Card className={`border-slate-200 ${pending.length > 0 ? 'border-amber-300 bg-amber-50/50' : ''}`}>
          <CardContent className="p-6 flex items-center gap-4">
            <div className="w-12 h-12 bg-amber-50 rounded-xl flex items-center justify-center text-amber-600">
              <Bell className="w-6 h-6" />
            </div>
            <div>
              <p className="text-sm text-slate-500 font-medium">Pending Requests</p>
              <h3 className="text-2xl font-bold">{pending.length}</h3>
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200">
          <CardContent className="p-6 flex items-center gap-4">
            <div className="w-12 h-12 bg-green-50 rounded-xl flex items-center justify-center text-green-600">
              <TrendingUp className="w-6 h-6" />
            </div>
            <div>
              <p className="text-sm text-slate-500 font-medium">Total Earnings</p>
              <h3 className="text-2xl font-bold">${totalEarnings.toFixed(2)}</h3>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-8">

          {/* ── Pending Booking Requests ── */}
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold flex items-center gap-2">
                <Bell className="w-5 h-5 text-amber-500" />
                Booking Requests
                {pending.length > 0 && (
                  <span className="ml-1 inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-100 text-amber-700 text-xs font-bold">
                    {pending.length}
                  </span>
                )}
              </h2>
            </div>

            {pending.length === 0 ? (
              <Card className="border-dashed border-slate-300 bg-slate-50/50">
                <CardContent className="py-8 text-center">
                  <p className="text-slate-500 text-sm">No pending booking requests.</p>
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-3">
                {pending.map((appt) => {
                  const name = appt.patient_profiles?.full_name ?? 'Patient';
                  const isProcessing = processingId === appt.id;
                  return (
                    <Card key={appt.id} className="border-amber-200 bg-white shadow-sm">
                      <CardContent className="p-5">
                        {/* Patient info + status */}
                        <div className="flex items-start justify-between gap-4 mb-4">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center font-bold text-primary text-sm shrink-0">
                              {name.charAt(0)}
                            </div>
                            <div>
                              <p className="font-semibold text-slate-900">{name}</p>
                              <p className="text-xs text-slate-400">New booking request</p>
                            </div>
                          </div>
                          <Badge className="bg-yellow-100 text-yellow-700 border-none shrink-0">
                            Pending
                          </Badge>
                        </div>

                        {/* Booking details grid */}
                        <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm mb-4 bg-slate-50 rounded-lg p-3">
                          <div>
                            <p className="text-xs text-slate-400 font-medium uppercase tracking-wide">Date</p>
                            <p className="font-medium text-slate-800">{fmtDate(appt.scheduled_at)}</p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-400 font-medium uppercase tracking-wide">Time</p>
                            <p className="font-medium text-slate-800">{fmtTime(appt.scheduled_at)}</p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-400 font-medium uppercase tracking-wide">Appointment Type</p>
                            <p className="font-medium text-slate-800 capitalize">{appt.appointment_type}</p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-400 font-medium uppercase tracking-wide">Consultation</p>
                            <p className="font-medium text-slate-800 capitalize">{appt.consultation_type}</p>
                          </div>
                        </div>

                        {/* Patient notes */}
                        {appt.patient_notes && (
                          <div className="mb-4 p-3 bg-blue-50 border border-blue-100 rounded-lg flex items-start gap-2">
                            <FileText className="w-4 h-4 text-blue-500 shrink-0 mt-0.5" />
                            <div>
                              <p className="text-xs font-semibold text-blue-700 mb-0.5">Patient's Reason</p>
                              <p className="text-sm text-blue-800">{appt.patient_notes}</p>
                            </div>
                          </div>
                        )}

                        {/* Action buttons */}
                        <div className="flex items-center gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            className="flex-1 border-red-200 text-red-600 hover:bg-red-50"
                            disabled={isProcessing}
                            onClick={() => openReasonModal('reject', appt.id, name)}
                          >
                            <XCircle className="w-4 h-4 mr-1.5" />
                            Reject
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="flex-1 border-amber-200 text-amber-600 hover:bg-amber-50"
                            disabled={isProcessing}
                            onClick={() => openReasonModal('hold', appt.id, name)}
                          >
                            <PauseCircle className="w-4 h-4 mr-1.5" />
                            Hold
                          </Button>
                          <Button
                            size="sm"
                            className="flex-1 bg-green-600 hover:bg-green-700 text-white"
                            disabled={isProcessing}
                            onClick={() => handleAccept(appt.id)}
                          >
                            {isProcessing ? (
                              <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                            ) : (
                              <CheckCircle className="w-4 h-4 mr-1.5" />
                            )}
                            Accept
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
          </section>

          {/* ── Today's Schedule ── */}
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold flex items-center gap-2">
                <Clock className="w-5 h-5 text-primary" />
                Today's Schedule
              </h2>
              <Button variant="ghost" size="sm" asChild>
                <Link to="/provider/schedule">Full Calendar</Link>
              </Button>
            </div>

            {todayConfirmed.length === 0 ? (
              <Card className="border-dashed border-slate-300 bg-slate-50/50">
                <CardContent className="py-8 text-center">
                  <p className="text-slate-500 text-sm">No confirmed appointments today.</p>
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-4">
                {todayConfirmed.map((appt) => (
                  <Card key={appt.id} className="hover:shadow-md transition-all border-slate-200">
                    <CardContent className="p-0">
                      <div className="flex flex-col md:flex-row md:items-center p-6 gap-6">
                        <div className="flex flex-col items-center justify-center w-20 h-20 bg-slate-50 rounded-2xl text-slate-900 border border-slate-100 shrink-0">
                          <span className="text-lg font-black">
                            {new Date(appt.scheduled_at).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                              hour12: false,
                            })}
                          </span>
                        </div>
                        <div className="flex-1 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h4 className="font-bold text-lg">
                              {appt.patient_profiles?.full_name ?? 'Patient'}
                            </h4>
                            <Badge variant="secondary" className="capitalize">
                              {appt.consultation_type}
                            </Badge>
                            <Badge
                              variant="outline"
                              className="capitalize text-green-700 border-green-200"
                            >
                              {appt.status}
                            </Badge>
                          </div>
                          <p className="text-sm text-slate-500 capitalize">
                            {appt.appointment_type} Consultation
                          </p>
                          {appt.patient_notes && (
                            <p className="text-xs text-slate-400 mt-1 line-clamp-1">
                              Note: {appt.patient_notes}
                            </p>
                          )}
                        </div>
                        <Button asChild className="bg-primary hover:bg-primary/90 shrink-0">
                          <Link to={`/provider/consultation/${appt.id}`}>
                            <Video className="w-4 h-4 mr-2" />
                            Start Call
                          </Link>
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* ── Sidebar ── */}
        <div className="space-y-6">
          <Card className="border-slate-200">
            <CardHeader>
              <CardTitle className="text-lg">Quick Actions</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <Button variant="outline" className="w-full justify-start" asChild>
                <Link to="/provider/schedule">
                  <Calendar className="w-4 h-4 mr-2" />
                  Full Schedule
                </Link>
              </Button>
              <Button variant="outline" className="w-full justify-start" asChild>
                <Link to="/provider/earnings">
                  <DollarSign className="w-4 h-4 mr-2" />
                  View Earnings
                </Link>
              </Button>
              <Button variant="outline" className="w-full justify-start" asChild>
                <Link to="/provider/patients">
                  <Users className="w-4 h-4 mr-2" />
                  My Patient List
                </Link>
              </Button>
              <Button variant="outline" className="w-full justify-start" asChild>
                <Link to="/provider/prescriptions">
                  <Stethoscope className="w-4 h-4 mr-2" />
                  Prescriptions
                </Link>
              </Button>
            </CardContent>
          </Card>

          <Card className="bg-primary text-white border-none shadow-xl">
            <CardHeader>
              <CardTitle className="text-lg">Need Assistance?</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-primary-foreground/80">
                Our provider support team is here to help with any clinical or platform questions.
              </p>
              <Button variant="secondary" className="w-full">
                Contact Provider Support
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* ── Reason Modal (Hold / Reject) ── */}
      <Dialog
        open={!!reasonModal?.open}
        onOpenChange={(open) => { if (!open) setReasonModal(null); }}
      >
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>
              {reasonModal?.action === 'hold' ? 'Put Appointment on Hold' : 'Reject Appointment'}
            </DialogTitle>
            <DialogDescription>
              {reasonModal?.action === 'hold'
                ? `Putting ${reasonModal?.patientName}'s appointment on hold. The patient will see your reason.`
                : `Rejecting ${reasonModal?.patientName}'s appointment. The patient will see your reason.`}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <label className="text-sm font-medium text-slate-700">
              Reason{' '}
              <span className="text-slate-400 font-normal">(optional but recommended)</span>
            </label>
            <Textarea
              placeholder={
                reasonModal?.action === 'hold'
                  ? 'e.g. I need to review your medical history before confirming...'
                  : 'e.g. I am not available on this date. Please rebook for another time...'
              }
              value={reasonText}
              onChange={(e) => setReasonText(e.target.value)}
              rows={4}
              className="resize-none"
            />
          </div>

          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              onClick={() => setReasonModal(null)}
              disabled={submittingReason}
            >
              Cancel
            </Button>
            <Button
              onClick={submitReason}
              disabled={submittingReason}
              className={
                reasonModal?.action === 'reject'
                  ? 'bg-red-600 hover:bg-red-700 text-white'
                  : 'bg-amber-500 hover:bg-amber-600 text-white'
              }
            >
              {submittingReason && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
              {reasonModal?.action === 'hold' ? 'Put on Hold' : 'Reject Appointment'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
