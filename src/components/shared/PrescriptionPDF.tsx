import { Document, Page, Text, View, StyleSheet, Image } from '@react-pdf/renderer';
import { format } from 'date-fns';

// ─── shared types (imported by IssuePrescription + PrescriptionPreview) ───────

export interface MedicationEntry {
  drug_name: string;
  strength?: string;
  dosage: string;
  route?: string;
  frequency: string;
  duration_days: number;
  quantity?: string;
  refills_allowed: number;
  instructions?: string;
  warnings?: string;
}

export interface PrescriptionData {
  id: string;
  issued_at: string;
  // ── multi-medication (new workspace) ──
  medications?: MedicationEntry[];
  // ── legacy single-drug (PrescriptionWriter modal + old records) ──
  drug_name?: string;
  strength?: string;
  dosage?: string;
  route?: string;
  frequency?: string;
  duration_days?: number;
  quantity?: string;
  refills_allowed?: number;
  instructions?: string;
  warnings?: string;
  // ── provider / patient ──
  provider_number?: string;
  signature_image?: string;         // base64 PNG data URL
  provider: {
    full_name: string;
    provider_type: string;
    license_number: string;
    province_licensed: string[];
  };
  patient: {
    full_name: string;
    date_of_birth: string;
  };
}

// ─── helper: resolve medications list (handles both old and new format) ───────

export function resolveMedications(data: Partial<PrescriptionData>): MedicationEntry[] {
  if (data.medications && data.medications.length > 0) return data.medications;
  // fall back to legacy single-drug fields
  return [{
    drug_name:       data.drug_name       ?? '',
    strength:        data.strength,
    dosage:          data.dosage          ?? '',
    route:           data.route,
    frequency:       data.frequency       ?? '',
    duration_days:   data.duration_days   ?? 0,
    quantity:        data.quantity,
    refills_allowed: data.refills_allowed ?? 0,
    instructions:    data.instructions,
    warnings:        data.warnings,
  }];
}

// ─── styles ────────────────────────────────────────────────────────────────────

const S = StyleSheet.create({
  page: {
    padding: 44,
    fontFamily: 'Helvetica',
    fontSize: 10,
    color: '#334155',
    backgroundColor: '#ffffff',
  },

  // header
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    borderBottomWidth: 2,
    borderBottomColor: '#0f172a',
    paddingBottom: 16,
    marginBottom: 24,
  },
  logo:     { fontSize: 22, fontFamily: 'Helvetica-Bold', color: '#0f172a' },
  logoSub:  { fontSize: 9, color: '#64748b', marginTop: 2 },
  rxTitle:  { fontSize: 16, fontFamily: 'Helvetica-Bold', color: '#0f172a', textAlign: 'right' },
  rxMeta:   { fontSize: 9, color: '#64748b', marginTop: 3, textAlign: 'right' },

  // two-column info
  infoGrid: { flexDirection: 'row', gap: 20, marginBottom: 20 },
  infoCol:  { flex: 1 },
  secTitle: {
    fontSize: 8,
    fontFamily: 'Helvetica-Bold',
    color: '#94a3b8',
    textTransform: 'uppercase',
    letterSpacing: 1.2,
    marginBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    paddingBottom: 4,
  },
  row:   { flexDirection: 'row', marginBottom: 5 },
  label: { width: 90, color: '#64748b', fontSize: 9 },
  value: { flex: 1, fontFamily: 'Helvetica-Bold', fontSize: 9 },

  // medication box
  rxBox: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 6,
    padding: 14,
    marginBottom: 12,
  },
  rxNum: {
    fontSize: 8,
    fontFamily: 'Helvetica-Bold',
    color: '#94a3b8',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    paddingBottom: 4,
  },
  drugName: {
    fontSize: 14,
    fontFamily: 'Helvetica-Bold',
    color: '#0f172a',
    marginBottom: 10,
  },
  rxGrid:       { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  rxCell:       { width: '30%' },
  rxCellLabel:  { fontSize: 8, color: '#64748b', marginBottom: 2 },
  rxCellValue:  { fontFamily: 'Helvetica-Bold', fontSize: 9 },

  sigBox: {
    backgroundColor: '#eff6ff',
    borderLeftWidth: 3,
    borderLeftColor: '#3b82f6',
    padding: 8,
    borderRadius: 3,
    marginTop: 8,
  },
  sigBoxLabel: { fontSize: 8, fontFamily: 'Helvetica-Bold', color: '#1d4ed8', marginBottom: 3 },
  sigBoxText:  { fontSize: 9, color: '#1e3a8a' },

  warnBox: {
    backgroundColor: '#fff7ed',
    borderLeftWidth: 3,
    borderLeftColor: '#f97316',
    padding: 8,
    borderRadius: 3,
    marginTop: 6,
  },
  warnLabel: { fontSize: 8, fontFamily: 'Helvetica-Bold', color: '#c2410c', marginBottom: 3 },
  warnText:  { fontSize: 9, color: '#7c2d12' },

  // signature section
  sigSection: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    marginTop: 24,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
  },
  sigBlock:    { width: 220 },
  sigLine:     { borderBottomWidth: 1, borderBottomColor: '#334155', marginBottom: 6, paddingBottom: 4 },
  sigImage:    { height: 48, width: 200, objectFit: 'contain', marginBottom: 6 },
  sigName:     { fontFamily: 'Helvetica-Bold', fontSize: 10 },
  sigSub:      { fontSize: 8, color: '#64748b', marginTop: 2 },

  // footer
  footer: {
    position: 'absolute',
    bottom: 28, left: 44, right: 44,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    paddingTop: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  footerText: { fontSize: 7, color: '#94a3b8' },
});

// ─── component ─────────────────────────────────────────────────────────────────

interface Props { data: PrescriptionData; }

export default function PrescriptionPDF({ data }: Props) {
  const issuedDate = (() => {
    try { return format(new Date(data.issued_at), 'MMMM dd, yyyy'); }
    catch { return data.issued_at; }
  })();

  const providerType = (data.provider.provider_type ?? '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());

  const provinces = Array.isArray(data.provider.province_licensed)
    ? data.provider.province_licensed.join(', ')
    : (data.provider.province_licensed ?? '');

  const licenseNo  = data.provider_number ?? data.provider.license_number;
  const rxId       = data.id.substring(0, 8).toUpperCase();
  const medications = resolveMedications(data);

  return (
    <Document>
      <Page size="A4" style={S.page}>

        {/* ── Header ── */}
        <View style={S.header}>
          <View>
            <Text style={S.logo}>OpenCare</Text>
            <Text style={S.logoSub}>Telemedicine Platform · Newfoundland and Labrador, Canada</Text>
          </View>
          <View>
            <Text style={S.rxTitle}>OFFICIAL PRESCRIPTION</Text>
            <Text style={S.rxMeta}>Rx ID: {rxId}</Text>
            <Text style={S.rxMeta}>Issued: {issuedDate}</Text>
          </View>
        </View>

        {/* ── Provider / Patient ── */}
        <View style={S.infoGrid}>
          <View style={S.infoCol}>
            <Text style={S.secTitle}>Healthcare Provider</Text>
            <View style={S.row}><Text style={S.label}>Name:</Text>      <Text style={S.value}>{data.provider.full_name}</Text></View>
            <View style={S.row}><Text style={S.label}>Type:</Text>      <Text style={S.value}>{providerType}</Text></View>
            <View style={S.row}><Text style={S.label}>License #:</Text> <Text style={S.value}>{licenseNo}</Text></View>
            <View style={S.row}><Text style={S.label}>Province(s):</Text><Text style={S.value}>{provinces}</Text></View>
          </View>
          <View style={S.infoCol}>
            <Text style={S.secTitle}>Patient Details</Text>
            <View style={S.row}><Text style={S.label}>Name:</Text>         <Text style={S.value}>{data.patient.full_name}</Text></View>
            <View style={S.row}><Text style={S.label}>Date of Birth:</Text><Text style={S.value}>{data.patient.date_of_birth}</Text></View>
          </View>
        </View>

        {/* ── Medications ── */}
        {medications.map((med, i) => (
          <View key={i} style={S.rxBox}>
            <Text style={S.rxNum}>
              {medications.length > 1 ? `Medication ${i + 1} of ${medications.length}` : 'Medication'}
            </Text>

            <Text style={S.drugName}>
              {med.drug_name}{med.strength ? ` ${med.strength}` : ''}
            </Text>

            <View style={S.rxGrid}>
              <View style={S.rxCell}><Text style={S.rxCellLabel}>Dose</Text><Text style={S.rxCellValue}>{med.dosage}</Text></View>
              {med.route     && <View style={S.rxCell}><Text style={S.rxCellLabel}>Route</Text><Text style={S.rxCellValue}>{med.route}</Text></View>}
              <View style={S.rxCell}><Text style={S.rxCellLabel}>Frequency</Text><Text style={S.rxCellValue}>{med.frequency}</Text></View>
              <View style={S.rxCell}><Text style={S.rxCellLabel}>Duration</Text><Text style={S.rxCellValue}>{med.duration_days} {med.duration_days === 1 ? 'day' : 'days'}</Text></View>
              {med.quantity  && <View style={S.rxCell}><Text style={S.rxCellLabel}>Quantity</Text><Text style={S.rxCellValue}>{med.quantity}</Text></View>}
              <View style={S.rxCell}><Text style={S.rxCellLabel}>Refills</Text><Text style={S.rxCellValue}>{med.refills_allowed}</Text></View>
            </View>

            {med.instructions && (
              <View style={S.sigBox}>
                <Text style={S.sigBoxLabel}>Sig / Instructions</Text>
                <Text style={S.sigBoxText}>{med.instructions}</Text>
              </View>
            )}

            {med.warnings && (
              <View style={S.warnBox}>
                <Text style={S.warnLabel}>Warnings / Contraindications</Text>
                <Text style={S.warnText}>{med.warnings}</Text>
              </View>
            )}
          </View>
        ))}

        {/* ── Signature ── */}
        <View style={S.sigSection}>
          <View style={S.sigBlock}>
            {data.signature_image ? (
              <Image src={data.signature_image} style={S.sigImage} />
            ) : (
              <View style={S.sigLine} />
            )}
            <Text style={S.sigName}>{data.provider.full_name}</Text>
            <Text style={S.sigSub}>{providerType} · License #{licenseNo}</Text>
            <Text style={S.sigSub}>Digitally signed via OpenCare Secure Portal</Text>
          </View>
          <View>
            <Text style={{ fontSize: 9, color: '#64748b' }}>Date: {issuedDate}</Text>
          </View>
        </View>

        {/* ── Footer ── */}
        <View style={S.footer}>
          <Text style={S.footerText}>Issued via OpenCare telemedicine platform · opencare.health/verify/{rxId}</Text>
          <Text style={S.footerText}>© {new Date().getFullYear()} OpenCare Health · NL, Canada</Text>
        </View>

      </Page>
    </Document>
  );
}
