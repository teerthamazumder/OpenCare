import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/src/lib/supabase';
import { useAuth } from '@/src/lib/auth-context';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button, buttonVariants } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { format, addDays } from 'date-fns';
import {
  Calendar as CalendarIcon,
  Video,
  Mic,
  MessageSquare,
  Clock,
  CreditCard,
  Loader2,
  CheckCircle2,
  Building2,
  Send,
} from 'lucide-react';
import { toast } from 'sonner';
import { ConsultationType, AppointmentType } from '@/src/types/database';

interface BookingDialogProps {
  provider: any;
  isOpen: boolean;
  onClose: () => void;
}

// ── Selectable card — the core primitive used for both selector groups ────────
// Clicking anywhere on the card fires onSelect. No RadioGroup/RadioGroupItem
// involved; state is owned entirely by BookingDialog.
interface SelectCardProps {
  selected: boolean;
  onSelect: () => void;
  children: React.ReactNode;
}

function SelectCard({ selected, onSelect, children }: SelectCardProps) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      className={cn(
        'flex flex-col items-center gap-2 p-3 rounded-xl border-2 cursor-pointer transition-colors select-none',
        selected
          ? 'border-primary bg-primary/5 text-primary'
          : 'border-slate-100 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-200',
      )}
    >
      {children}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────

export default function BookingDialog({ provider, isOpen, onClose }: BookingDialogProps) {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'stripe' | 'manual'>('stripe');
  const [bookedAppointmentId, setBookedAppointmentId] = useState<string | null>(null);

  // ── Selection state ─────────────────────────────────────────────────────────
  const [consultationType, setConsultationType] = useState<ConsultationType>('video');
  const [patientNotes, setPatientNotes] = useState('');
  const [appointmentType, setAppointmentType] = useState<AppointmentType>(
    provider?.is_available_urgently ? 'urgent' : 'scheduled',
  );
  const canBookUrgent    = !!provider?.is_available_urgently;
  const canBookScheduled = provider?.accepting_scheduled_bookings !== false;
  const [date, setDate] = useState<Date | undefined>(new Date());
  const [selectedTime, setSelectedTime] = useState<string | null>(null);

  const availableTimes = ['09:00', '10:00', '11:00', '13:00', '14:00', '15:00', '16:00'];

  // ── Debug logging ───────────────────────────────────────────────────────────
  const logState = (label: string) => {
    console.log(`[BookingDialog] ${label}`, {
      consultationType,
      appointmentType,
      date: date?.toISOString(),
      selectedTime,
    });
  };

  // ── Type setters with logging ───────────────────────────────────────────────
  const handleConsultationType = (val: ConsultationType) => {
    setConsultationType(val);
    console.log('[BookingDialog] consultationType →', val);
  };

  const handleAppointmentType = (val: AppointmentType) => {
    setAppointmentType(val);
    console.log('[BookingDialog] appointmentType →', val);
    // When switching to urgent, clear scheduled-specific choices
    if (val === 'urgent') {
      setDate(undefined);
      setSelectedTime(null);
    } else {
      setDate(new Date());
    }
  };

  const handleTimeSelect = (time: string) => {
    setSelectedTime(time);
    console.log('[BookingDialog] selectedTime →', time);
  };

  // ── Step 1 → 2 ─────────────────────────────────────────────────────────────
  const handleNext = () => {
    logState('→ Review Booking');
    setStep(2);
  };

  // ── Booking submit ──────────────────────────────────────────────────────────
  const handleBooking = async () => {
    if (!user) return;
    logState('→ Pay & Book');
    console.log('[BookingDialog] auth user id:', user.id);

    setLoading(true);
    try {
      // Get patient profile — maybeSingle() returns null instead of an error
      // when no row exists, which is safer than .single()
      const { data: patient, error: patientError } = await supabase
        .from('patient_profiles')
        .select('id')
        .eq('user_id', user.id)
        .maybeSingle();

      console.log('[BookingDialog] patient profile fetch →', { patient, patientError });
      if (patientError) throw patientError;
      if (!patient) throw new Error('Patient profile not found. Please complete your profile setup first.');

      console.log('[BookingDialog] patient_profiles.id:', patient.id);
      console.log('[BookingDialog] provider_profiles.id:', provider.id);

      const scheduledAt =
        appointmentType === 'urgent'
          ? new Date().toISOString()
          : new Date(`${format(date!, 'yyyy-MM-dd')}T${selectedTime}:00`).toISOString();

      const appointmentPayload = {
        patient_id: patient.id,
        provider_id: provider.id,
        scheduled_at: scheduledAt,
        consultation_type: consultationType,
        appointment_type: appointmentType,
        status: 'pending',
        duration_minutes: 30,
        patient_notes: patientNotes.trim() || null,
      };
      console.log('[BookingDialog] appointment insert payload:', appointmentPayload);

      const { data: appointment, error: appointmentError } = await supabase
        .from('appointments')
        .insert(appointmentPayload)
        .select()
        .single();

      console.log('[BookingDialog] appointment insert response →', { appointment, appointmentError });
      if (appointmentError) throw appointmentError;

      // Payment record
      const platformFee   = parseFloat((provider.consultation_fee * 0.19).toFixed(2));
      const providerPayout = parseFloat((provider.consultation_fee - platformFee).toFixed(2));

      const paymentPayload = {
        appointment_id: appointment.id,
        patient_id: patient.id,
        provider_id: provider.id,
        gross_amount: provider.consultation_fee,
        platform_fee: platformFee,
        provider_payout: providerPayout,
        payment_method: paymentMethod,
        status: 'pending',
      };
      console.log('[BookingDialog] payment insert payload:', paymentPayload);

      const { data: paymentData, error: paymentError } = await supabase
        .from('payments')
        .insert(paymentPayload)
        .select()
        .single();

      console.log('[BookingDialog] payment insert response →', { paymentData, paymentError });
      if (paymentError) throw paymentError;

      // ── Stripe: redirect directly to Stripe Checkout ─────────────────────────
      if (paymentMethod === 'stripe' && paymentData?.id) {
        try {
          const { data: { session: authSession } } = await supabase.auth.getSession();
          const res = await fetch('/api/payments/create-checkout-session', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${authSession?.access_token}`,
            },
            body: JSON.stringify({ paymentId: paymentData.id }),
          });
          if (res.ok) {
            const { checkoutUrl } = await res.json();
            console.log('[BookingDialog] Redirecting to Stripe Checkout…');
            window.location.href = checkoutUrl;
            return; // browser is navigating away — no need to show step 3
          }
          const errBody = await res.json().catch(() => ({}));
          console.warn('[BookingDialog] Checkout session failed:', errBody.error);
          // Fall through: booking succeeded but checkout failed — show step 3 with "Go to Payments"
        } catch (checkoutErr) {
          console.warn('[BookingDialog] Checkout session request error:', checkoutErr);
          // Fall through to step 3
        }
      }

      setBookedAppointmentId(appointment.id);
      setStep(3);
    } catch (error: any) {
      console.error('[BookingDialog] Booking error:', error);
      toast.error(error.message || 'Booking failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  // ── Close / reset ───────────────────────────────────────────────────────────
  const resetAndClose = () => {
    const wasSuccess = step === 3;
    setStep(1);
    setConsultationType('video');
    setAppointmentType(provider?.is_available_urgently ? 'urgent' : 'scheduled');
    setDate(new Date());
    setSelectedTime(null);
    setPatientNotes('');
    setPaymentMethod('stripe');
    setBookedAppointmentId(null);
    onClose();
    // After a successful booking always go to /patient/payments so the
    // patient can complete the card payment or submit a manual reference.
    if (wasSuccess) navigate('/patient/payments');
  };

  const canProceed =
    (appointmentType === 'urgent' && canBookUrgent) ||
    (appointmentType === 'scheduled' && canBookScheduled && !!date && !!selectedTime);

  // ─────────────────────────────────────────────────────────────────────────────

  return (
    <Dialog open={isOpen} onOpenChange={resetAndClose}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>
            {step === 1 && 'Consultation Details'}
            {step === 2 && 'Review & Pay'}
            {step === 3 && 'Booking Confirmed!'}
          </DialogTitle>
          <DialogDescription>
            {step === 1 && 'Choose how and when you want to connect.'}
            {step === 2 && 'Confirm your appointment details and complete payment.'}
            {step === 3 && 'Your appointment has been successfully booked.'}
          </DialogDescription>
        </DialogHeader>

        {/* ── Step 1: Select type, date, time ── */}
        {step === 1 && (
          <div className="space-y-6 py-4">

            {/* Consultation Type */}
            <div className="space-y-3">
              <Label>Consultation Type</Label>
              <div className="grid grid-cols-3 gap-4">
                <SelectCard
                  selected={consultationType === 'video'}
                  onSelect={() => handleConsultationType('video')}
                >
                  <Video className="w-5 h-5" />
                  <span className="text-xs font-medium">Video</span>
                </SelectCard>

                <SelectCard
                  selected={consultationType === 'voice'}
                  onSelect={() => handleConsultationType('voice')}
                >
                  <Mic className="w-5 h-5" />
                  <span className="text-xs font-medium">Voice</span>
                </SelectCard>

                <SelectCard
                  selected={consultationType === 'text'}
                  onSelect={() => handleConsultationType('text')}
                >
                  <MessageSquare className="w-5 h-5" />
                  <span className="text-xs font-medium">Text</span>
                </SelectCard>
              </div>
            </div>

            {/* Appointment Type */}
            <div className="space-y-3">
              <Label>Appointment Type</Label>
              <div className={cn('grid gap-4', (canBookUrgent && canBookScheduled) ? 'grid-cols-2' : 'grid-cols-1')}>
                {canBookUrgent && (
                  <SelectCard
                    selected={appointmentType === 'urgent'}
                    onSelect={() => handleAppointmentType('urgent')}
                  >
                    <Clock className="w-5 h-5" />
                    <span className="text-xs font-medium">Immediate Now</span>
                  </SelectCard>
                )}
                {canBookScheduled && (
                  <SelectCard
                    selected={appointmentType === 'scheduled'}
                    onSelect={() => handleAppointmentType('scheduled')}
                  >
                    <CalendarIcon className="w-5 h-5" />
                    <span className="text-xs font-medium">Schedule Later</span>
                  </SelectCard>
                )}
                {!canBookUrgent && !canBookScheduled && (
                  <p className="text-sm text-slate-500 text-center col-span-2 py-2">
                    This provider is not accepting bookings at this time.
                  </p>
                )}
              </div>
            </div>

            {/* Date + Time — only when scheduled */}
            {appointmentType === 'scheduled' && (
              <div className="space-y-4 animate-in fade-in slide-in-from-top-2">
                {/* Date picker */}
                <div className="space-y-2">
                  <Label>Select Date</Label>
                  <Popover>
                    {/* Base UI PopoverTrigger is already a <button> — style it directly, no asChild needed */}
                    <PopoverTrigger
                      className={cn(
                        buttonVariants({ variant: 'outline' }),
                        'w-full justify-start text-left font-normal',
                      )}
                    >
                      <CalendarIcon className="mr-2 h-4 w-4" />
                      {date ? format(date, 'PPP') : <span className="text-muted-foreground">Pick a date</span>}
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0">
                      <Calendar
                        mode="single"
                        selected={date}
                        onSelect={(d) => {
                          setDate(d);
                          console.log('[BookingDialog] date →', d?.toISOString());
                        }}
                        disabled={(d) => d < new Date() || d > addDays(new Date(), 14)}
                        initialFocus
                      />
                    </PopoverContent>
                  </Popover>
                </div>

                {/* Time slots */}
                <div className="space-y-2">
                  <Label>Select Time</Label>
                  <div className="grid grid-cols-4 gap-2">
                    {availableTimes.map((time) => (
                      <button
                        key={time}
                        type="button"
                        onClick={() => handleTimeSelect(time)}
                        className={cn(
                          'rounded-md border px-2 py-1.5 text-xs font-medium transition-colors',
                          selectedTime === time
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
                        )}
                      >
                        {time}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Reason for visit */}
            <div className="space-y-2">
              <Label>
                Reason for Visit{' '}
                <span className="text-slate-400 font-normal text-xs">(optional)</span>
              </Label>
              <Textarea
                placeholder="Describe your symptoms or reason for the consultation..."
                value={patientNotes}
                onChange={(e) => setPatientNotes(e.target.value)}
                rows={3}
                className="resize-none text-sm"
              />
            </div>
          </div>
        )}

        {/* ── Step 2: Review ── */}
        {step === 2 && (
          <div className="space-y-6 py-4">
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-100 space-y-4">
              <div className="flex justify-between items-center">
                <span className="text-sm text-slate-500">Provider</span>
                <span className="font-bold">{provider.full_name}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-sm text-slate-500">Consultation</span>
                <span className="capitalize font-medium">{consultationType}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-sm text-slate-500">Appointment</span>
                <span className="capitalize font-medium">{appointmentType}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-sm text-slate-500">Date & Time</span>
                <span className="font-medium">
                  {appointmentType === 'urgent'
                    ? 'Immediate'
                    : `${format(date!, 'MMM dd')} at ${selectedTime}`}
                </span>
              </div>
              {patientNotes.trim() && (
                <div className="flex justify-between items-start gap-4">
                  <span className="text-sm text-slate-500 shrink-0">Your Notes</span>
                  <span className="text-sm font-medium text-right text-slate-700 max-w-[65%]">
                    {patientNotes.trim()}
                  </span>
                </div>
              )}
              <div className="pt-4 border-t border-slate-200 flex justify-between items-center">
                <span className="font-bold">Total</span>
                <span className="text-xl font-bold text-primary">${provider.consultation_fee}</span>
              </div>
            </div>

            {/* Payment method selector */}
            <div className="space-y-2">
              <p className="text-sm font-medium text-slate-700">Payment Method</p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPaymentMethod('stripe')}
                  className={cn(
                    'flex items-center gap-2 p-3 rounded-xl border-2 text-sm font-medium transition-colors text-left',
                    paymentMethod === 'stripe'
                      ? 'border-primary bg-primary/5 text-primary'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
                  )}
                >
                  <CreditCard className="w-4 h-4 shrink-0" />
                  <span>Pay with Stripe</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod('manual')}
                  className={cn(
                    'flex items-center gap-2 p-3 rounded-xl border-2 text-sm font-medium transition-colors text-left',
                    paymentMethod === 'manual'
                      ? 'border-green-500 bg-green-50 text-green-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
                  )}
                >
                  <Building2 className="w-4 h-4 shrink-0" />
                  <span>Manual Transfer</span>
                </button>
              </div>
            </div>

            {paymentMethod === 'stripe' && (
              <div className="p-4 border border-primary/20 bg-primary/5 rounded-xl flex gap-3">
                <CreditCard className="w-5 h-5 text-primary shrink-0" />
                <div className="text-xs text-slate-600">
                  <p className="font-bold text-slate-900 mb-1">Secure Payment</p>
                  You will be charged ${provider.consultation_fee} now. You can cancel for a full
                  refund up to 24 hours before the appointment.
                </div>
              </div>
            )}

            {paymentMethod === 'manual' && (
              <div className="p-4 border border-green-200 bg-green-50 rounded-xl flex gap-3">
                <Send className="w-5 h-5 text-green-600 shrink-0 mt-0.5" />
                <div className="text-xs text-slate-700 space-y-1">
                  <p className="font-bold text-slate-900">Manual Payment Instructions</p>
                  <p>After booking, send <strong>${provider.consultation_fee} CAD</strong> via Interac e-Transfer or bank wire to:</p>
                  <p className="font-mono bg-white rounded px-2 py-1 text-xs border border-green-200">payments@opencare.ca</p>
                  <p>Use your appointment ID as the transfer note. Then submit your reference in <strong>Payments</strong> so we can verify it.</p>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── Step 3: Success ── */}
        {step === 3 && (
          <div className="py-6 flex flex-col items-center text-center space-y-4">
            <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8 text-green-600" />
            </div>
            <div className="space-y-1">
              <h3 className="text-xl font-bold">Booking Confirmed!</h3>
              <p className="text-slate-500 text-sm">
                {appointmentType === 'urgent'
                  ? 'Please head to the waiting room. The provider will be with you shortly.'
                  : `Your appointment is scheduled for ${format(date!, 'PPP')} at ${selectedTime}.`}
              </p>
            </div>

            {paymentMethod === 'manual' && (
              <div className="w-full p-4 bg-amber-50 border border-amber-200 rounded-xl text-left text-xs space-y-2">
                <p className="font-semibold text-amber-800 flex items-center gap-1.5">
                  <Send className="w-3.5 h-3.5" />Payment Pending — Action Required
                </p>
                <p className="text-amber-700">
                  Send <strong>${provider.consultation_fee} CAD</strong> via Interac e-Transfer to{' '}
                  <span className="font-mono bg-white rounded px-1 border border-amber-200">payments@opencare.ca</span>
                </p>
                {bookedAppointmentId && (
                  <p className="text-amber-700">
                    Reference: <span className="font-mono font-bold">APT-{bookedAppointmentId.slice(0, 8).toUpperCase()}</span>
                  </p>
                )}
                <p className="text-amber-600">
                  Then go to <strong>Payments</strong> in the menu to submit your transfer reference. Your appointment will be confirmed once payment is verified.
                </p>
              </div>
            )}

            {paymentMethod === 'stripe' && (
              <div className="w-full p-4 bg-indigo-50 border border-indigo-200 rounded-xl text-left text-xs space-y-1.5">
                <p className="font-semibold text-indigo-800 flex items-center gap-1.5">
                  <CreditCard className="w-3.5 h-3.5" />Complete Your Card Payment
                </p>
                <p className="text-indigo-700">
                  Your appointment is reserved. Click <strong>Go to Payments</strong> below and then click <strong>Pay with Card</strong> to complete your ${provider.consultation_fee} CAD payment securely via Stripe.
                </p>
              </div>
            )}
          </div>
        )}

        {/* ── Footer ── */}
        <DialogFooter>
          {step === 1 && (
            <Button className="w-full" disabled={!canProceed} onClick={handleNext}>
              Review Booking
            </Button>
          )}
          {step === 2 && (
            <div className="flex gap-3 w-full">
              <Button variant="outline" className="flex-1" onClick={() => setStep(1)}>
                Back
              </Button>
              <Button className="flex-1" onClick={handleBooking} disabled={loading}>
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin mr-2" />
                ) : (
                  <CreditCard className="w-4 h-4 mr-2" />
                )}
                Pay & Book
              </Button>
            </div>
          )}
          {step === 3 && (
            <Button className="w-full" onClick={resetAndClose}>
              {paymentMethod === 'manual' ? 'Go to Payments & Submit Reference' : 'Go to Payments & Pay'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
