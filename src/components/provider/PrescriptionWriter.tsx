import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { supabase } from '@/src/lib/supabase';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogFooter,
  DialogDescription
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { Loader2, FileText, Send, CheckCircle2 } from 'lucide-react';
import { pdf } from '@react-pdf/renderer';
import PrescriptionPDF from '@/src/components/shared/PrescriptionPDF';

const prescriptionSchema = z.object({
  drug_name: z.string().min(2, 'Drug name is required'),
  dosage: z.string().min(1, 'Dosage is required'),
  frequency: z.string().min(1, 'Frequency is required'),
  duration_days: z.number().min(1),
  refills_allowed: z.number().min(0),
  instructions: z.string().optional(),
});

type PrescriptionValues = z.infer<typeof prescriptionSchema>;

interface PrescriptionWriterProps {
  isOpen: boolean;
  onClose: () => void;
  appointment: any;
}

export default function PrescriptionWriter({ isOpen, onClose, appointment }: PrescriptionWriterProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
    reset
  } = useForm<PrescriptionValues>({
    resolver: zodResolver(prescriptionSchema) as any,
    defaultValues: {
      drug_name: '',
      dosage: '',
      frequency: '',
      duration_days: 7,
      refills_allowed: 0,
      instructions: '',
    }
  });

  const onSubmit = async (values: PrescriptionValues) => {
    setIsLoading(true);
    try {
      // 1. Get Consultation ID (or create if not exists)
      let { data: consultation, error: consError } = await supabase
        .from('consultations')
        .select('id')
        .eq('appointment_id', appointment.id)
        .single();

      if (consError) {
        const { data: newCons, error: createError } = await supabase
          .from('consultations')
          .insert({ appointment_id: appointment.id })
          .select()
          .single();
        if (createError) throw createError;
        consultation = newCons;
      }

      // 2. Generate PDF
      const pdfData = {
        ...values,
        provider: appointment.provider_profiles,
        patient: appointment.patient_profiles,
        issued_at: new Date().toISOString(),
        id: crypto.randomUUID(),
      };

      const blob = await pdf(<PrescriptionPDF data={pdfData} />).toBlob();
      const fileName = `prescriptions/${pdfData.id}.pdf`;

      // 3. Upload PDF to Storage (non-fatal — DB record saves even if this fails)
      const BUCKET = 'prescriptions';
      console.log('[PrescriptionWriter] uploading PDF →', { bucket: BUCKET, path: fileName });

      const { error: uploadError } = await supabase.storage
        .from(BUCKET)
        .upload(fileName, blob, { contentType: 'application/pdf', upsert: false });

      if (uploadError) {
        console.error('[PrescriptionWriter] storage upload failed', {
          bucket:  BUCKET,
          path:    fileName,
          message: uploadError.message,
          error:   uploadError,
        });
      } else {
        console.log('[PrescriptionWriter] PDF uploaded successfully →', fileName);
      }

      // 4. Save to Database (always runs)
      const { error: dbError } = await supabase
        .from('prescriptions')
        .insert({
          consultation_id: consultation.id,
          patient_id: appointment.patient_id,
          provider_id: appointment.provider_id,
          ...values,
          pdf_storage_url: uploadError ? null : fileName,
          is_valid: true,
        });

      if (dbError) throw dbError;

      setIsSuccess(true);
      toast.success('Prescription issued successfully!');
      setTimeout(() => {
        setIsSuccess(false);
        reset();
        onClose();
      }, 2000);
    } catch (error: any) {
      toast.error(error.message || 'Failed to issue prescription');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[600px]">
        <DialogHeader>
          <DialogTitle>Issue Digital Prescription</DialogTitle>
          <DialogDescription>
            Enter medication details for {appointment?.patient_profiles?.full_name}.
          </DialogDescription>
        </DialogHeader>

        {isSuccess ? (
          <div className="py-12 flex flex-col items-center text-center space-y-4">
            <div className="w-20 h-20 bg-green-100 rounded-full flex items-center justify-center">
              <CheckCircle2 className="w-10 h-10 text-green-600" />
            </div>
            <h3 className="text-2xl font-bold">Prescription Issued</h3>
            <p className="text-slate-500">The patient can now download the PDF from their dashboard.</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-6 py-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2 col-span-2">
                <Label htmlFor="drug_name">Drug Name</Label>
                <Input id="drug_name" {...register('drug_name')} placeholder="e.g. Amoxicillin" />
                {errors.drug_name && <p className="text-xs text-destructive">{errors.drug_name.message}</p>}
              </div>
              <div className="space-y-2">
                <Label htmlFor="dosage">Dosage</Label>
                <Input id="dosage" {...register('dosage')} placeholder="e.g. 500mg" />
                {errors.dosage && <p className="text-xs text-destructive">{errors.dosage.message}</p>}
              </div>
              <div className="space-y-2">
                <Label htmlFor="frequency">Frequency</Label>
                <Input id="frequency" {...register('frequency')} placeholder="e.g. Twice daily" />
                {errors.frequency && <p className="text-xs text-destructive">{errors.frequency.message}</p>}
              </div>
              <div className="space-y-2">
                <Label htmlFor="duration_days">Duration (Days)</Label>
                <Input id="duration_days" type="number" {...register('duration_days', { valueAsNumber: true })} />
                {errors.duration_days && <p className="text-xs text-destructive">{errors.duration_days.message}</p>}
              </div>
              <div className="space-y-2">
                <Label htmlFor="refills_allowed">Refills Allowed</Label>
                <Input id="refills_allowed" type="number" {...register('refills_allowed', { valueAsNumber: true })} />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="instructions">Special Instructions</Label>
              <Textarea id="instructions" {...register('instructions')} placeholder="e.g. Take with food" />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
              <Button type="submit" disabled={isLoading}>
                {isLoading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Send className="w-4 h-4 mr-2" />}
                Issue Prescription
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
