import { useState, useEffect } from 'react';
import { supabase } from '@/src/lib/supabase';
import { useAuth } from '@/src/lib/auth-context';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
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
  Loader2,
  AlertCircle,
  CheckCircle,
  XCircle,
  PauseCircle,
  FileText,
  Clock,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';

// ─── helpers ─────────────────────────────────────────────────────────────────

function fmtDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString('en-CA', {
    weekday: 'short',
    year: 'numeric',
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

const STATUS_STYLES: Record<string, string> = {
  pending: 'bg-yellow-100 text-yellow-700',
  on_hold: 'bg-amber-100 text-amber-700',
  accepted: 'bg-green-100 text-green-700',
};

// ─── component ────────────────────────────────────────────────────────────────

export default function PatientQueue() {
  const { user } = useAuth();

  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<any>(null);
  const [queue, setQueue] = useState<any[]>([]);
  const [processingId, setProcessing] = useState<string | null>(null);

  const [reasonModal, setReasonModal] = useState<{
    open: boolean;
    action: 'hold' | 'reject';
    appointmentId: string;
    patientName: string;
  } | null>(null);
  const [reasonText, setReasonText] = useState('');
  const [submittingReason, setSubmittingReason] = useState(false);

  // ── data loader ───────────────────────────────────────────────────────────
  const loadQueue = async (profileId: string) => {
    console.log('[PatientQueue] loading queue for provider_profiles.id =', profileId);

    const { data, error } = await supabase
      .from('appointments')
      .select('*, patient_profiles(full_name, date_of_birth)')
      .eq('provider_id', profileId)
      .in('status', ['pending', 'on_hold', 'accepted'])
      .order('scheduled_at', { ascending: true });

    console.log('[PatientQueue] queue result:', data);
    console.log('[PatientQueue] queue error:', error);

    if (error) {
      console.error('[PatientQueue] fetch error:', error);
      return [];
    }
    return data || [];
  };

  // ── initial load ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    const boot = async () => {
      console.log('[PatientQueue] auth user.id =', user.id);
      setLoading(true);
      try {
        const { data: prof } = await supabase
          .from('provider_profiles')
          .select('*')
          .eq('user_id', user.id)
          .maybeSingle();

        console.log('[PatientQueue] resolved provider_profile =', prof);

        if (cancelled) return;
        setProfile(prof);
        if (!prof) return;

        const items = await loadQueue(prof.id);
        if (cancelled) return;
        setQueue(items);
      } catch (err) {
        console.error('[PatientQueue] boot error:', err);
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
      .channel(`queue_${profile.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'appointments',
          filter: `provider_id=eq.${profile.id}`,
        },
        async () => {
          const items = await loadQueue(profile.id);
          setQueue(items);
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
      setQueue((prev) => prev.map((a) => (a.id === id ? { ...a, status: 'accepted' } : a)));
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
      const resolvedStatus = action === 'hold' ? 'on_hold' : 'rejected';
      // rejected items fall out of the queue filters — remove them
      if (resolvedStatus === 'rejected') {
        setQueue((prev) => prev.filter((a) => a.id !== appointmentId));
      } else {
        setQueue((prev) =>
          prev.map((a) =>
            a.id === appointmentId
              ? { ...a, status: resolvedStatus, provider_reason: reasonText.trim() || null }
              : a,
          ),
        );
      }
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
      <div className="max-w-2xl mx-auto py-20 text-center space-y-4">
        <AlertCircle className="w-10 h-10 text-amber-500 mx-auto" />
        <h2 className="text-xl font-bold">Provider profile not found</h2>
        <p className="text-slate-500">Complete onboarding before accessing the patient queue.</p>
      </div>
    );
  }

  // ── main page ─────────────────────────────────────────────────────────────

  const pending = queue.filter((a) => a.status === 'pending');
  const onHold = queue.filter((a) => a.status === 'on_hold');
  const accepted = queue.filter((a) => a.status === 'accepted');

  return (
    <div className="space-y-8">

      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold tracking-tight flex items-center gap-3">
          <Clock className="w-7 h-7 text-primary" />
          Patient Queue
        </h1>
        <p className="text-slate-500 mt-1">
          Review booking requests and manage your upcoming appointments.
        </p>
      </div>

      {/* Summary badges */}
      <div className="flex flex-wrap gap-3">
        <div className="flex items-center gap-2 bg-yellow-50 border border-yellow-200 rounded-lg px-4 py-2">
          <Users className="w-4 h-4 text-yellow-600" />
          <span className="text-sm font-medium text-yellow-700">
            {pending.length} Pending
          </span>
        </div>
        <div className="flex items-center gap-2 bg-amber-50 border border-amber-200 rounded-lg px-4 py-2">
          <PauseCircle className="w-4 h-4 text-amber-600" />
          <span className="text-sm font-medium text-amber-700">
            {onHold.length} On Hold
          </span>
        </div>
        <div className="flex items-center gap-2 bg-green-50 border border-green-200 rounded-lg px-4 py-2">
          <CheckCircle className="w-4 h-4 text-green-600" />
          <span className="text-sm font-medium text-green-700">
            {accepted.length} Accepted
          </span>
        </div>
      </div>

      {/* Empty state */}
      {queue.length === 0 && (
        <Card className="border-dashed border-slate-300 bg-slate-50/50">
          <CardContent className="py-16 text-center space-y-3">
            <div className="w-16 h-16 bg-slate-100 rounded-full flex items-center justify-center mx-auto">
              <Users className="w-8 h-8 text-slate-400" />
            </div>
            <h3 className="text-lg font-semibold text-slate-700">No patients in queue</h3>
            <p className="text-slate-500 text-sm max-w-sm mx-auto">
              When patients book appointments with you, they will appear here for your review.
            </p>
          </CardContent>
        </Card>
      )}

      {/* ── Pending section ── */}
      {pending.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-bold text-slate-800 flex items-center gap-2">
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-yellow-100 text-yellow-700 text-xs font-bold">
              {pending.length}
            </span>
            Pending Requests
          </h2>
          <div className="space-y-3">
            {pending.map((appt) => (
              <QueueCard
                key={appt.id}
                appt={appt}
                processingId={processingId}
                onAccept={handleAccept}
                onHold={(id, name) => openReasonModal('hold', id, name)}
                onReject={(id, name) => openReasonModal('reject', id, name)}
              />
            ))}
          </div>
        </section>
      )}

      {/* ── On Hold section ── */}
      {onHold.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-bold text-slate-800 flex items-center gap-2">
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-100 text-amber-700 text-xs font-bold">
              {onHold.length}
            </span>
            On Hold
          </h2>
          <div className="space-y-3">
            {onHold.map((appt) => (
              <QueueCard
                key={appt.id}
                appt={appt}
                processingId={processingId}
                onAccept={handleAccept}
                onHold={(id, name) => openReasonModal('hold', id, name)}
                onReject={(id, name) => openReasonModal('reject', id, name)}
              />
            ))}
          </div>
        </section>
      )}

      {/* ── Accepted section ── */}
      {accepted.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-bold text-slate-800 flex items-center gap-2">
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-green-100 text-green-700 text-xs font-bold">
              {accepted.length}
            </span>
            Accepted
          </h2>
          <div className="space-y-3">
            {accepted.map((appt) => (
              <QueueCard
                key={appt.id}
                appt={appt}
                processingId={processingId}
                onAccept={handleAccept}
                onHold={(id, name) => openReasonModal('hold', id, name)}
                onReject={(id, name) => openReasonModal('reject', id, name)}
              />
            ))}
          </div>
        </section>
      )}

      {/* ── Reason Modal ── */}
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

// ─── QueueCard sub-component ──────────────────────────────────────────────────

interface QueueCardProps {
  appt: any;
  processingId: string | null;
  onAccept: (id: string) => void;
  onHold: (id: string, name: string) => void;
  onReject: (id: string, name: string) => void;
}

function QueueCard({ appt, processingId, onAccept, onHold, onReject }: QueueCardProps) {
  const name = appt.patient_profiles?.full_name ?? 'Patient';
  const isProcessing = processingId === appt.id;
  const isAccepted = appt.status === 'accepted';

  const statusStyle =
    appt.status === 'pending'
      ? 'bg-yellow-100 text-yellow-700'
      : appt.status === 'on_hold'
      ? 'bg-amber-100 text-amber-700'
      : 'bg-green-100 text-green-700';

  return (
    <Card className="border-slate-200 bg-white shadow-sm">
      <CardContent className="p-5">
        {/* Patient info + status */}
        <div className="flex items-start justify-between gap-4 mb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center font-bold text-primary text-sm shrink-0">
              {name.charAt(0)}
            </div>
            <div>
              <p className="font-semibold text-slate-900">{name}</p>
              <p className="text-xs text-slate-400 capitalize">
                {appt.appointment_type ?? 'Appointment'}
              </p>
            </div>
          </div>
          <Badge className={`${statusStyle} border-none shrink-0 capitalize`}>
            {appt.status === 'on_hold' ? 'On Hold' : appt.status}
          </Badge>
        </div>

        {/* Details grid */}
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
            <p className="text-xs text-slate-400 font-medium uppercase tracking-wide">Consultation</p>
            <p className="font-medium text-slate-800 capitalize">{appt.consultation_type ?? '—'}</p>
          </div>
          <div>
            <p className="text-xs text-slate-400 font-medium uppercase tracking-wide">Type</p>
            <p className="font-medium text-slate-800 capitalize">{appt.appointment_type ?? '—'}</p>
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

        {/* Provider reason (if on hold) */}
        {appt.provider_reason && (
          <div className="mb-4 p-3 bg-amber-50 border border-amber-100 rounded-lg flex items-start gap-2">
            <FileText className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-semibold text-amber-700 mb-0.5">Hold Reason</p>
              <p className="text-sm text-amber-800">{appt.provider_reason}</p>
            </div>
          </div>
        )}

        {/* Action buttons — accepted items only get reject/hold */}
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            className="flex-1 border-red-200 text-red-600 hover:bg-red-50"
            disabled={isProcessing}
            onClick={() => onReject(appt.id, name)}
          >
            <XCircle className="w-4 h-4 mr-1.5" />
            Reject
          </Button>
          {!isAccepted && (
            <Button
              size="sm"
              variant="outline"
              className="flex-1 border-amber-200 text-amber-600 hover:bg-amber-50"
              disabled={isProcessing}
              onClick={() => onHold(appt.id, name)}
            >
              <PauseCircle className="w-4 h-4 mr-1.5" />
              Hold
            </Button>
          )}
          {!isAccepted && (
            <Button
              size="sm"
              className="flex-1 bg-green-600 hover:bg-green-700 text-white"
              disabled={isProcessing}
              onClick={() => onAccept(appt.id)}
            >
              {isProcessing ? (
                <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
              ) : (
                <CheckCircle className="w-4 h-4 mr-1.5" />
              )}
              Accept
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
