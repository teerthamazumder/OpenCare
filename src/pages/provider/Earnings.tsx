import { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '@/src/lib/supabase';
import { useAuth } from '@/src/lib/auth-context';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import {
  DollarSign, TrendingUp, ArrowUpRight, Download, CreditCard,
  Loader2, ShieldCheck, Clock, Banknote, AlertCircle,
  CheckCircle2, RefreshCw, Building2, Send, X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';

// ── Types ────────────────────────────────────────────────────────���────────────
type ManualMethod = 'interac' | 'bank_transfer';

interface ManualForm {
  method: ManualMethod;
  interac_email: string;
  bank_name: string;
  transit_number: string;
  institution_number: string;
  account_holder: string;
  account_last4: string;
}

const DEFAULT_FORM: ManualForm = {
  method: 'interac',
  interac_email: '',
  bank_name: '',
  transit_number: '',
  institution_number: '',
  account_holder: '',
  account_last4: '',
};

// ── Helpers ───────────────────────────────────────────────────────────────────
function fmt(n: number) {
  return n.toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function dateStr(iso: string) {
  return new Date(iso).toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' });
}

function methodLabel(m: string) {
  if (m === 'stripe') return 'Stripe';
  if (m === 'interac') return 'Interac e-Transfer';
  if (m === 'bank_transfer') return 'Bank Transfer';
  return m;
}

function methodIcon(m: string) {
  if (m === 'stripe') return <CreditCard className="w-3.5 h-3.5 mr-1 inline" />;
  if (m === 'interac') return <Send className="w-3.5 h-3.5 mr-1 inline" />;
  return <Building2 className="w-3.5 h-3.5 mr-1 inline" />;
}

function requestStatusClass(s: string) {
  if (s === 'paid') return 'bg-green-50 text-green-700 border-none';
  if (s === 'rejected' || s === 'failed') return 'bg-red-50 text-red-700 border-none';
  if (s === 'processing' || s === 'approved') return 'bg-blue-50 text-blue-700 border-none';
  return 'bg-amber-50 text-amber-700 border-none'; // pending
}

function requestStatusLabel(s: string) {
  const map: Record<string, string> = {
    pending: 'Pending Review',
    approved: 'Approved',
    processing: 'Processing',
    paid: 'Paid',
    rejected: 'Rejected',
    failed: 'Failed',
  };
  return map[s] ?? s;
}

function paymentStatusLabel(s: string) {
  if (s === 'completed') return 'Paid Out';
  if (s === 'pending') return 'Pending';
  if (s === 'refunded') return 'Refunded';
  if (s === 'failed') return 'Failed';
  return s;
}

function paymentStatusClass(s: string) {
  if (s === 'completed') return 'bg-green-50 text-green-700 border-none';
  if (s === 'refunded' || s === 'failed') return 'bg-red-50 text-red-700 border-none';
  return 'bg-amber-50 text-amber-700 border-none';
}

// ── Component ─────────────────────────────────────────────────────────────────
export default function ProviderEarnings() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);

  const [profile, setProfile] = useState<any>(null);
  const [payments, setPayments] = useState<any[]>([]);
  const [payoutRequests, setPayoutRequests] = useState<any[]>([]);

  const [showManualForm, setShowManualForm] = useState(false);
  const [form, setForm] = useState<ManualForm>(DEFAULT_FORM);

  // ── Stats derived from payments ─────────────────────────────��──────────────
  const stats = useMemo(() => {
    const totalEarnings   = payments.reduce((s, p) => s + (p.provider_payout || 0), 0);
    // available = pending + no payout request linked yet
    const availableForPayout = payments
      .filter(p => p.status === 'pending' && !p.payout_request_id)
      .reduce((s, p) => s + (p.provider_payout || 0), 0);
    // in-flight = pending + linked to an active payout request
    const pendingPayout = payments
      .filter(p => p.status === 'pending' && p.payout_request_id)
      .reduce((s, p) => s + (p.provider_payout || 0), 0);
    const paidOut = payments
      .filter(p => p.status === 'completed')
      .reduce((s, p) => s + (p.provider_payout || 0), 0);
    return { totalEarnings, availableForPayout, pendingPayout, paidOut };
  }, [payments]);

  // ── 30-day earnings chart ──────────────────────────────────────────────────
  const chartData = useMemo(() => {
    const now = new Date();
    return Array.from({ length: 30 }, (_, i) => {
      const daysAgo = 29 - i;
      const d = new Date(now);
      d.setDate(d.getDate() - daysAgo);
      const prefix = d.toISOString().slice(0, 10);
      const amount = payments
        .filter(p => p.created_at?.startsWith(prefix))
        .reduce((s, p) => s + (p.provider_payout || 0), 0);
      return { amount, label: daysAgo === 0 ? 'Today' : daysAgo % 7 === 0 ? `${daysAgo / 7}w` : '' };
    });
  }, [payments]);
  const maxChart = Math.max(...chartData.map(d => d.amount), 0.01);

  // ── Stripe Connect return URL handling ─────────────────────────────────────
  useEffect(() => {
    const success = searchParams.get('stripe_success');
    const refresh = searchParams.get('stripe_refresh');
    if (success === 'true') {
      setSearchParams({}, { replace: true });
      toast.success('Stripe connected! Syncing account status…');
      syncStripeStatus();
    } else if (refresh === 'true') {
      setSearchParams({}, { replace: true });
      toast.info('Stripe onboarding incomplete. Click "Complete Setup" to try again.');
    }
  }, []);

  useEffect(() => { if (user) fetchAll(); }, [user]);

  // ── Data fetch ─────────────────────────────────────────────────────────────
  const fetchAll = async () => {
    setLoading(true);
    try {
      const { data: prof, error: profErr } = await supabase
        .from('provider_profiles').select('*').eq('user_id', user?.id).single();
      if (profErr) throw profErr;
      setProfile(prof);
      if (!prof) return;

      const [pmtRes, reqRes] = await Promise.all([
        supabase
          .from('payments')
          .select(`id, created_at, provider_payout, status, payout_request_id,
                   appointments ( consultation_type, patient_profiles ( full_name ) )`)
          .eq('provider_id', prof.id)
          .order('created_at', { ascending: false }),

        supabase
          .from('payout_requests')
          .select('id, created_at, amount, payout_method, payout_status, reference_number, processed_at')
          .eq('provider_id', prof.id)
          .order('created_at', { ascending: false })
          .limit(20),
      ]);

      if (pmtRes.error) toast.error('Failed to load transactions: ' + pmtRes.error.message);
      setPayments(pmtRes.data || []);
      setPayoutRequests(reqRes.data || []);
    } catch (err: any) {
      toast.error('Failed to load earnings: ' + (err.message ?? 'Unknown error'));
    } finally {
      setLoading(false);
    }
  };

  const syncStripeStatus = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      await fetch('/api/stripe/connect-status', {
        headers: { Authorization: `Bearer ${session?.access_token}` },
      });
      await fetchAll();
    } catch (err) {
      console.error('syncStripeStatus:', err);
    }
  };

  // ── Connect Stripe ─────────────────────────────────────────────────────────
  const handleConnectStripe = async () => {
    setActionLoading(true);
    try {
      const res = await fetch('/api/stripe/create-connect-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: user?.email,
          providerId: profile.id,
          existingAccountId: profile.stripe_account_id || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      if (data.accountId && !profile.stripe_account_id) {
        await supabase.from('provider_profiles')
          .update({ stripe_account_id: data.accountId })
          .eq('user_id', user?.id);
      }
      window.location.href = data.url;
    } catch (err: any) {
      toast.error('Failed to start Stripe onboarding: ' + err.message);
      setActionLoading(false);
    }
  };

  // ── Stripe Cash Out ────────────────────────────────────────────────────────
  const handleStripePayout = async () => {
    if (stats.availableForPayout < 1) { toast.error('No available balance (minimum $1.00)'); return; }
    setActionLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch('/api/stripe/payout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error);
      toast.success(`$${fmt(result.amount)} CAD transferred to your Stripe account`);
      await fetchAll();
    } catch (err: any) {
      toast.error(err.message || 'Cash out failed');
    } finally {
      setActionLoading(false);
    }
  };

  // ── Manual Payout Request ──────────────────────────────────────────────────
  const handleManualPayout = async () => {
    if (stats.availableForPayout < 1) { toast.error('No available balance (minimum $1.00)'); return; }

    let payoutDetails: Record<string, string> = {};
    if (form.method === 'interac') {
      if (!form.interac_email.trim()) { toast.error('Interac e-Transfer email is required'); return; }
      payoutDetails = { interac_email: form.interac_email.trim() };
    } else {
      if (!form.bank_name.trim() || !form.transit_number.trim()) {
        toast.error('Bank name and transit number are required'); return;
      }
      payoutDetails = {
        bank_name: form.bank_name.trim(),
        transit_number: form.transit_number.trim(),
        institution_number: form.institution_number.trim(),
        account_holder: form.account_holder.trim(),
        account_last4: form.account_last4.trim(),
      };
    }

    setActionLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch('/api/payouts/manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
        body: JSON.stringify({ method: form.method, payoutDetails }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error);
      toast.success(`Payout request submitted! $${fmt(result.amount)} CAD will be processed within 1-3 business days.`);
      setShowManualForm(false);
      setForm(DEFAULT_FORM);
      await fetchAll();
    } catch (err: any) {
      toast.error(err.message || 'Failed to submit payout request');
    } finally {
      setActionLoading(false);
    }
  };

  const handleExportCSV = () => {
    const rows = [
      ['Date', 'Patient', 'Consultation Type', 'Amount Earned (CAD)', 'Payout Status'],
      ...payments.map(p => [
        dateStr(p.created_at),
        p.appointments?.patient_profiles?.full_name ?? '',
        p.appointments?.consultation_type ?? '',
        (p.provider_payout ?? 0).toFixed(2),
        paymentStatusLabel(p.status),
      ]),
    ];
    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const a = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(blob),
      download: `opencare-earnings-${new Date().toISOString().slice(0, 10)}.csv`,
    });
    a.click();
    URL.revokeObjectURL(a.href);
  };

  // ── Render states ─────────────────────────────────────────────────────────
  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <Loader2 className="w-8 h-8 animate-spin text-primary" />
    </div>
  );

  if (!profile) return (
    <div className="flex items-center justify-center h-64 text-slate-500">Provider profile not found.</div>
  );

  const stripeConnected = !!profile.stripe_account_id;
  const payoutsEnabled  = !!profile.stripe_payouts_enabled;
  const hasBalance      = stats.availableForPayout >= 1;
  const hasPendingRequest = payoutRequests.some(r => ['pending', 'approved', 'processing'].includes(r.payout_status));

  // ── JSX ───────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-8">

      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Earnings & Payouts</h1>
          <p className="text-slate-500">Track your net income and request payouts to your bank account.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="outline" size="sm" onClick={handleExportCSV}>
            <Download className="w-4 h-4 mr-1.5" />Export CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => { syncStripeStatus(); toast.info('Refreshing…'); }} disabled={actionLoading}>
            <RefreshCw className="w-4 h-4 mr-1.5" />Refresh
          </Button>
        </div>
      </div>

      {/* 4-stat grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="col-span-2 lg:col-span-1 border-slate-200 bg-slate-900 text-white">
          <CardContent className="p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="w-9 h-9 bg-white/10 rounded-lg flex items-center justify-center">
                <DollarSign className="w-4.5 h-4.5" />
              </div>
              <TrendingUp className="w-4 h-4 text-green-400" />
            </div>
            <p className="text-xs text-slate-400 font-medium uppercase tracking-wide">Total Earnings</p>
            <p className="text-2xl font-bold mt-0.5">${fmt(stats.totalEarnings)}</p>
            <p className="text-xs text-slate-500 mt-0.5">All-time net</p>
          </CardContent>
        </Card>

        <Card className="border-slate-200">
          <CardContent className="p-5">
            <div className="w-9 h-9 bg-amber-50 rounded-lg flex items-center justify-center text-amber-600 mb-3">
              <Clock className="w-4.5 h-4.5" />
            </div>
            <p className="text-xs text-slate-500 font-medium uppercase tracking-wide">Available</p>
            <p className="text-2xl font-bold mt-0.5">${fmt(stats.availableForPayout)}</p>
            <p className="text-xs text-slate-400 mt-0.5">Ready to cash out</p>
          </CardContent>
        </Card>

        <Card className="border-slate-200">
          <CardContent className="p-5">
            <div className="w-9 h-9 bg-blue-50 rounded-lg flex items-center justify-center text-blue-600 mb-3">
              <Loader2 className="w-4.5 h-4.5" />
            </div>
            <p className="text-xs text-slate-500 font-medium uppercase tracking-wide">Pending Payout</p>
            <p className="text-2xl font-bold mt-0.5">${fmt(stats.pendingPayout)}</p>
            <p className="text-xs text-slate-400 mt-0.5">In progress</p>
          </CardContent>
        </Card>

        <Card className="border-slate-200">
          <CardContent className="p-5">
            <div className="w-9 h-9 bg-green-50 rounded-lg flex items-center justify-center text-green-600 mb-3">
              <ArrowUpRight className="w-4.5 h-4.5" />
            </div>
            <p className="text-xs text-slate-500 font-medium uppercase tracking-wide">Paid Out</p>
            <p className="text-2xl font-bold mt-0.5">${fmt(stats.paidOut)}</p>
            <p className="text-xs text-slate-400 mt-0.5">Transferred to bank</p>
          </CardContent>
        </Card>
      </div>

      {/* Payout Methods */}
      <div>
        <h2 className="text-lg font-semibold mb-3">How would you like to receive your payout?</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

          {/* Stripe Option */}
          <Card className={`border-2 ${stripeConnected && payoutsEnabled ? 'border-indigo-200 bg-indigo-50/40' : 'border-slate-200'}`}>
            <CardContent className="p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-9 h-9 bg-indigo-100 rounded-lg flex items-center justify-center text-indigo-600">
                    <CreditCard className="w-4.5 h-4.5" />
                  </div>
                  <div>
                    <p className="font-semibold text-sm">Stripe</p>
                    <p className="text-xs text-slate-500">Instant to linked bank or debit card</p>
                  </div>
                </div>
                {stripeConnected && payoutsEnabled && (
                  <CheckCircle2 className="w-5 h-5 text-green-500 shrink-0" />
                )}
              </div>

              {!stripeConnected ? (
                <div className="space-y-2">
                  <p className="text-xs text-slate-500">Connect a Stripe account to enable instant payouts.</p>
                  <Button onClick={handleConnectStripe} disabled={actionLoading} size="sm" className="w-full bg-indigo-600 hover:bg-indigo-700">
                    {actionLoading ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <CreditCard className="w-4 h-4 mr-1.5" />}
                    Connect Stripe
                  </Button>
                </div>
              ) : !payoutsEnabled ? (
                <div className="space-y-2">
                  <div className="flex items-start gap-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                    <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                    Onboarding incomplete — payouts not yet enabled.
                  </div>
                  <Button onClick={handleConnectStripe} disabled={actionLoading} size="sm" variant="outline" className="w-full text-amber-700 border-amber-300">
                    {actionLoading ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <AlertCircle className="w-4 h-4 mr-1.5" />}
                    Complete Setup
                  </Button>
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-xs text-slate-500">
                    Transfers immediately to your linked bank or debit card via Stripe.
                  </p>
                  <Button
                    onClick={handleStripePayout}
                    disabled={actionLoading || !hasBalance || hasPendingRequest}
                    size="sm"
                    className="w-full bg-slate-900 hover:bg-slate-800 disabled:opacity-50"
                  >
                    {actionLoading ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Banknote className="w-4 h-4 mr-1.5" />}
                    Cash Out ${fmt(stats.availableForPayout)}
                  </Button>
                  {hasPendingRequest && (
                    <p className="text-xs text-slate-400 text-center">A payout request is already in progress.</p>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Manual Payout Option */}
          <Card className={`border-2 ${showManualForm ? 'border-green-200 bg-green-50/30' : 'border-slate-200'}`}>
            <CardContent className="p-5 space-y-4">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 bg-green-100 rounded-lg flex items-center justify-center text-green-600">
                  <Building2 className="w-4.5 h-4.5" />
                </div>
                <div>
                  <p className="font-semibold text-sm">Manual Transfer</p>
                  <p className="text-xs text-slate-500">Interac e-Transfer or bank wire</p>
                </div>
              </div>

              <p className="text-xs text-slate-500">
                Submit a request and our team will process it within 1–3 business days.
                No Stripe account required.
              </p>

              {!showManualForm ? (
                <Button
                  onClick={() => setShowManualForm(true)}
                  disabled={!hasBalance || hasPendingRequest}
                  size="sm"
                  variant="outline"
                  className="w-full border-green-300 text-green-700 hover:bg-green-50 disabled:opacity-50"
                >
                  <Send className="w-4 h-4 mr-1.5" />
                  Request Manual Payout
                </Button>
              ) : (
                <Button
                  onClick={() => { setShowManualForm(false); setForm(DEFAULT_FORM); }}
                  size="sm"
                  variant="ghost"
                  className="w-full text-slate-500"
                >
                  <X className="w-4 h-4 mr-1.5" />Cancel
                </Button>
              )}

              {hasPendingRequest && !showManualForm && (
                <p className="text-xs text-slate-400 text-center">A payout request is already in progress.</p>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Manual Payout Form */}
        {showManualForm && (
          <Card className="mt-4 border-green-200">
            <CardHeader className="bg-green-50 border-b border-green-100 pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Send className="w-4 h-4 text-green-600" />
                Request Manual Payout — ${fmt(stats.availableForPayout)} CAD
              </CardTitle>
            </CardHeader>
            <CardContent className="p-5 space-y-5">

              {/* Method selector */}
              <div>
                <p className="text-sm font-medium mb-2">Payout Method</p>
                <div className="grid grid-cols-2 gap-2">
                  {(['interac', 'bank_transfer'] as ManualMethod[]).map(m => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setForm(f => ({ ...f, method: m }))}
                      className={`flex items-center gap-2 p-3 rounded-lg border text-sm font-medium transition-colors
                        ${form.method === m
                          ? 'border-green-400 bg-green-50 text-green-800'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}
                    >
                      {m === 'interac' ? <Send className="w-4 h-4" /> : <Building2 className="w-4 h-4" />}
                      {m === 'interac' ? 'Interac e-Transfer' : 'Bank Transfer'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Interac fields */}
              {form.method === 'interac' && (
                <div className="space-y-3">
                  <div>
                    <label className="text-sm font-medium text-slate-700 block mb-1">
                      Interac e-Transfer Email <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="email"
                      value={form.interac_email}
                      onChange={e => setForm(f => ({ ...f, interac_email: e.target.value }))}
                      placeholder="you@example.com"
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-400"
                    />
                    <p className="text-xs text-slate-400 mt-1">We will send the transfer to this email address.</p>
                  </div>
                </div>
              )}

              {/* Bank Transfer fields */}
              {form.method === 'bank_transfer' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="col-span-2">
                      <label className="text-sm font-medium text-slate-700 block mb-1">
                        Bank Name <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        value={form.bank_name}
                        onChange={e => setForm(f => ({ ...f, bank_name: e.target.value }))}
                        placeholder="e.g. RBC Royal Bank"
                        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-400"
                      />
                    </div>
                    <div>
                      <label className="text-sm font-medium text-slate-700 block mb-1">
                        Transit Number <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        maxLength={5}
                        value={form.transit_number}
                        onChange={e => setForm(f => ({ ...f, transit_number: e.target.value.replace(/\D/g, '') }))}
                        placeholder="5 digits"
                        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-400"
                      />
                    </div>
                    <div>
                      <label className="text-sm font-medium text-slate-700 block mb-1">
                        Institution Number
                      </label>
                      <input
                        type="text"
                        maxLength={3}
                        value={form.institution_number}
                        onChange={e => setForm(f => ({ ...f, institution_number: e.target.value.replace(/\D/g, '') }))}
                        placeholder="3 digits"
                        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-400"
                      />
                    </div>
                    <div>
                      <label className="text-sm font-medium text-slate-700 block mb-1">
                        Account Holder Name
                      </label>
                      <input
                        type="text"
                        value={form.account_holder}
                        onChange={e => setForm(f => ({ ...f, account_holder: e.target.value }))}
                        placeholder="Full legal name"
                        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-400"
                      />
                    </div>
                    <div>
                      <label className="text-sm font-medium text-slate-700 block mb-1">
                        Account # (last 4)
                      </label>
                      <input
                        type="text"
                        maxLength={4}
                        value={form.account_last4}
                        onChange={e => setForm(f => ({ ...f, account_last4: e.target.value.replace(/\D/g, '') }))}
                        placeholder="••••"
                        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-400"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Summary */}
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-600">Amount to receive</span>
                  <span className="font-bold text-slate-900">${fmt(stats.availableForPayout)} CAD</span>
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  All available earnings ({payments.filter(p => p.status === 'pending' && !p.payout_request_id).length} transaction{payments.filter(p => p.status === 'pending' && !p.payout_request_id).length !== 1 ? 's' : ''}) will be included.
                </p>
              </div>

              <div className="flex gap-3">
                <Button
                  onClick={handleManualPayout}
                  disabled={actionLoading}
                  className="bg-green-700 hover:bg-green-800"
                >
                  {actionLoading ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Send className="w-4 h-4 mr-1.5" />}
                  Submit Request
                </Button>
                <Button variant="outline" onClick={() => { setShowManualForm(false); setForm(DEFAULT_FORM); }}>
                  Cancel
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Earnings Chart */}
      <Card className="border-slate-200 shadow-sm">
        <CardHeader className="bg-slate-50 border-b">
          <CardTitle className="text-lg">Earnings — Last 30 Days</CardTitle>
        </CardHeader>
        <CardContent className="p-6">
          {payments.length === 0 ? (
            <div className="flex items-center justify-center h-28 text-slate-400 text-sm">
              No earnings yet. Earnings appear here after patients complete consultation payments.
            </div>
          ) : (
            <>
              <div className="flex items-end gap-[3px] h-28">
                {chartData.map((d, i) => (
                  <div key={i} className="flex flex-col items-center flex-1 min-w-0 h-full">
                    <div className="flex-1 w-full flex items-end">
                      <div
                        title={`$${fmt(d.amount)}`}
                        className={`w-full rounded-sm transition-colors cursor-default ${d.amount > 0 ? 'bg-indigo-500 hover:bg-indigo-600' : 'bg-slate-100'}`}
                        style={{ height: d.amount > 0 ? `${Math.max((d.amount / maxChart) * 100, 6)}%` : '4px' }}
                      />
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex justify-between mt-2 text-xs text-slate-400 select-none">
                <span>30 days ago</span><span>Today</span>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Transaction History */}
      <Card className="border-slate-200 shadow-sm overflow-hidden">
        <CardHeader className="bg-slate-50 border-b">
          <CardTitle className="text-lg">Transaction History</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Patient</TableHead>
                <TableHead>Consultation Type</TableHead>
                <TableHead>Amount Earned</TableHead>
                <TableHead>Payout Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {payments.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center py-12 text-slate-400">
                    No transactions yet. Earnings appear here once a patient completes a consultation payment.
                  </TableCell>
                </TableRow>
              ) : payments.map(p => (
                <TableRow key={p.id}>
                  <TableCell className="text-sm text-slate-600 whitespace-nowrap">{dateStr(p.created_at)}</TableCell>
                  <TableCell className="font-medium">{p.appointments?.patient_profiles?.full_name ?? '—'}</TableCell>
                  <TableCell className="text-slate-500 capitalize">{p.appointments?.consultation_type?.replace(/_/g, ' ') ?? '—'}</TableCell>
                  <TableCell className="font-bold text-green-600">${fmt(p.provider_payout ?? 0)}</TableCell>
                  <TableCell>
                    <Badge variant="secondary" className={paymentStatusClass(p.status)}>
                      {paymentStatusLabel(p.status)}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Payout Request History */}
      {payoutRequests.length > 0 && (
        <Card className="border-slate-200 shadow-sm overflow-hidden">
          <CardHeader className="bg-slate-50 border-b">
            <CardTitle className="text-lg">Payout History</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date Requested</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Method</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Reference</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {payoutRequests.map(r => (
                  <TableRow key={r.id}>
                    <TableCell className="text-sm text-slate-600 whitespace-nowrap">{dateStr(r.created_at)}</TableCell>
                    <TableCell className="font-semibold">${fmt(r.amount ?? 0)} CAD</TableCell>
                    <TableCell className="text-slate-500 text-sm">
                      {methodIcon(r.payout_method)}{methodLabel(r.payout_method)}
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary" className={requestStatusClass(r.payout_status)}>
                        {requestStatusLabel(r.payout_status)}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-sm text-slate-500">
                      {r.reference_number ?? (r.payout_status === 'paid' ? '—' : '')}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

    </div>
  );
}
