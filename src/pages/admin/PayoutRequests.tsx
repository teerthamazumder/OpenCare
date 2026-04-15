import { useState, useEffect } from 'react';
import { supabase } from '@/src/lib/supabase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import {
  CheckCircle2, Clock, Loader2, XCircle, RefreshCw,
  Banknote, Send, Building2, CreditCard, ChevronDown, ChevronUp,
} from 'lucide-react';
import { toast } from 'sonner';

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

function statusClass(s: string) {
  if (s === 'paid') return 'bg-green-50 text-green-700 border-none';
  if (s === 'rejected' || s === 'failed') return 'bg-red-50 text-red-700 border-none';
  if (s === 'processing' || s === 'approved') return 'bg-blue-50 text-blue-700 border-none';
  return 'bg-amber-50 text-amber-700 border-none';
}

function statusLabel(s: string) {
  const map: Record<string, string> = {
    pending: 'Pending Review', approved: 'Approved', processing: 'Processing',
    paid: 'Paid', rejected: 'Rejected', failed: 'Failed',
  };
  return map[s] ?? s;
}

const ACTIVE_STATUSES = ['pending', 'approved', 'processing'];

// ── Component ─────────────────────────────────────────────────────────────────
export default function AdminPayoutRequests() {
  const [loading, setLoading] = useState(true);
  const [requests, setRequests] = useState<any[]>([]);
  const [filter, setFilter] = useState<'active' | 'all'>('active');

  // Per-row action state
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [referenceInput, setReferenceInput] = useState<Record<string, string>>({});
  const [notesInput, setNotesInput] = useState<Record<string, string>>({});

  useEffect(() => { fetchRequests(); }, []);

  const fetchRequests = async () => {
    setLoading(true);
    try {
      const query = supabase
        .from('payout_requests')
        .select(`
          id, created_at, amount, payout_method, payout_status,
          payout_details, reference_number, admin_notes,
          requested_at, processed_at, stripe_transfer_id,
          provider_profiles ( full_name, provider_type )
        `)
        .order('created_at', { ascending: false });

      const { data, error } = await query;
      if (error) throw error;
      setRequests(data || []);
    } catch (err: any) {
      toast.error('Failed to load payout requests: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  const updateStatus = async (
    id: string,
    newStatus: string,
    extra: { reference_number?: string; admin_notes?: string } = {}
  ) => {
    setActionLoading(id);
    try {
      const update: Record<string, any> = {
        payout_status: newStatus,
        ...extra,
      };
      if (['paid', 'rejected', 'failed'].includes(newStatus)) {
        update.processed_at = new Date().toISOString();
      }

      const { error } = await supabase
        .from('payout_requests')
        .update(update)
        .eq('id', id);

      if (error) throw error;

      toast.success(`Request ${statusLabel(newStatus).toLowerCase()}.`);
      setExpandedId(null);
      await fetchRequests();
    } catch (err: any) {
      toast.error('Update failed: ' + err.message);
    } finally {
      setActionLoading(null);
    }
  };

  const displayed = filter === 'active'
    ? requests.filter(r => ACTIVE_STATUSES.includes(r.payout_status))
    : requests;

  const pendingCount = requests.filter(r => r.payout_status === 'pending').length;

  // ── Render ────────────────────────────────────────────────────────────────
  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <Loader2 className="w-8 h-8 animate-spin text-primary" />
    </div>
  );

  return (
    <div className="space-y-8">

      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Payout Requests</h1>
          <p className="text-slate-500">Review and process provider payout requests (Interac &amp; Bank Transfer).</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={fetchRequests}>
            <RefreshCw className="w-4 h-4 mr-1.5" />Refresh
          </Button>
          <Button
            size="sm"
            variant={filter === 'active' ? 'default' : 'outline'}
            onClick={() => setFilter(f => f === 'active' ? 'all' : 'active')}
          >
            {filter === 'active' ? `Active (${pendingCount} pending)` : 'Show Active Only'}
          </Button>
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label: 'Pending Review', status: 'pending', icon: Clock, color: 'text-amber-600 bg-amber-50' },
          { label: 'Approved', status: 'approved', icon: CheckCircle2, color: 'text-blue-600 bg-blue-50' },
          { label: 'Processing', status: 'processing', icon: Loader2, color: 'text-indigo-600 bg-indigo-50' },
          { label: 'Paid', status: 'paid', icon: Banknote, color: 'text-green-600 bg-green-50' },
        ].map(({ label, status, icon: Icon, color }) => (
          <Card key={status} className="border-slate-200">
            <CardContent className="p-4 flex items-center gap-3">
              <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${color}`}>
                <Icon className="w-4.5 h-4.5" />
              </div>
              <div>
                <p className="text-xs text-slate-500 font-medium">{label}</p>
                <p className="text-xl font-bold">{requests.filter(r => r.payout_status === status).length}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Requests table */}
      <Card className="border-slate-200 shadow-sm overflow-hidden">
        <CardHeader className="bg-slate-50 border-b">
          <CardTitle className="text-lg">
            {filter === 'active' ? 'Active Requests' : 'All Requests'}
            <span className="ml-2 text-sm font-normal text-slate-500">({displayed.length})</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {displayed.length === 0 ? (
            <div className="text-center py-16 text-slate-400">
              {filter === 'active' ? 'No active payout requests.' : 'No payout requests yet.'}
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Requested</TableHead>
                  <TableHead>Provider</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Method</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Reference</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {displayed.map(req => {
                  const isExpanded = expandedId === req.id;
                  const isLoading = actionLoading === req.id;
                  const isActive = ACTIVE_STATUSES.includes(req.payout_status);

                  return (
                    <>
                      <TableRow
                        key={req.id}
                        className={isExpanded ? 'bg-slate-50' : undefined}
                      >
                        <TableCell className="text-sm text-slate-600 whitespace-nowrap">
                          {dateStr(req.created_at)}
                        </TableCell>
                        <TableCell>
                          <div>
                            <p className="font-medium text-sm">{req.provider_profiles?.full_name ?? '—'}</p>
                            <p className="text-xs text-slate-400 capitalize">
                              {req.provider_profiles?.provider_type?.replace(/_/g, ' ')}
                            </p>
                          </div>
                        </TableCell>
                        <TableCell className="font-bold">${fmt(req.amount ?? 0)}</TableCell>
                        <TableCell className="text-sm text-slate-600">
                          {req.payout_method === 'interac' && <Send className="w-3.5 h-3.5 mr-1 inline text-slate-400" />}
                          {req.payout_method === 'bank_transfer' && <Building2 className="w-3.5 h-3.5 mr-1 inline text-slate-400" />}
                          {req.payout_method === 'stripe' && <CreditCard className="w-3.5 h-3.5 mr-1 inline text-slate-400" />}
                          {methodLabel(req.payout_method)}
                        </TableCell>
                        <TableCell>
                          <Badge variant="secondary" className={statusClass(req.payout_status)}>
                            {statusLabel(req.payout_status)}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-sm text-slate-500">
                          {req.reference_number ?? '—'}
                        </TableCell>
                        <TableCell className="text-right">
                          {isActive && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setExpandedId(isExpanded ? null : req.id)}
                            >
                              {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                              {isExpanded ? 'Close' : 'Manage'}
                            </Button>
                          )}
                          {!isActive && req.payout_status === 'paid' && req.processed_at && (
                            <span className="text-xs text-slate-400">{dateStr(req.processed_at)}</span>
                          )}
                        </TableCell>
                      </TableRow>

                      {/* Expanded action panel */}
                      {isExpanded && (
                        <TableRow key={`${req.id}-expanded`} className="bg-slate-50">
                          <TableCell colSpan={7} className="p-0">
                            <div className="p-4 space-y-4 border-t border-slate-200">

                              {/* Payout details from provider */}
                              {req.payout_details && (
                                <div className="bg-white border border-slate-200 rounded-lg p-3 text-sm">
                                  <p className="font-medium text-slate-700 mb-2">Provider-submitted details</p>
                                  {req.payout_method === 'interac' && (
                                    <p><span className="text-slate-500">Interac email:</span> <strong>{req.payout_details.interac_email}</strong></p>
                                  )}
                                  {req.payout_method === 'bank_transfer' && (
                                    <div className="grid grid-cols-2 gap-1 text-slate-600">
                                      <p><span className="text-slate-400">Bank:</span> {req.payout_details.bank_name}</p>
                                      <p><span className="text-slate-400">Transit:</span> {req.payout_details.transit_number}</p>
                                      <p><span className="text-slate-400">Institution:</span> {req.payout_details.institution_number}</p>
                                      <p><span className="text-slate-400">Account holder:</span> {req.payout_details.account_holder}</p>
                                      <p><span className="text-slate-400">Account (last 4):</span> ••••{req.payout_details.account_last4}</p>
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Admin reference + notes inputs */}
                              <div className="grid grid-cols-2 gap-3">
                                <div>
                                  <label className="text-xs font-medium text-slate-600 block mb-1">Reference Number</label>
                                  <input
                                    type="text"
                                    value={referenceInput[req.id] ?? req.reference_number ?? ''}
                                    onChange={e => setReferenceInput(prev => ({ ...prev, [req.id]: e.target.value }))}
                                    placeholder="e.g. etransfer-ref, wire ref..."
                                    className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400"
                                  />
                                </div>
                                <div>
                                  <label className="text-xs font-medium text-slate-600 block mb-1">Admin Notes</label>
                                  <input
                                    type="text"
                                    value={notesInput[req.id] ?? req.admin_notes ?? ''}
                                    onChange={e => setNotesInput(prev => ({ ...prev, [req.id]: e.target.value }))}
                                    placeholder="Optional internal note..."
                                    className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400"
                                  />
                                </div>
                              </div>

                              {/* Action buttons */}
                              <div className="flex flex-wrap gap-2">
                                {req.payout_status === 'pending' && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="text-blue-700 border-blue-300 hover:bg-blue-50"
                                    disabled={isLoading}
                                    onClick={() => updateStatus(req.id, 'approved', {
                                      admin_notes: notesInput[req.id] || req.admin_notes || undefined,
                                    })}
                                  >
                                    {isLoading ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5 mr-1" />}
                                    Approve
                                  </Button>
                                )}
                                {['pending', 'approved'].includes(req.payout_status) && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="text-indigo-700 border-indigo-300 hover:bg-indigo-50"
                                    disabled={isLoading}
                                    onClick={() => updateStatus(req.id, 'processing', {
                                      admin_notes: notesInput[req.id] || req.admin_notes || undefined,
                                    })}
                                  >
                                    {isLoading ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Clock className="w-3.5 h-3.5 mr-1" />}
                                    Mark Processing
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  className="bg-green-700 hover:bg-green-800"
                                  disabled={isLoading}
                                  onClick={() => updateStatus(req.id, 'paid', {
                                    reference_number: referenceInput[req.id] || req.reference_number || undefined,
                                    admin_notes: notesInput[req.id] || req.admin_notes || undefined,
                                  })}
                                >
                                  {isLoading ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Banknote className="w-3.5 h-3.5 mr-1" />}
                                  Mark as Paid
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="text-red-600 border-red-300 hover:bg-red-50 ml-auto"
                                  disabled={isLoading}
                                  onClick={() => updateStatus(req.id, 'rejected', {
                                    admin_notes: notesInput[req.id] || req.admin_notes || undefined,
                                  })}
                                >
                                  {isLoading ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <XCircle className="w-3.5 h-3.5 mr-1" />}
                                  Reject
                                </Button>
                              </div>
                            </div>
                          </TableCell>
                        </TableRow>
                      )}
                    </>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
