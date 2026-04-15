import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useForm, useFieldArray, useWatch, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { supabase } from '@/src/lib/supabase';
import { useAuth } from '@/src/lib/auth-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Card, CardContent } from '@/components/ui/card';
import {
  Loader2,
  AlertCircle,
  Send,
  CheckCircle2,
  Printer,
  Download,
  ArrowLeft,
  FileText,
  Plus,
  Trash2,
  ChevronUp,
  ChevronDown,
} from 'lucide-react';
import { toast } from 'sonner';
import { pdf, PDFDownloadLink } from '@react-pdf/renderer';
import PrescriptionPDF from '@/src/components/shared/PrescriptionPDF';
import PrescriptionPreview from '@/src/components/shared/PrescriptionPreview';
import SignaturePad from '@/src/components/provider/SignaturePad';
import type { PrescriptionData, MedicationEntry } from '@/src/components/shared/PrescriptionPDF';

// ─── constants ────────────────────────────────────────────────────────────────

const ROUTES = [
  'Oral', 'Sublingual', 'Topical', 'Inhalation', 'Intranasal',
  'Ophthalmic', 'Otic', 'Rectal', 'Intramuscular (IM)',
  'Intravenous (IV)', 'Subcutaneous', 'Transdermal',
];

const FREQUENCIES = [
  'Once daily', 'Twice daily (BID)', 'Three times daily (TID)',
  'Four times daily (QID)', 'Every 4 hours', 'Every 6 hours',
  'Every 8 hours', 'Every 12 hours', 'As needed (PRN)',
  'At bedtime (QHS)', 'Weekly', 'Bi-weekly',
];

const EMPTY_MED = {
  drug_name: '', strength: '', dosage: '', route: '',
  frequency: '', duration_days: 7, quantity: '',
  refills_allowed: 0, instructions: '', warnings: '',
};

// ─── schema ───────────────────────────────────────────────────────────────────

const medicationSchema = z.object({
  drug_name:       z.string().min(1, 'Drug name is required'),
  strength:        z.string().optional(),
  dosage:          z.string().min(1, 'Dose is required'),
  route:           z.string().min(1, 'Route is required'),
  frequency:       z.string().min(1, 'Frequency is required'),
  duration_days:   z.number({ invalid_type_error: 'Enter a number' }).min(1, 'At least 1 day'),
  quantity:        z.string().optional(),
  refills_allowed: z.number({ invalid_type_error: 'Enter a number' }).min(0).default(0),
  instructions:    z.string().optional(),
  warnings:        z.string().optional(),
});

const schema = z.object({
  medications:     z.array(medicationSchema).min(1, 'At least one medication is required'),
  provider_number: z.string().optional(),
});

type FormValues = z.infer<typeof schema>;

// ─── component ────────────────────────────────────────────────────────────────

export default function IssuePrescription() {
  const { appointmentId } = useParams<{ appointmentId: string }>();
  const { user }          = useAuth();
  const navigate          = useNavigate();

  const [loading, setLoading]             = useState(true);
  const [submitting, setSubmitting]       = useState(false);
  const [issued, setIssued]               = useState(false);
  const [appointment, setAppointment]     = useState<any>(null);
  const [providerProfile, setProvider]    = useState<any>(null);
  const [signatureImage, setSignature]    = useState<string | null>(null);
  const [rxId]                            = useState(() => crypto.randomUUID());

  // ── form ──────────────────────────────────────────────────────────────────
  const {
    register,
    handleSubmit,
    control,
    setValue,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema) as any,
    defaultValues: {
      medications:     [{ ...EMPTY_MED }],
      provider_number: '',
    },
  });

  const { fields, append, remove, swap } = useFieldArray({ control, name: 'medications' });
  const watched = useWatch({ control });

  // ── load appointment + provider profile ──────────────────────────────────
  useEffect(() => {
    if (!appointmentId || !user) return;
    let cancelled = false;

    (async () => {
      setLoading(true);
      try {
        const [{ data: appt }, { data: prof }] = await Promise.all([
          supabase
            .from('appointments')
            .select('*, provider_profiles(*), patient_profiles(*)')
            .eq('id', appointmentId)
            .maybeSingle(),
          supabase
            .from('provider_profiles')
            .select('*')
            .eq('user_id', user.id)
            .maybeSingle(),
        ]);
        if (cancelled) return;
        setAppointment(appt);
        setProvider(prof);
        if (prof?.license_number) setValue('provider_number', prof.license_number);
      } catch (err) {
        console.error('IssuePrescription boot error:', err);
        toast.error('Failed to load appointment data');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [appointmentId, user?.id]);

  // ── live preview data ────────────────────────────────────────────────────
  const previewData: Partial<PrescriptionData> & { id: string; issued_at: string } = {
    id:              rxId,
    issued_at:       new Date().toISOString(),
    medications:     (watched.medications ?? []) as MedicationEntry[],
    provider_number: watched.provider_number ?? providerProfile?.license_number,
    provider: providerProfile
      ? {
          full_name:         providerProfile.full_name,
          provider_type:     providerProfile.provider_type,
          license_number:    providerProfile.license_number,
          province_licensed: providerProfile.province_licensed,
        }
      : { full_name: '—', provider_type: '', license_number: '', province_licensed: [] },
    patient: appointment?.patient_profiles
      ? {
          full_name:     appointment.patient_profiles.full_name,
          date_of_birth: appointment.patient_profiles.date_of_birth,
        }
      : { full_name: '—', date_of_birth: '—' },
  };

  // ── submit ────────────────────────────────────────────────────────────────
  const onSubmit = async (values: FormValues) => {
    if (!appointment || !providerProfile) return;
    setSubmitting(true);
    try {
      // 1. Get or create consultation
      let { data: consultation } = await supabase
        .from('consultations')
        .select('id')
        .eq('appointment_id', appointmentId!)
        .maybeSingle();

      if (!consultation) {
        const { data: newCons, error: ce } = await supabase
          .from('consultations')
          .insert({ appointment_id: appointmentId })
          .select()
          .single();
        if (ce) throw ce;
        consultation = newCons;
      }

      // 2. Build full PDF payload
      const firstMed   = values.medications[0];
      const licenseNo  = values.provider_number ?? providerProfile.license_number;
      const issuedAt   = new Date().toISOString();

      const pdfPayload: PrescriptionData = {
        id:              rxId,
        issued_at:       issuedAt,
        medications:     values.medications,
        provider_number: licenseNo,
        signature_image: signatureImage ?? undefined,
        provider: {
          full_name:         providerProfile.full_name,
          provider_type:     providerProfile.provider_type,
          license_number:    providerProfile.license_number,
          province_licensed: providerProfile.province_licensed,
        },
        patient: {
          full_name:     appointment.patient_profiles.full_name,
          date_of_birth: appointment.patient_profiles.date_of_birth,
        },
        // legacy single-drug fields (first medication)
        drug_name:       firstMed.drug_name,
        strength:        firstMed.strength,
        dosage:          firstMed.dosage,
        route:           firstMed.route,
        frequency:       firstMed.frequency,
        duration_days:   firstMed.duration_days,
        quantity:        firstMed.quantity,
        refills_allowed: firstMed.refills_allowed,
        instructions:    firstMed.instructions,
        warnings:        firstMed.warnings,
      };

      // 3. Generate PDF blob
      const blob        = await pdf(<PrescriptionPDF data={pdfPayload} />).toBlob();
      // Path inside the 'prescriptions' bucket: prescriptions/<rxId>.pdf
      const storagePath = `prescriptions/${rxId}.pdf`;
      const BUCKET      = 'prescriptions';

      console.log('[IssuePrescription] uploading PDF →', { bucket: BUCKET, path: storagePath });

      const { error: upErr } = await supabase.storage
        .from(BUCKET)
        .upload(storagePath, blob, { contentType: 'application/pdf', upsert: false });

      if (upErr) {
        // Storage failure is non-fatal: the DB record still saves and the patient
        // can regenerate the PDF client-side from the DB data.  We log the full
        // error object so it is visible in the browser console for debugging.
        console.error('[IssuePrescription] storage upload failed', {
          bucket:  BUCKET,
          path:    storagePath,
          message: upErr.message,
          error:   upErr,
        });
        toast.warning(
          `PDF backup upload failed (${upErr.message}). The prescription record will still be saved.`,
        );
      } else {
        console.log('[IssuePrescription] PDF uploaded successfully →', storagePath);
      }

      // 4. Insert DB record (runs even if storage upload failed)
      const { error: dbErr } = await supabase
        .from('prescriptions')
        .insert({
          id:              rxId,
          consultation_id: consultation!.id,
          patient_id:      appointment.patient_id,
          provider_id:     appointment.provider_id,
          // legacy single-drug columns (first medication, for list pages)
          drug_name:       firstMed.drug_name,
          strength:        firstMed.strength  ?? null,
          dosage:          firstMed.dosage,
          route:           firstMed.route     ?? null,
          frequency:       firstMed.frequency,
          duration_days:   firstMed.duration_days,
          quantity:        firstMed.quantity  ?? null,
          refills_allowed: firstMed.refills_allowed,
          instructions:    firstMed.instructions ?? null,
          warnings:        firstMed.warnings     ?? null,
          // new columns
          medications:     values.medications,
          signature_image: signatureImage ?? null,
          provider_number: licenseNo,
          pdf_storage_url: upErr ? null : storagePath,
          issued_at:       issuedAt,
          is_valid:        true,
        });
      if (dbErr) throw dbErr;

      setIssued(true);
      toast.success('Prescription issued and sent to patient.');
    } catch (err: any) {
      console.error('Issue prescription error:', err);
      toast.error(err.message ?? 'Failed to issue prescription');
    } finally {
      setSubmitting(false);
    }
  };

  // ── screens ───────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!appointment) {
    return (
      <div className="max-w-lg mx-auto py-20 text-center space-y-4">
        <AlertCircle className="w-10 h-10 text-amber-500 mx-auto" />
        <h2 className="text-xl font-bold">Appointment not found</h2>
        <Button variant="outline" onClick={() => navigate('/provider/dashboard')}>
          <ArrowLeft className="w-4 h-4 mr-2" /> Back to Dashboard
        </Button>
      </div>
    );
  }

  if (issued) {
    const firstName = watched.medications?.[0]?.drug_name;
    return (
      <div className="max-w-lg mx-auto py-20 text-center space-y-6">
        <div className="w-24 h-24 bg-green-100 rounded-full flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-12 h-12 text-green-600" />
        </div>
        <div>
          <h2 className="text-3xl font-bold text-slate-900">Prescription Issued</h2>
          <p className="text-slate-500 mt-2">
            {appointment.patient_profiles?.full_name} can now view and download it from their portal.
          </p>
          {(watched.medications?.length ?? 0) > 1 && (
            <p className="text-sm text-slate-400 mt-1">
              {watched.medications?.length} medications included.
            </p>
          )}
        </div>
        <div className="flex gap-3 justify-center">
          <PDFDownloadLink
            document={<PrescriptionPDF data={previewData as PrescriptionData} />}
            fileName={`rx-${(firstName ?? 'prescription').toLowerCase().replace(/\s+/g, '-')}.pdf`}
          >
            {({ loading: l }) => (
              <Button variant="outline" disabled={l}>
                {l ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Download className="w-4 h-4 mr-2" />}
                Download PDF
              </Button>
            )}
          </PDFDownloadLink>
          <Button onClick={() => navigate('/provider/prescriptions')}>
            View All Prescriptions
          </Button>
        </div>
      </div>
    );
  }

  const patientName = appointment.patient_profiles?.full_name ?? 'Patient';

  return (
    <div className="h-full flex flex-col">

      {/* ── Top bar ── */}
      <div className="flex items-center justify-between mb-6 print:hidden">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => navigate(-1)} className="text-slate-500">
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <FileText className="w-5 h-5 text-primary" />
              Issue Prescription
            </h1>
            <p className="text-sm text-slate-500">
              Patient: <span className="font-semibold text-slate-700">{patientName}</span>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => window.print()}>
            <Printer className="w-4 h-4 mr-2" />
            Print Preview
          </Button>
          <Button
            onClick={handleSubmit(onSubmit)}
            disabled={submitting}
            className="bg-primary hover:bg-primary/90"
          >
            {submitting
              ? <Loader2 className="w-4 h-4 animate-spin mr-2" />
              : <Send className="w-4 h-4 mr-2" />}
            Issue & Send to Patient
          </Button>
        </div>
      </div>

      {/* ── Split layout ── */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-2 gap-6 min-h-0">

        {/* ── LEFT: form ── */}
        <div className="overflow-y-auto space-y-5 print:hidden pr-1">

          {/* ── Medications array ── */}
          {fields.map((field, i) => (
            <Card key={field.id} className="border-slate-200">
              <CardContent className="pt-5 pb-5">

                {/* Card header row */}
                <div className="flex items-center justify-between mb-4 pb-2 border-b border-slate-100">
                  <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                    Medication {i + 1}
                    {fields.length > 1 && (
                      <span className="text-slate-300 font-normal ml-1">of {fields.length}</span>
                    )}
                  </h3>
                  <div className="flex items-center gap-1">
                    {/* Reorder up */}
                    {i > 0 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 text-slate-400"
                        onClick={() => swap(i, i - 1)}
                      >
                        <ChevronUp className="w-3.5 h-3.5" />
                      </Button>
                    )}
                    {/* Reorder down */}
                    {i < fields.length - 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 text-slate-400"
                        onClick={() => swap(i, i + 1)}
                      >
                        <ChevronDown className="w-3.5 h-3.5" />
                      </Button>
                    )}
                    {/* Remove — only when more than 1 */}
                    {fields.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 text-red-400 hover:text-red-600 hover:bg-red-50"
                        onClick={() => remove(i)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">

                  {/* Drug name */}
                  <div className="col-span-2 space-y-1.5">
                    <Label>Drug / Medication Name <Req /></Label>
                    <Input
                      placeholder="e.g. Amoxicillin"
                      {...register(`medications.${i}.drug_name`)}
                    />
                    <FieldError msg={(errors.medications?.[i] as any)?.drug_name?.message} />
                  </div>

                  {/* Strength */}
                  <div className="space-y-1.5">
                    <Label>Strength</Label>
                    <Input placeholder="e.g. 500mg" {...register(`medications.${i}.strength`)} />
                  </div>

                  {/* Quantity */}
                  <div className="space-y-1.5">
                    <Label>Quantity to Dispense</Label>
                    <Input placeholder="e.g. 14 tablets" {...register(`medications.${i}.quantity`)} />
                  </div>

                  {/* Dose */}
                  <div className="space-y-1.5">
                    <Label>Dose <Req /></Label>
                    <Input placeholder="e.g. 1 tablet" {...register(`medications.${i}.dosage`)} />
                    <FieldError msg={(errors.medications?.[i] as any)?.dosage?.message} />
                  </div>

                  {/* Route */}
                  <div className="space-y-1.5">
                    <Label>Route <Req /></Label>
                    <Controller
                      control={control}
                      name={`medications.${i}.route`}
                      render={({ field }) => (
                        <Select value={field.value} onValueChange={field.onChange}>
                          <SelectTrigger>
                            <SelectValue placeholder="Select route" />
                          </SelectTrigger>
                          <SelectContent>
                            {ROUTES.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      )}
                    />
                    <FieldError msg={(errors.medications?.[i] as any)?.route?.message} />
                  </div>

                  {/* Frequency */}
                  <div className="space-y-1.5">
                    <Label>Frequency <Req /></Label>
                    <Controller
                      control={control}
                      name={`medications.${i}.frequency`}
                      render={({ field }) => (
                        <Select value={field.value} onValueChange={field.onChange}>
                          <SelectTrigger>
                            <SelectValue placeholder="Select frequency" />
                          </SelectTrigger>
                          <SelectContent>
                            {FREQUENCIES.map((f) => <SelectItem key={f} value={f}>{f}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      )}
                    />
                    <FieldError msg={(errors.medications?.[i] as any)?.frequency?.message} />
                  </div>

                  {/* Duration */}
                  <div className="space-y-1.5">
                    <Label>Duration (days) <Req /></Label>
                    <Input
                      type="number"
                      min={1}
                      {...register(`medications.${i}.duration_days`, { valueAsNumber: true })}
                    />
                    <FieldError msg={(errors.medications?.[i] as any)?.duration_days?.message} />
                  </div>

                  {/* Refills */}
                  <div className="space-y-1.5">
                    <Label>Refills Allowed</Label>
                    <Input
                      type="number"
                      min={0}
                      {...register(`medications.${i}.refills_allowed`, { valueAsNumber: true })}
                    />
                  </div>

                  {/* Instructions */}
                  <div className="col-span-2 space-y-1.5">
                    <Label>Sig / Instructions</Label>
                    <Textarea
                      rows={2}
                      className="resize-none"
                      placeholder="e.g. Take with food and a full glass of water."
                      {...register(`medications.${i}.instructions`)}
                    />
                  </div>

                  {/* Warnings */}
                  <div className="col-span-2 space-y-1.5">
                    <Label>Warnings / Contraindications</Label>
                    <Textarea
                      rows={2}
                      className="resize-none"
                      placeholder="e.g. Avoid alcohol. May cause drowsiness."
                      {...register(`medications.${i}.warnings`)}
                    />
                  </div>

                </div>
              </CardContent>
            </Card>
          ))}

          {/* ── Add medication button ── */}
          <button
            type="button"
            onClick={() => append({ ...EMPTY_MED })}
            className="w-full flex items-center justify-center gap-2 py-3 border-2 border-dashed border-slate-200 rounded-lg text-sm font-medium text-slate-500 hover:border-primary/40 hover:text-primary hover:bg-primary/5 transition-colors"
          >
            <Plus className="w-4 h-4" />
            Add Another Medication
          </button>

          {/* ── Provider / Signature section ── */}
          <Card className="border-slate-200">
            <CardContent className="pt-5 pb-5">
              <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-4 pb-2 border-b border-slate-100">
                Provider / Signature
              </h3>

              <div className="grid grid-cols-2 gap-4 mb-5">
                <div className="space-y-1.5">
                  <Label>Provider</Label>
                  <Input
                    value={providerProfile?.full_name ?? '—'}
                    readOnly
                    className="bg-slate-50 text-slate-500"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Provider Registration #</Label>
                  <Input
                    placeholder="License / registration number"
                    {...register('provider_number')}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Patient</Label>
                  <Input value={patientName} readOnly className="bg-slate-50 text-slate-500" />
                </div>
                <div className="space-y-1.5">
                  <Label>Date Issued</Label>
                  <Input
                    value={new Date().toLocaleDateString('en-CA', {
                      year: 'numeric', month: 'long', day: 'numeric',
                    })}
                    readOnly
                    className="bg-slate-50 text-slate-500"
                  />
                </div>
              </div>

              {/* Signature pad */}
              <div className="space-y-2">
                <Label>Signature</Label>
                <SignaturePad value={signatureImage} onChange={setSignature} />
              </div>
            </CardContent>
          </Card>

          {/* Mobile submit */}
          <div className="lg:hidden pb-4">
            <Button
              type="button"
              onClick={handleSubmit(onSubmit)}
              className="w-full bg-primary hover:bg-primary/90"
              disabled={submitting}
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Send className="w-4 h-4 mr-2" />}
              Issue & Send to Patient
            </Button>
          </div>
        </div>

        {/* ── RIGHT: live preview ── */}
        <div className="overflow-y-auto">
          <div className="print:hidden flex items-center justify-between mb-3">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
              Live Preview
            </p>
            <span className="text-xs text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">
              Updates as you type
            </span>
          </div>

          <div className="print-area">
            <PrescriptionPreview
              data={previewData}
              signatureImage={signatureImage}
              standalone
            />
          </div>
        </div>
      </div>

      {/* ── Print styles ── */}
      <style>{`
        @media print {
          body > * { display: none !important; }
          .print-area, .print-area * { display: revert !important; }
          body { background: white; }
        }
      `}</style>
    </div>
  );
}

// ─── helpers ──────────────────────────────────────────────────────────────────

function Req() {
  return <span className="text-red-500 ml-0.5">*</span>;
}

function FieldError({ msg }: { msg?: string }) {
  if (!msg) return null;
  return <p className="text-xs text-destructive mt-0.5">{msg}</p>;
}
