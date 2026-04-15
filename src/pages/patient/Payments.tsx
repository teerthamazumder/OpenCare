import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '@/src/lib/supabase';
import { useAuth } from '@/src/lib/auth-context';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  CreditCard,
  Landmark,
  Clock,
  CheckCircle2,
  XCircle,
  RotateCcw,
  Loader2,
  AlertCircle,
  Send,
  Receipt,
  ChevronDown,
  ChevronUp,
  DollarSign,
  ExternalLink,
  Info,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';

// ─── Types ────────────────────────────────────────────────────────────────────

interface Payment {
  id: string;
  appointment_id: string;
  gross_amount: number;
  provider_payout: number;
  payment_method: string;
  status: string;
  stripe_payment_intent_id: string | null;
  transaction_reference: string | null;
  receipt_url: string | null;
  verified_at: string | null;
  created_at: string;
  appointments: {
    id: string;
    consultation_type: string;
    scheduled_at: string;
    provider_profiles: {
      full_name: string;
    } | null;
  } | null;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmt(amount: number) {
  return new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(amount);
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-CA', {
    year: 'numeric', month: 'short', day: 'numeric',
  });
}

function referenceCode(appointmentId: string) {
  return `APT-${appointmentId.slice(0, 8).toUpperCase()}`;
}

// Determines whether a payment still needs patient action
function needsAction(p: Payment): boolean {
  if (p.status !== 'pending') return false;
  if (p.payment_method === 'stripe') return !p.stripe_payment_intent_id;
  if (p.payment_method === 'manual') return !p.transaction_reference;
  return false;
}

// Whether manual payment has been submitted and is awaiting admin verification
function awaitingVerification(p: Payment): boolean {
  return p.payment_method === 'manual' && p.status === 'pending'
    && !!p.transaction_reference && !p.verified_at;
}

// Patient-facing display status
function displayStatus(p: Payment): { label: string; cls: string } {
  if (p.status === 'completed') return { label: 'Paid',          cls: 'bg-green-100 text-green-700 border-green-200' };
  if (p.status === 'refunded')  return { label: 'Refunded',      cls: 'bg-blue-100 text-blue-700 border-blue-200' };
  if (p.status === 'failed')    return { label: 'Failed',        cls: 'bg-red-100 text-red-700 border-red-200' };
  // pending — subdivide by method + progress
  if (p.payment_method === 'stripe') {
    if (!p.stripe_payment_intent_id) return { label: 'Unpaid',   cls: 'bg-red-100 text-red-700 border-red-200' };
    return { label: 'Processing',                                  cls: 'bg-yellow-100 text-yellow-700 border-yellow-200' };
  }
  if (!p.transaction_reference) return { label: 'Unpaid',        cls: 'bg-red-100 text-red-700 border-red-200' };
  if (!p.verified_at)           return { label: 'Verifying',     cls: 'bg-yellow-100 text-yellow-700 border-yellow-200' };
  return { label: 'Verified',                                      cls: 'bg-green-100 text-green-700 border-green-200' };
}

// ─── Manual Reference Dialog ──────────────────────────────────────────────────

function ManualReferenceDialog({
  payment,
  onClose,
  onSuccess,
}: {
  payment: Payment;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const { user } = useAuth();
  const [reference, setReference] = useState(payment.transaction_reference ?? '');
  const [proofFile, setProofFile]   = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async () => {
    if (!reference.trim()) { toast.error('Please enter a transaction reference number.'); return; }
    setSubmitting(true);
    try {
      // ── Upload optional proof screenshot ──────────────────────────────────
      let proofUrl: string | null = null;
      if (proofFile && user) {
        const ext      = proofFile.name.split('.').pop()?.toLowerCase() || 'jpg';
        const filePath = `${user.id}/${payment.id}.${ext}`;
        const { error: uploadErr } = await supabase.storage
          .from('payment-proofs')
          .upload(filePath, proofFile, { upsert: true, contentType: proofFile.type });
        if (!uploadErr) {
          const { data: urlData } = supabase.storage
            .from('payment-proofs')
            .getPublicUrl(filePath);
          proofUrl = urlData.publicUrl;
        } else {
          console.warn('[ManualRef] Proof upload failed:', uploadErr.message);
          toast.warning('Could not upload your proof image. Your reference will still be submitted.');
        }
      }

      // ── Submit reference (+ optional proof URL) to server ─────────────────
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch('/api/payments/submit-reference', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
        body: JSON.stringify({
          paymentId: payment.id,
          transactionReference: reference,
          ...(proofUrl && { proofUrl }),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error ?? 'Failed to submit reference');
      }
      toast.success('Reference submitted. An admin will verify your payment shortly.');
      onSuccess();
    } catch (err: any) {
      toast.error(err.message ?? 'Something went wrong');
    } finally {
      setSubmitting(false);
    }
  };

  const aptRef = payment.appointments?.id ? referenceCode(payment.appointments.id) : '—';
  const amount = payment.gross_amount;

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Submit Payment Reference</DialogTitle>
          <DialogDescription>
            Enter the transaction reference from your Interac e-Transfer or bank transfer.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Transfer destination details */}
          <div className="rounded-lg bg-indigo-50 border border-indigo-100 p-4 space-y-2 text-sm text-indigo-800">
            <p className="font-semibold">Transfer To</p>
            <div className="space-y-1 text-indigo-700">
              <p>Email: <span className="font-mono font-semibold">payments@opencare.ca</span></p>
              <p>Amount: <span className="font-semibold">{fmt(amount)}</span></p>
              <p>Message/Note: <span className="font-mono font-semibold">{aptRef}</span></p>
            </div>
          </div>

          {/* Transaction reference */}
          <div className="space-y-1.5">
            <Label htmlFor="ref">Transaction Reference Number</Label>
            <Input
              id="ref"
              placeholder="e.g. ABCD1234 or bank confirmation #"
              value={reference}
              onChange={e => setReference(e.target.value)}
            />
            <p className="text-xs text-slate-500">
              Find this in your banking app confirmation screen or email receipt.
            </p>
          </div>

          {/* Optional proof screenshot */}
          <div className="space-y-1.5">
            <Label htmlFor="proof">
              Proof of Transfer{' '}
              <span className="text-slate-400 font-normal text-xs">(optional)</span>
            </Label>
            <Input
              id="proof"
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              onChange={e => setProofFile(e.target.files?.[0] ?? null)}
              className="text-sm file:mr-3 file:text-xs file:font-medium"
            />
            <p className="text-xs text-slate-500">
              Screenshot or photo of your transfer confirmation (JPG, PNG, or PDF · max 5 MB).
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={submitting}>Cancel</Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Send className="w-4 h-4 mr-2" />}
            Submit Reference
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Outstanding Payment Card ─────────────────────────────────────────────────

function OutstandingCard({
  payment,
  onRefresh,
}: {
  payment: Payment;
  onRefresh: () => void;
}) {
  const [loadingCheckout, setLoadingCheckout] = useState(false);
  const [showManualDialog, setShowManualDialog] = useState(false);

  const isStripe = payment.payment_method === 'stripe';
  const isManual = payment.payment_method === 'manual';
  const isAwaitingVerif = awaitingVerification(payment);

  const providerName = payment.appointments?.provider_profiles?.full_name ?? 'Unknown Provider';
  const consultType  = payment.appointments?.consultation_type ?? '—';
  const aptDate      = payment.appointments?.scheduled_at
    ? fmtDate(payment.appointments.scheduled_at)
    : fmtDate(payment.created_at);
  const aptRef       = payment.appointments?.id ? referenceCode(payment.appointments.id) : '—';
  const amount       = payment.gross_amount;

  const handleStripeCheckout = async () => {
    setLoadingCheckout(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch('/api/payments/create-checkout-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
        body: JSON.stringify({ paymentId: payment.id }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error ?? 'Failed to create checkout session');
      }
      const { checkoutUrl } = await res.json();
      window.location.href = checkoutUrl;
    } catch (err: any) {
      toast.error(err.message ?? 'Could not start payment');
      setLoadingCheckout(false);
    }
  };

  return (
    <>
      <div className="border-2 border-orange-200 rounded-xl bg-orange-50/40 overflow-hidden">
        {/* Header */}
        <div className="p-4 flex items-center gap-4">
          <div className={`w-11 h-11 rounded-full flex items-center justify-center flex-shrink-0 ${
            isStripe ? 'bg-indigo-100' : 'bg-amber-100'
          }`}>
            {isStripe
              ? <CreditCard className="w-5 h-5 text-indigo-600" />
              : <Landmark className="w-5 h-5 text-amber-700" />}
          </div>

          <div className="flex-1 min-w-0">
            <p className="font-semibold text-slate-900">{providerName}</p>
            <p className="text-sm text-slate-500 capitalize">{consultType} consultation · {aptDate}</p>
          </div>

          <div className="text-right flex-shrink-0">
            <p className="text-xl font-bold text-slate-900">{fmt(amount)}</p>
            <p className="text-xs text-slate-400">due now</p>
          </div>
        </div>

        {/* Status + actions */}
        <div className="border-t border-orange-100 px-4 py-3 bg-white/60 space-y-3">

          {/* Stripe: Pay with Card */}
          {isStripe && !isAwaitingVerif && (
            <div className="flex items-center justify-between gap-4">
              <div className="text-sm text-slate-600">
                <p className="font-medium">Card Payment Required</p>
                <p className="text-xs text-slate-400">Ref: <span className="font-mono">{aptRef}</span></p>
              </div>
              <Button
                className="bg-indigo-600 hover:bg-indigo-700 text-white flex-shrink-0"
                onClick={handleStripeCheckout}
                disabled={loadingCheckout}
              >
                {loadingCheckout
                  ? <Loader2 className="w-4 h-4 animate-spin mr-2" />
                  : <CreditCard className="w-4 h-4 mr-2" />}
                Pay with Card
              </Button>
            </div>
          )}

          {/* Manual: show instructions + CTA */}
          {isManual && !isAwaitingVerif && (
            <div className="space-y-3">
              <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-sm text-amber-800 space-y-1">
                <p className="font-semibold">Interac / Bank Transfer Instructions</p>
                <p>Send <strong>{fmt(amount)}</strong> to <span className="font-mono font-semibold">payments@opencare.ca</span></p>
                <p>Use reference: <span className="font-mono font-bold">{aptRef}</span> in the message/notes field.</p>
              </div>
              <div className="flex items-center justify-between gap-4">
                <p className="text-sm text-slate-500">Already sent? Submit your reference number to confirm.</p>
                <Button
                  variant="outline"
                  className="border-amber-300 text-amber-800 hover:bg-amber-50 flex-shrink-0"
                  onClick={() => setShowManualDialog(true)}
                >
                  <Send className="w-4 h-4 mr-2" />
                  Submit Reference
                </Button>
              </div>
            </div>
          )}

          {/* Awaiting verification state */}
          {isAwaitingVerif && (
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2 text-sm text-yellow-700">
                <Clock className="w-4 h-4 flex-shrink-0" />
                <div>
                  <p className="font-medium">Awaiting Verification</p>
                  <p className="text-xs text-slate-500">Reference: <span className="font-mono">{payment.transaction_reference}</span></p>
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setShowManualDialog(true)}
              >
                Update Reference
              </Button>
            </div>
          )}
        </div>
      </div>

      {showManualDialog && (
        <ManualReferenceDialog
          payment={payment}
          onClose={() => setShowManualDialog(false)}
          onSuccess={() => { setShowManualDialog(false); onRefresh(); }}
        />
      )}
    </>
  );
}

// ─── History Row ──────────────────────────────────────────────────────────────

function HistoryRow({ payment, onRefresh }: { payment: Payment; onRefresh: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const [showManualDialog, setShowManualDialog] = useState(false);

  const isManual = payment.payment_method === 'manual';
  const canUpdateRef = isManual && payment.status === 'pending' && !payment.verified_at;
  const { label, cls } = displayStatus(payment);

  const providerName = payment.appointments?.provider_profiles?.full_name ?? 'Unknown Provider';
  const consultType  = payment.appointments?.consultation_type ?? '—';
  const aptDate      = payment.appointments?.scheduled_at
    ? fmtDate(payment.appointments.scheduled_at)
    : fmtDate(payment.created_at);
  const aptRef       = payment.appointments?.id ? referenceCode(payment.appointments.id) : '—';
  const amount       = payment.gross_amount;

  return (
    <>
      <div className="border border-slate-200 rounded-lg overflow-hidden hover:border-slate-300 transition-colors">
        <button
          className="w-full text-left p-4 flex items-center gap-4"
          onClick={() => setExpanded(v => !v)}
        >
          <div className={`w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 ${
            isManual ? 'bg-amber-50' : 'bg-slate-100'
          }`}>
            {isManual ? <Landmark className="w-4 h-4 text-amber-600" /> : <CreditCard className="w-4 h-4 text-slate-500" />}
          </div>

          <div className="flex-1 min-w-0">
            <p className="font-medium text-slate-800 truncate">{providerName}</p>
            <p className="text-sm text-slate-500 capitalize">{consultType} · {aptDate}</p>
          </div>

          <div className="flex items-center gap-3 flex-shrink-0">
            <div className="text-right">
              <p className="font-semibold text-slate-800">{fmt(amount)}</p>
              <p className="text-xs text-slate-400 capitalize">{isManual ? 'Manual' : 'Card'}</p>
            </div>
            <Badge variant="outline" className={`text-xs ${cls}`}>{label}</Badge>
            {expanded ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
          </div>
        </button>

        {expanded && (
          <div className="border-t border-slate-100 px-4 py-4 bg-slate-50 space-y-4">
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <p className="text-slate-400 text-xs">Reference</p>
                <p className="font-mono font-semibold text-slate-800">{aptRef}</p>
              </div>
              <div>
                <p className="text-slate-400 text-xs">Payment Method</p>
                <p className="text-slate-700">{isManual ? 'Manual Transfer' : 'Card (Stripe)'}</p>
              </div>
              <div>
                <p className="text-slate-400 text-xs">Date</p>
                <p className="text-slate-700">{fmtDate(payment.created_at)}</p>
              </div>
              {payment.transaction_reference && (
                <div>
                  <p className="text-slate-400 text-xs">Transaction Ref</p>
                  <p className="font-mono text-slate-700">{payment.transaction_reference}</p>
                </div>
              )}
              {payment.verified_at && (
                <div>
                  <p className="text-slate-400 text-xs">Verified On</p>
                  <p className="text-slate-700">{fmtDate(payment.verified_at)}</p>
                </div>
              )}
            </div>

            <div className="flex gap-2 flex-wrap">
              {canUpdateRef && (
                <Button size="sm" variant="outline" onClick={() => setShowManualDialog(true)}>
                  <Send className="w-3.5 h-3.5 mr-1.5" />
                  {payment.transaction_reference ? 'Update Reference' : 'Submit Reference'}
                </Button>
              )}
              {payment.receipt_url && (
                <Button size="sm" variant="outline" asChild>
                  <a href={payment.receipt_url} target="_blank" rel="noopener noreferrer">
                    <Receipt className="w-3.5 h-3.5 mr-1.5" />
                    View Receipt
                  </a>
                </Button>
              )}
            </div>
          </div>
        )}
      </div>

      {showManualDialog && (
        <ManualReferenceDialog
          payment={payment}
          onClose={() => setShowManualDialog(false)}
          onSuccess={() => { setShowManualDialog(false); onRefresh(); }}
        />
      )}
    </>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function PatientPayments() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [loading, setLoading] = useState(true);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [historyFilter, setHistoryFilter] = useState<'all' | 'card' | 'manual'>('all');

  // Handle Stripe redirect-back params
  useEffect(() => {
    if (searchParams.get('payment_success') === 'true') {
      toast.success('Payment successful! Your card has been charged.');
      setSearchParams({});
    } else if (searchParams.get('payment_cancelled') === 'true') {
      toast.info('Payment cancelled. You can retry from the Outstanding Payments section.');
      setSearchParams({});
    }
  }, []);

  const fetchPayments = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const { data: profile } = await supabase
        .from('patient_profiles').select('id').eq('user_id', user.id).single();
      if (!profile) { setLoading(false); return; }

      const { data, error } = await supabase
        .from('payments')
        .select(`
          id,
          appointment_id,
          gross_amount,
          provider_payout,
          payment_method,
          status,
          stripe_payment_intent_id,
          transaction_reference,
          receipt_url,
          verified_at,
          created_at,
          appointments (
            id,
            consultation_type,
            scheduled_at,
            provider_profiles ( full_name )
          )
        `)
        .eq('patient_id', profile.id)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setPayments((data ?? []) as unknown as Payment[]);
    } catch (err: any) {
      toast.error('Failed to load payments.');
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchPayments(); }, [user]);

  // ── Derived lists ──────────────────────────────────────────────────────────

  const outstanding = payments.filter(p => needsAction(p) || awaitingVerification(p));
  const history     = payments.filter(p => !needsAction(p) && !awaitingVerification(p));

  const filteredHistory = history.filter(p => {
    if (historyFilter === 'card')   return p.payment_method === 'stripe';
    if (historyFilter === 'manual') return p.payment_method === 'manual';
    return true;
  });

  // ── Stats ──────────────────────────────────────────────────────────────────

  const totalPaid = payments
    .filter(p => p.status === 'completed')
    .reduce((s, p) => s + p.gross_amount, 0);

  const totalPending = outstanding
    .reduce((s, p) => s + p.gross_amount, 0);

  const totalRefunded = payments
    .filter(p => p.status === 'refunded')
    .reduce((s, p) => s + p.gross_amount, 0);

  // ──────────────────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-64 text-slate-400">
        <Loader2 className="w-6 h-6 animate-spin mr-2" />
        Loading payments…
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Payments</h1>
        <p className="text-slate-500 text-sm mt-1">Pay for consultations and view your payment history</p>
      </div>

      {/* Summary stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-green-100 flex items-center justify-center">
                <CheckCircle2 className="w-4 h-4 text-green-600" />
              </div>
              <div>
                <p className="text-xs text-slate-500">Total Paid</p>
                <p className="font-bold text-slate-900">{fmt(totalPaid)}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-orange-100 flex items-center justify-center">
                <AlertCircle className="w-4 h-4 text-orange-600" />
              </div>
              <div>
                <p className="text-xs text-slate-500">Outstanding</p>
                <p className="font-bold text-slate-900">{fmt(totalPending)}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-blue-100 flex items-center justify-center">
                <RotateCcw className="w-4 h-4 text-blue-600" />
              </div>
              <div>
                <p className="text-xs text-slate-500">Refunded</p>
                <p className="font-bold text-slate-900">{fmt(totalRefunded)}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-slate-100 flex items-center justify-center">
                <DollarSign className="w-4 h-4 text-slate-600" />
              </div>
              <div>
                <p className="text-xs text-slate-500">Transactions</p>
                <p className="font-bold text-slate-900">{payments.length}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* ── Section A: Outstanding / Needs Action ── */}
      <section>
        <div className="flex items-center gap-2 mb-4">
          <h2 className="text-lg font-semibold text-slate-900">Outstanding Payments</h2>
          {outstanding.length > 0 && (
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-red-100 text-red-700 text-xs font-bold">
              {outstanding.length}
            </span>
          )}
        </div>

        {outstanding.length === 0 ? (
          <div className="text-center py-10 text-slate-400 border border-dashed border-slate-200 rounded-xl">
            <CheckCircle2 className="w-8 h-8 mx-auto mb-2 opacity-30" />
            <p className="font-medium text-slate-500">No outstanding payments</p>
            <p className="text-sm mt-1">All your consultations are paid up.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Method info bar */}
            <div className="flex gap-4 text-xs text-slate-500 flex-wrap">
              <span className="flex items-center gap-1.5">
                <CreditCard className="w-3.5 h-3.5 text-indigo-500" />
                Card payment: secure Stripe checkout
              </span>
              <span className="flex items-center gap-1.5">
                <Landmark className="w-3.5 h-3.5 text-amber-500" />
                Manual: Interac e-Transfer to <span className="font-mono">payments@opencare.ca</span>
              </span>
            </div>

            {outstanding.map(p => (
              <OutstandingCard key={p.id} payment={p} onRefresh={fetchPayments} />
            ))}
          </div>
        )}
      </section>

      {/* ── Section B: Payment History ── */}
      <section>
        <div className="flex items-center justify-between mb-4 gap-4 flex-wrap">
          <h2 className="text-lg font-semibold text-slate-900">Payment History</h2>
          <div className="flex gap-2">
            {(['all', 'card', 'manual'] as const).map(f => (
              <button
                key={f}
                onClick={() => setHistoryFilter(f)}
                className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                  historyFilter === f
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                }`}
              >
                {f === 'all'    ? `All (${history.length})`                                       :
                 f === 'card'   ? `Card (${history.filter(p => p.payment_method === 'stripe').length})` :
                                  `Manual (${history.filter(p => p.payment_method === 'manual').length})`}
              </button>
            ))}
          </div>
        </div>

        {filteredHistory.length === 0 ? (
          <div className="text-center py-10 text-slate-400 border border-dashed border-slate-200 rounded-xl">
            <Receipt className="w-8 h-8 mx-auto mb-2 opacity-30" />
            <p className="text-slate-500">
              {history.length === 0
                ? 'No payment history yet.'
                : 'No payments match this filter.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredHistory.map(p => (
              <HistoryRow key={p.id} payment={p} onRefresh={fetchPayments} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
