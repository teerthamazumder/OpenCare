import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  FileText,
  Download,
  Search,
  Calendar,
  User,
  Loader2,
  AlertCircle,
  Plus,
  ChevronRight,
  Clock,
  MoreHorizontal,
  Eye,
  Printer,
  ShieldOff,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { PDFDownloadLink } from '@react-pdf/renderer';
import PrescriptionPDF from '@/src/components/shared/PrescriptionPDF';
import PrescriptionPreview from '@/src/components/shared/PrescriptionPreview';

// ─── types ────────────────────────────────────────────────────────────────────

type ConfirmAction =
  | { type: 'revoke';   prescription: any }
  | { type: 'restore';  prescription: any }
  | { type: 'delete';   prescription: any };

// ─── constants ────────────────────────────────────────────────────────────────

const ELIGIBLE_STATUSES = ['accepted', 'confirmed', 'in_progress', 'completed'];

const APPT_STATUS_STYLES: Record<string, string> = {
  accepted:    'bg-green-100 text-green-700',
  confirmed:   'bg-blue-100 text-blue-700',
  in_progress: 'bg-purple-100 text-purple-700',
  completed:   'bg-slate-100 text-slate-600',
};

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-CA', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
  });
}
function fmtTime(iso: string) {
  return new Date(iso).toLocaleTimeString('en-CA', { hour: '2-digit', minute: '2-digit' });
}

// Build the data shape PrescriptionPDF / PrescriptionPreview expect
function toPdfData(p: any) {
  return {
    ...p,
    provider: p.provider ?? {
      full_name: 'You', provider_type: '', license_number: '', province_licensed: [],
    },
    patient: p.patient ?? { full_name: 'Patient', date_of_birth: '' },
  };
}

// ─── component ────────────────────────────────────────────────────────────────

export default function ProviderPrescriptions() {
  const { user }  = useAuth();
  const navigate  = useNavigate();

  const [loading, setLoading]             = useState(true);
  const [prescriptions, setPrescriptions] = useState<any[]>([]);
  const [searchTerm, setSearchTerm]       = useState('');

  // ── view modal ────────────────────────────────────────────────────────────
  const [viewing, setViewing] = useState<any | null>(null);

  // ── confirmation dialog ───────────────────────────────────────────────────
  const [confirming, setConfirming]   = useState<ConfirmAction | null>(null);
  const [processing, setProcessing]   = useState(false);

  // ── appointment chooser ───────────────────────────────────────────────────
  const [chooserOpen, setChooserOpen]       = useState(false);
  const [chooserLoading, setChooserLoading] = useState(false);
  const [eligibleAppts, setEligibleAppts]   = useState<any[]>([]);
  const [apptSearch, setApptSearch]         = useState('');

  useEffect(() => {
    if (user) fetchPrescriptions();
  }, [user]);

  // ── data fetch ────────────────────────────────────────────────────────────
  const fetchPrescriptions = async () => {
    setLoading(true);
    try {
      const { data: profile } = await supabase
        .from('provider_profiles')
        .select('id')
        .eq('user_id', user?.id)
        .maybeSingle();

      if (profile) {
        const { data, error } = await supabase
          .from('prescriptions')
          .select(`
            *,
            patient:patient_profiles(full_name, date_of_birth),
            provider:provider_profiles(full_name, provider_type, license_number, province_licensed)
          `)
          .eq('provider_id', profile.id)
          .order('issued_at', { ascending: false });

        if (error) throw error;
        setPrescriptions(data || []);
      }
    } catch {
      toast.error('Failed to fetch prescriptions');
    } finally {
      setLoading(false);
    }
  };

  // ── revoke (set is_valid = false) ─────────────────────────────────────────
  const handleRevoke = async () => {
    if (confirming?.type !== 'revoke') return;
    const p = confirming.prescription;
    setProcessing(true);
    const { error } = await supabase
      .from('prescriptions')
      .update({ is_valid: false })
      .eq('id', p.id);
    setProcessing(false);
    if (error) {
      toast.error('Failed to revoke prescription');
    } else {
      setPrescriptions((prev) =>
        prev.map((x) => (x.id === p.id ? { ...x, is_valid: false } : x)),
      );
      toast.success('Prescription revoked. Patient can no longer use it.');
      setConfirming(null);
    }
  };

  // ── restore (set is_valid = true) ─────────────────────────────────────────
  const handleRestore = async () => {
    if (confirming?.type !== 'restore') return;
    const p = confirming.prescription;
    setProcessing(true);
    const { error } = await supabase
      .from('prescriptions')
      .update({ is_valid: true })
      .eq('id', p.id);
    setProcessing(false);
    if (error) {
      toast.error('Failed to restore prescription');
    } else {
      setPrescriptions((prev) =>
        prev.map((x) => (x.id === p.id ? { ...x, is_valid: true } : x)),
      );
      toast.success('Prescription restored and marked active.');
      setConfirming(null);
    }
  };

  // ── hard delete ───────────────────────────────────────────────────────────
  const handleDelete = async () => {
    if (confirming?.type !== 'delete') return;
    const p = confirming.prescription;
    setProcessing(true);

    // Best-effort: remove the PDF from storage (ignore errors if it doesn't exist)
    if (p.pdf_storage_url) {
      await supabase.storage
        .from('prescriptions')
        .remove([p.pdf_storage_url])
        .catch(() => null);
    }

    const { error } = await supabase
      .from('prescriptions')
      .delete()
      .eq('id', p.id);

    setProcessing(false);
    if (error) {
      toast.error('Failed to delete prescription');
    } else {
      setPrescriptions((prev) => prev.filter((x) => x.id !== p.id));
      toast.success('Prescription permanently deleted.');
      setConfirming(null);
    }
  };

  // ── print the viewed prescription ────────────────────────────────────────
  const handlePrint = () => window.print();

  // ── appointment chooser ───────────────────────────────────────────────────
  const openChooser = async () => {
    setApptSearch('');
    setChooserOpen(true);
    setChooserLoading(true);
    try {
      const { data: profile } = await supabase
        .from('provider_profiles')
        .select('id')
        .eq('user_id', user?.id)
        .maybeSingle();

      if (!profile) { toast.error('Provider profile not found'); setChooserOpen(false); return; }

      const { data, error } = await supabase
        .from('appointments')
        .select('id, scheduled_at, appointment_type, consultation_type, status, patient_profiles(full_name)')
        .eq('provider_id', profile.id)
        .in('status', ELIGIBLE_STATUSES)
        .order('scheduled_at', { ascending: false });

      if (error) throw error;
      setEligibleAppts(data || []);
    } catch {
      toast.error('Failed to load appointments');
      setChooserOpen(false);
    } finally {
      setChooserLoading(false);
    }
  };

  const handleSelectAppointment = (id: string) => {
    setChooserOpen(false);
    navigate(`/provider/prescription/new/${id}`);
  };

  // ── filtered lists ────────────────────────────────────────────────────────
  const filteredPrescriptions = prescriptions.filter((p) => {
    const t = searchTerm.toLowerCase();
    return (
      (p.drug_name ?? '').toLowerCase().includes(t) ||
      (p.patient?.full_name ?? '').toLowerCase().includes(t)
    );
  });

  const filteredAppts = eligibleAppts.filter((a) =>
    (a.patient_profiles?.full_name ?? '').toLowerCase().includes(apptSearch.toLowerCase()),
  );

  // ── confirm dialog helpers ────────────────────────────────────────────────
  const confirmConfig = confirming && {
    revoke: {
      title: 'Revoke Prescription',
      description: `Revoke the prescription for "${confirming.prescription.drug_name}" issued to ${confirming.prescription.patient?.full_name ?? 'this patient'}? The patient will no longer be able to use it. You can restore it later.`,
      actionLabel: 'Revoke Prescription',
      actionClass: 'bg-amber-600 hover:bg-amber-700 text-white',
      onConfirm: handleRevoke,
    },
    restore: {
      title: 'Restore Prescription',
      description: `Restore "${confirming.prescription.drug_name}" and mark it active again? The patient will be able to use it as normal.`,
      actionLabel: 'Restore',
      actionClass: 'bg-green-600 hover:bg-green-700 text-white',
      onConfirm: handleRestore,
    },
    delete: {
      title: 'Delete Prescription Permanently',
      description: `Permanently delete "${confirming.prescription.drug_name}" for ${confirming.prescription.patient?.full_name ?? 'this patient'}? This removes the record and the patient loses access immediately. This cannot be undone.`,
      actionLabel: 'Delete Permanently',
      actionClass: 'bg-red-600 hover:bg-red-700 text-white',
      onConfirm: handleDelete,
    },
  }[confirming.type];

  // ── loading ───────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-8">

      {/* ── Page header ── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Prescription Management</h1>
          <p className="text-slate-500">View and manage all prescriptions issued by you.</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="relative w-full md:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <Input
              placeholder="Search by drug or patient..."
              className="pl-10"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <Button className="bg-indigo-600 hover:bg-indigo-700 shrink-0" onClick={openChooser}>
            <Plus className="w-4 h-4 mr-2" />
            New Prescription
          </Button>
        </div>
      </div>

      {/* ── Prescriptions grid ── */}
      {filteredPrescriptions.length === 0 ? (
        <Card className="border-dashed border-2 bg-slate-50">
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <div className="w-12 h-12 bg-white rounded-full flex items-center justify-center shadow-sm mb-4">
              <FileText className="w-6 h-6 text-slate-400" />
            </div>
            <h3 className="font-medium text-slate-900">No prescriptions found</h3>
            <p className="text-slate-500 text-sm mt-1">
              {searchTerm ? 'Try adjusting your search term.' : "You haven't issued any prescriptions yet."}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredPrescriptions.map((p) => {
            const isActive  = p.is_valid;
            const drugLabel = [p.drug_name, p.medications?.length > 1 && `+${p.medications.length - 1} more`]
              .filter(Boolean).join(' ');

            return (
              <Card
                key={p.id}
                className={`transition-shadow hover:shadow-md ${!isActive ? 'opacity-70' : ''}`}
              >
                <CardHeader className="pb-2">
                  {/* Status badge + date + action menu */}
                  <div className="flex justify-between items-start gap-2">
                    <StatusBadge isValid={isActive} />
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-xs text-slate-400 flex items-center gap-1">
                        <Calendar className="w-3 h-3" />
                        {new Date(p.issued_at).toLocaleDateString('en-CA')}
                      </span>
                      {/* ── action menu ── */}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-7 w-7 text-slate-400 hover:text-slate-700">
                            <MoreHorizontal className="w-4 h-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-48">
                          <DropdownMenuItem onClick={() => setViewing(p)}>
                            <Eye className="w-4 h-4 mr-2 text-slate-500" />
                            View
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => {
                              setViewing(p);
                              // slight delay so the dialog opens before print fires
                              setTimeout(() => window.print(), 300);
                            }}
                          >
                            <Printer className="w-4 h-4 mr-2 text-slate-500" />
                            Print
                          </DropdownMenuItem>

                          <DropdownMenuSeparator />

                          {isActive ? (
                            <DropdownMenuItem
                              onClick={() => setConfirming({ type: 'revoke', prescription: p })}
                              className="text-amber-600 focus:text-amber-700 focus:bg-amber-50"
                            >
                              <ShieldOff className="w-4 h-4 mr-2" />
                              Revoke
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem
                              onClick={() => setConfirming({ type: 'restore', prescription: p })}
                              className="text-green-600 focus:text-green-700 focus:bg-green-50"
                            >
                              <ShieldCheck className="w-4 h-4 mr-2" />
                              Restore
                            </DropdownMenuItem>
                          )}

                          <DropdownMenuSeparator />

                          <DropdownMenuItem
                            onClick={() => setConfirming({ type: 'delete', prescription: p })}
                            className="text-red-600 focus:text-red-700 focus:bg-red-50"
                          >
                            <Trash2 className="w-4 h-4 mr-2" />
                            Delete Permanently
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>

                  {/* Drug name */}
                  <CardTitle className="text-xl mt-2 leading-tight">{drugLabel}</CardTitle>
                  <p className="text-sm text-slate-500">
                    {[p.strength, p.dosage, p.frequency].filter(Boolean).join(' · ')}
                  </p>
                </CardHeader>

                <CardContent className="space-y-4 pt-0">
                  {/* Meta */}
                  <div className="p-3 bg-slate-50 rounded-lg space-y-2">
                    <div className="flex items-center gap-2 text-xs text-slate-600">
                      <User className="w-3 h-3 shrink-0" />
                      Patient:{' '}
                      <span className="font-medium text-slate-900 truncate">
                        {p.patient?.full_name ?? 'Unknown'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-600">
                      <AlertCircle className="w-3 h-3 shrink-0" />
                      Refills:{' '}
                      <span className="font-medium text-slate-900">{p.refills_allowed}</span>
                    </div>
                  </div>

                  {/* Primary action buttons */}
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-1"
                      onClick={() => setViewing(p)}
                    >
                      <Eye className="w-3.5 h-3.5 mr-1.5" />
                      View
                    </Button>

                    <PDFDownloadLink
                      document={<PrescriptionPDF data={toPdfData(p)} />}
                      fileName={`rx-${(p.drug_name ?? 'prescription').toLowerCase().replace(/\s+/g, '-')}.pdf`}
                      className="flex-1"
                    >
                      {({ loading: pdfLoading }) => (
                        <Button variant="outline" size="sm" className="w-full" disabled={pdfLoading}>
                          {pdfLoading
                            ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            : <><Download className="w-3.5 h-3.5 mr-1.5" />PDF</>}
                        </Button>
                      )}
                    </PDFDownloadLink>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────────────
          View / Print dialog
      ───────────────────────────────────────────────────────────────────── */}
      {viewing && (
        <Dialog open onOpenChange={(open) => { if (!open) setViewing(null); }}>
          <DialogContent className="max-w-3xl w-full max-h-[90vh] flex flex-col p-0 overflow-hidden">
            {/* Toolbar */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50 print:hidden shrink-0">
              <DialogHeader className="p-0">
                <DialogTitle className="text-base font-semibold">
                  {viewing.drug_name}
                  {viewing.strength ? ` ${viewing.strength}` : ''}
                  {' — '}
                  <span className="font-normal text-slate-500">
                    {new Date(viewing.issued_at).toLocaleDateString('en-CA', {
                      year: 'numeric', month: 'long', day: 'numeric',
                    })}
                  </span>
                </DialogTitle>
              </DialogHeader>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={handlePrint}>
                  <Printer className="w-4 h-4 mr-1.5" />
                  Print
                </Button>
                <PDFDownloadLink
                  document={<PrescriptionPDF data={toPdfData(viewing)} />}
                  fileName={`rx-${(viewing.drug_name ?? 'prescription').toLowerCase().replace(/\s+/g, '-')}.pdf`}
                >
                  {({ loading: l }) => (
                    <Button size="sm" disabled={l}>
                      {l ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : <Download className="w-4 h-4 mr-1.5" />}
                      Download PDF
                    </Button>
                  )}
                </PDFDownloadLink>
              </div>
            </div>

            {/* Prescription content */}
            <div className="overflow-y-auto flex-1">
              <div className="print-modal-area">
                <PrescriptionPreview data={toPdfData(viewing)} />
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* ─────────────────────────────────────────────────────────────────────
          Revoke / Restore / Delete confirmation dialog
      ───────────────────────────────────────────────────────────────────── */}
      {confirming && confirmConfig && (
        <Dialog open onOpenChange={(open) => { if (!open && !processing) setConfirming(null); }}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                {confirming.type === 'revoke'  && <ShieldOff  className="w-5 h-5 text-amber-500" />}
                {confirming.type === 'restore' && <ShieldCheck className="w-5 h-5 text-green-500" />}
                {confirming.type === 'delete'  && <Trash2      className="w-5 h-5 text-red-500" />}
                {confirmConfig.title}
              </DialogTitle>
              <DialogDescription className="pt-1">
                {confirmConfig.description}
              </DialogDescription>
            </DialogHeader>

            {/* Extra warning for delete */}
            {confirming.type === 'delete' && (
              <div className="flex items-start gap-3 bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>
                  Use this only for test/draft data. For real prescriptions, use{' '}
                  <strong>Revoke</strong> instead — it's non-destructive and reversible.
                </span>
              </div>
            )}

            <DialogFooter className="gap-2">
              <Button
                variant="outline"
                onClick={() => setConfirming(null)}
                disabled={processing}
              >
                Cancel
              </Button>
              <Button
                className={confirmConfig.actionClass}
                onClick={confirmConfig.onConfirm}
                disabled={processing}
              >
                {processing && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
                {confirmConfig.actionLabel}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* ─────────────────────────────────────────────────────────────────────
          Appointment chooser dialog
      ───────────────────────────────────────────────────────────────────── */}
      <Dialog open={chooserOpen} onOpenChange={(open) => { if (!open) setChooserOpen(false); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="w-5 h-5 text-indigo-600" />
              New Prescription
            </DialogTitle>
            <DialogDescription>
              Select the appointment you want to issue a prescription for.
            </DialogDescription>
          </DialogHeader>

          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <Input
              placeholder="Search by patient name..."
              className="pl-10"
              value={apptSearch}
              onChange={(e) => setApptSearch(e.target.value)}
              autoFocus
            />
          </div>

          <div className="max-h-[340px] overflow-y-auto -mx-1 px-1 space-y-2">
            {chooserLoading ? (
              <div className="flex items-center justify-center py-10">
                <Loader2 className="w-6 h-6 animate-spin text-slate-400" />
              </div>
            ) : filteredAppts.length === 0 ? (
              <div className="text-center py-10 space-y-2">
                <Clock className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-sm font-medium text-slate-600">
                  {apptSearch ? 'No matching appointments' : 'No eligible appointments'}
                </p>
                <p className="text-xs text-slate-400 max-w-xs mx-auto">
                  {apptSearch
                    ? 'Try a different patient name.'
                    : 'Appointments must be accepted, confirmed, in-progress, or completed.'}
                </p>
              </div>
            ) : (
              filteredAppts.map((appt) => {
                const name  = appt.patient_profiles?.full_name ?? 'Patient';
                const style = APPT_STATUS_STYLES[appt.status] ?? 'bg-slate-100 text-slate-600';
                return (
                  <button
                    key={appt.id}
                    onClick={() => handleSelectAppointment(appt.id)}
                    className="w-full text-left rounded-lg border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/40 transition-colors p-4 group"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-full bg-indigo-100 flex items-center justify-center font-bold text-indigo-700 text-sm shrink-0">
                          {name.charAt(0)}
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 truncate">{name}</p>
                          <p className="text-xs text-slate-500">
                            {fmtDate(appt.scheduled_at)} · {fmtTime(appt.scheduled_at)}
                          </p>
                          {appt.consultation_type && (
                            <p className="text-xs text-slate-400 capitalize mt-0.5">
                              {appt.consultation_type}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className={`text-xs font-medium px-2 py-0.5 rounded-full capitalize ${style}`}>
                          {appt.status.replace('_', ' ')}
                        </span>
                        <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-indigo-500 transition-colors" />
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Print styles ── */}
      <style>{`
        @media print {
          body > * { display: none !important; }
          .print-modal-area, .print-modal-area * { display: revert !important; }
          body { background: white; }
        }
      `}</style>
    </div>
  );
}

// ─── StatusBadge ──────────────────────────────────────────────────────────────

function StatusBadge({ isValid }: { isValid: boolean }) {
  if (isValid) {
    return (
      <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-100 shrink-0">
        Active
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="bg-red-50 text-red-700 border-red-100 shrink-0">
      Revoked
    </Badge>
  );
}
