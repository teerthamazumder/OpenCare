import { useState, useEffect, useRef } from 'react';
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
} from '@/components/ui/dialog';
import {
  FileText,
  Download,
  Search,
  Calendar,
  User,
  AlertCircle,
  Loader2,
  Printer,
  Eye,
  X,
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { PDFDownloadLink } from '@react-pdf/renderer';
import PrescriptionPDF from '@/src/components/shared/PrescriptionPDF';
import PrescriptionPreview from '@/src/components/shared/PrescriptionPreview';

export default function PatientPrescriptions() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [prescriptions, setPrescriptions] = useState<any[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [viewing, setViewing] = useState<any | null>(null);
  const printAreaRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (user) fetchPrescriptions();
  }, [user]);

  const fetchPrescriptions = async () => {
    setLoading(true);
    try {
      // Resolve patient_profiles.id from auth.uid first
      const { data: profile } = await supabase
        .from('patient_profiles')
        .select('id')
        .eq('user_id', user?.id)
        .maybeSingle();

      if (!profile) {
        setPrescriptions([]);
        return;
      }

      const { data, error } = await supabase
        .from('prescriptions')
        .select(`
          *,
          provider:provider_profiles(
            full_name,
            provider_type,
            specialty,
            license_number,
            province_licensed
          ),
          patient:patient_profiles(
            full_name,
            date_of_birth
          )
        `)
        .eq('patient_id', profile.id)
        .order('issued_at', { ascending: false });

      if (error) throw error;
      setPrescriptions(data || []);
    } catch (error: any) {
      toast.error('Failed to fetch prescriptions');
    } finally {
      setLoading(false);
    }
  };

  const filteredPrescriptions = prescriptions.filter((p) => {
    const term = searchTerm.toLowerCase();
    return (
      (p.drug_name ?? '').toLowerCase().includes(term) ||
      (p.provider?.full_name ?? '').toLowerCase().includes(term)
    );
  });

  // ── print handler ─────────────────────────────────────────────────────────
  const handlePrint = () => {
    window.print();
  };

  // ── build preview data for a prescription ─────────────────────────────────
  const toPreviewData = (p: any) => ({
    id: p.id,
    issued_at: p.issued_at ?? p.created_at,
    drug_name: p.drug_name,
    strength: p.strength,
    dosage: p.dosage,
    route: p.route,
    frequency: p.frequency,
    duration_days: p.duration_days,
    quantity: p.quantity,
    refills_allowed: p.refills_allowed,
    instructions: p.instructions,
    warnings: p.warnings,
    provider_number: p.provider_number ?? p.provider?.license_number,
    provider: p.provider
      ? {
          full_name: p.provider.full_name,
          provider_type: p.provider.provider_type ?? '',
          license_number: p.provider.license_number ?? '',
          province_licensed: p.provider.province_licensed ?? [],
        }
      : { full_name: '—', provider_type: '', license_number: '', province_licensed: [] },
    patient: p.patient
      ? { full_name: p.patient.full_name, date_of_birth: p.patient.date_of_birth }
      : { full_name: '—', date_of_birth: '—' },
  });

  // ── loading ────────────────────────────────────────────────────────────────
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
          <h1 className="text-3xl font-bold tracking-tight">My Prescriptions</h1>
          <p className="text-slate-500">View, download, and print your digital prescriptions.</p>
        </div>
        <div className="relative w-full md:w-64">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <Input
            placeholder="Search prescriptions..."
            className="pl-10"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
      </div>

      {/* ── Empty state ── */}
      {filteredPrescriptions.length === 0 ? (
        <Card className="border-dashed border-2 bg-slate-50">
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <div className="w-12 h-12 bg-white rounded-full flex items-center justify-center shadow-sm mb-4">
              <FileText className="w-6 h-6 text-slate-400" />
            </div>
            <h3 className="font-medium text-slate-900">No prescriptions found</h3>
            <p className="text-slate-500 text-sm mt-1">
              {searchTerm
                ? 'Try adjusting your search term.'
                : 'Your digital prescriptions will appear here after your consultations.'}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredPrescriptions.map((p) => (
            <Card key={p.id} className="hover:shadow-md transition-shadow">
              <CardHeader className="pb-2">
                <div className="flex justify-between items-start">
                  <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-100">
                    {p.is_valid ? 'Active' : 'Expired'}
                  </Badge>
                  <div className="text-xs text-slate-500 flex items-center gap-1">
                    <Calendar className="w-3 h-3" />
                    {new Date(p.issued_at ?? p.created_at).toLocaleDateString('en-CA')}
                  </div>
                </div>
                <CardTitle className="text-xl mt-2">{p.drug_name}</CardTitle>
                <p className="text-sm text-slate-500">
                  {[p.strength, p.dosage, p.frequency].filter(Boolean).join(' · ')}
                </p>
              </CardHeader>

              <CardContent className="space-y-4 pt-0">
                <div className="p-3 bg-slate-50 rounded-lg space-y-2">
                  <div className="flex items-center gap-2 text-xs text-slate-600">
                    <User className="w-3 h-3" />
                    Prescribed by:{' '}
                    <span className="font-medium text-slate-900">{p.provider?.full_name ?? '—'}</span>
                  </div>
                  {p.route && (
                    <div className="flex items-center gap-2 text-xs text-slate-600">
                      <AlertCircle className="w-3 h-3" />
                      Route: <span className="font-medium text-slate-900">{p.route}</span>
                    </div>
                  )}
                  <div className="flex items-center gap-2 text-xs text-slate-600">
                    <AlertCircle className="w-3 h-3" />
                    Refills: <span className="font-medium text-slate-900">{p.refills_allowed}</span>
                  </div>
                </div>

                <div className="flex gap-2">
                  {/* View */}
                  <Button
                    variant="outline"
                    size="sm"
                    className="flex-1"
                    onClick={() => setViewing(p)}
                  >
                    <Eye className="w-4 h-4 mr-1.5" />
                    View
                  </Button>

                  {/* Download PDF */}
                  <PDFDownloadLink
                    document={<PrescriptionPDF data={toPreviewData(p) as any} />}
                    fileName={`rx-${(p.drug_name ?? 'prescription').toLowerCase().replace(/\s+/g, '-')}.pdf`}
                  >
                    {({ loading: pdfLoading }) => (
                      <Button variant="outline" size="sm" className="flex-1" disabled={pdfLoading}>
                        {pdfLoading ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <>
                            <Download className="w-4 h-4 mr-1.5" />
                            PDF
                          </>
                        )}
                      </Button>
                    )}
                  </PDFDownloadLink>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* ── Full-screen View / Print Modal ── */}
      {viewing && (
        <Dialog open={!!viewing} onOpenChange={(open) => { if (!open) setViewing(null); }}>
          <DialogContent className="max-w-3xl w-full max-h-[90vh] flex flex-col p-0 overflow-hidden">
            {/* Modal toolbar */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50 print:hidden shrink-0">
              <DialogHeader className="p-0">
                <DialogTitle className="text-base font-semibold">
                  {viewing.drug_name}
                  {viewing.strength ? ` ${viewing.strength}` : ''}
                  {' — '}
                  <span className="font-normal text-slate-500">
                    Issued{' '}
                    {new Date(viewing.issued_at ?? viewing.created_at).toLocaleDateString('en-CA', {
                      year: 'numeric',
                      month: 'long',
                      day: 'numeric',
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
                  document={<PrescriptionPDF data={toPreviewData(viewing) as any} />}
                  fileName={`rx-${(viewing.drug_name ?? 'prescription').toLowerCase().replace(/\s+/g, '-')}.pdf`}
                >
                  {({ loading: pdfLoading }) => (
                    <Button size="sm" disabled={pdfLoading}>
                      {pdfLoading ? (
                        <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                      ) : (
                        <Download className="w-4 h-4 mr-1.5" />
                      )}
                      Download PDF
                    </Button>
                  )}
                </PDFDownloadLink>
              </div>
            </div>

            {/* Prescription preview */}
            <div className="overflow-y-auto flex-1" ref={printAreaRef}>
              <div className="print-modal-area">
                <PrescriptionPreview data={toPreviewData(viewing)} />
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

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
