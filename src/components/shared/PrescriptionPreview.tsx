/**
 * PrescriptionPreview
 *
 * Pixel-accurate HTML prescription document used in two contexts:
 *   1. Right-panel live preview in IssuePrescription workspace.
 *   2. Patient portal full-screen view / print modal.
 *
 * Supports multi-medication (medications array) and a drawn/uploaded signature image.
 * Falls back to legacy single-drug fields so old records still render correctly.
 */

import { forwardRef } from 'react';
import type { PrescriptionData, MedicationEntry } from './PrescriptionPDF';
import { resolveMedications } from './PrescriptionPDF';

interface Props {
  data: Partial<PrescriptionData> & { id?: string; issued_at?: string };
  /** Adds paper-shadow styling when rendered as a standalone document card */
  standalone?: boolean;
  /** Drawn or uploaded signature data URL */
  signatureImage?: string | null;
}

function fmtDate(iso?: string) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('en-CA', {
      year: 'numeric', month: 'long', day: 'numeric',
    });
  } catch { return iso; }
}

function titleCase(s?: string) {
  if (!s) return '';
  return s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

const PrescriptionPreview = forwardRef<HTMLDivElement, Props>(
  ({ data, standalone = false, signatureImage }, ref) => {
    const rxId        = data.id ? data.id.substring(0, 8).toUpperCase() : 'PREVIEW';
    const issuedDate  = fmtDate(data.issued_at ?? new Date().toISOString());
    const providerType = titleCase(data.provider?.provider_type);
    const provinces   = Array.isArray(data.provider?.province_licensed)
      ? data.provider!.province_licensed.join(', ')
      : (data.provider?.province_licensed ?? '');
    const licenseNo   = data.provider_number ?? data.provider?.license_number ?? '—';

    // Resolve medication list (multi or legacy single)
    const medications: MedicationEntry[] = resolveMedications(data);
    // Effective signature: explicit prop takes priority, then data field
    const sigImage    = signatureImage ?? data.signature_image ?? null;

    return (
      <div
        ref={ref}
        className={`bg-white text-slate-800 text-[13px] leading-relaxed ${
          standalone ? 'p-10 shadow-xl rounded-xl border border-slate-200' : 'p-8'
        }`}
        style={{ fontFamily: 'Georgia, serif' }}
      >
        {/* ── Header ── */}
        <div className="flex justify-between items-start border-b-2 border-slate-900 pb-4 mb-6">
          <div>
            <div className="text-2xl font-black text-slate-900 tracking-tight" style={{ fontFamily: 'Arial, sans-serif' }}>
              OpenCare
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              Telemedicine Platform · Newfoundland and Labrador, Canada
            </div>
          </div>
          <div className="text-right">
            <div className="text-lg font-bold text-slate-900 tracking-wide" style={{ fontFamily: 'Arial, sans-serif' }}>
              OFFICIAL PRESCRIPTION
            </div>
            <div className="text-xs text-slate-500 mt-1">Rx ID: {rxId}</div>
            <div className="text-xs text-slate-500">Issued: {issuedDate}</div>
          </div>
        </div>

        {/* ── Provider / Patient ── */}
        <div className="grid grid-cols-2 gap-6 mb-6">
          <div>
            <SectionTitle>Healthcare Provider</SectionTitle>
            <InfoRow label="Name"       value={data.provider?.full_name} />
            <InfoRow label="Type"       value={providerType} />
            <InfoRow label="License #"  value={licenseNo} />
            <InfoRow label="Province(s)" value={provinces} />
          </div>
          <div>
            <SectionTitle>Patient Details</SectionTitle>
            <InfoRow label="Name"          value={data.patient?.full_name} />
            <InfoRow label="Date of Birth" value={data.patient?.date_of_birth} />
          </div>
        </div>

        {/* ── Medications ── */}
        <div className="space-y-4 mb-4">
          {medications.map((med, i) => (
            <MedicationCard
              key={i}
              med={med}
              index={i}
              total={medications.length}
            />
          ))}
        </div>

        {/* ── Signature ── */}
        <div className="flex justify-between items-end mt-8 pt-5 border-t border-slate-200">
          <div className="w-56">
            {sigImage ? (
              <img
                src={sigImage}
                alt="Provider signature"
                className="max-h-14 max-w-full object-contain mb-2"
              />
            ) : (
              <div className="border-b-2 border-slate-700 mb-2 h-10" />
            )}
            <div className="font-bold text-sm text-slate-900">{data.provider?.full_name ?? '—'}</div>
            <div className="text-xs text-slate-500 mt-0.5">
              {providerType}{licenseNo !== '—' ? ` · License #${licenseNo}` : ''}
            </div>
            <div className="text-xs text-slate-400 mt-0.5">
              Digitally signed via OpenCare Secure Portal
            </div>
          </div>
          <div className="text-right text-xs text-slate-500">
            <div>Date: {issuedDate}</div>
          </div>
        </div>

        {/* ── Footer ── */}
        <div className="mt-6 pt-3 border-t border-slate-200 flex justify-between text-[10px] text-slate-400">
          <span>Issued via OpenCare telemedicine platform · opencare.health/verify/{rxId}</span>
          <span>© {new Date().getFullYear()} OpenCare Health · NL, Canada</span>
        </div>
      </div>
    );
  },
);

PrescriptionPreview.displayName = 'PrescriptionPreview';
export default PrescriptionPreview;

// ─── sub-components ───────────────────────────────────────────────────────────

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <div className="text-[9px] font-bold text-slate-400 uppercase tracking-[0.12em] border-b border-slate-200 pb-1 mb-3">
      {children}
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value?: string }) {
  return (
    <div className="flex gap-2 mb-1.5">
      <span className="text-xs text-slate-500 w-20 shrink-0">{label}:</span>
      <span className="text-xs font-semibold text-slate-800">{value ?? '—'}</span>
    </div>
  );
}

function RxCell({ label, value }: { label: string; value?: string | number }) {
  const display = value !== undefined && value !== '' ? String(value) : null;
  return (
    <div>
      <div className="text-[9px] text-slate-400 uppercase tracking-wide mb-0.5">{label}</div>
      <div className="text-sm font-bold text-slate-800">
        {display ?? <span className="text-slate-300 font-normal">—</span>}
      </div>
    </div>
  );
}

function MedicationCard({
  med,
  index,
  total,
}: {
  med: MedicationEntry;
  index: number;
  total: number;
}) {
  const durationLabel = med.duration_days
    ? `${med.duration_days} ${med.duration_days === 1 ? 'day' : 'days'}`
    : undefined;

  return (
    <div className="bg-slate-50 border border-slate-200 rounded-lg p-5">
      {/* Section label */}
      <div className="text-[9px] font-bold text-slate-400 uppercase tracking-[0.12em] border-b border-slate-200 pb-1 mb-4">
        {total > 1 ? `Medication ${index + 1} of ${total}` : 'Medication'}
      </div>

      {/* Drug name + strength */}
      <div
        className="text-xl font-black text-slate-900 mb-4"
        style={{ fontFamily: 'Arial, sans-serif' }}
      >
        {med.drug_name || <span className="text-slate-300 italic font-normal">Drug name</span>}
        {med.strength && (
          <span className="text-slate-600 font-semibold"> {med.strength}</span>
        )}
      </div>

      {/* Detail grid */}
      <div className="grid grid-cols-3 gap-x-4 gap-y-3 mb-4">
        <RxCell label="Dose"      value={med.dosage} />
        <RxCell label="Route"     value={med.route} />
        <RxCell label="Frequency" value={med.frequency} />
        <RxCell label="Duration"  value={durationLabel} />
        <RxCell label="Quantity"  value={med.quantity} />
        <RxCell label="Refills"   value={med.refills_allowed} />
      </div>

      {/* Instructions */}
      {med.instructions && (
        <div className="bg-blue-50 border-l-4 border-blue-400 rounded-r p-3 mb-2">
          <div className="text-[9px] font-bold text-blue-600 uppercase tracking-wide mb-1">
            Sig / Instructions
          </div>
          <div className="text-sm text-blue-900">{med.instructions}</div>
        </div>
      )}

      {/* Warnings */}
      {med.warnings && (
        <div className="bg-orange-50 border-l-4 border-orange-400 rounded-r p-3">
          <div className="text-[9px] font-bold text-orange-600 uppercase tracking-wide mb-1">
            Warnings / Contraindications
          </div>
          <div className="text-sm text-orange-900">{med.warnings}</div>
        </div>
      )}
    </div>
  );
}
