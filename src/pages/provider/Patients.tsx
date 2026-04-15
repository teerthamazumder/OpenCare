import { useState, useEffect } from 'react';
import { supabase } from '@/src/lib/supabase';
import { useAuth } from '@/src/lib/auth-context';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Search,
  Calendar,
  Clock,
  Video,
  Mic,
  MessageSquare,
  Loader2,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';

const STATUS_BADGE: Record<string, string> = {
  pending:     'bg-yellow-100 text-yellow-700',
  accepted:    'bg-blue-100 text-blue-700',
  confirmed:   'bg-blue-100 text-blue-700',
  in_progress: 'bg-purple-100 text-purple-700',
  completed:   'bg-green-100 text-green-700',
  cancelled:   'bg-slate-100 text-slate-500',
  on_hold:     'bg-amber-100 text-amber-700',
  rejected:    'bg-red-100 text-red-600',
};

const CONSULT_ICON: Record<string, React.ReactNode> = {
  video: <Video className="w-3.5 h-3.5" />,
  voice: <Mic   className="w-3.5 h-3.5" />,
  text:  <MessageSquare className="w-3.5 h-3.5" />,
};

type PatientRow = {
  id: string;
  full_name: string;
  date_of_birth: string | null;
  appointmentCount: number;
  lastSeen: string | null;
};

export default function ProviderPatients() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [providerProfileId, setProviderProfileId] = useState<string | null>(null);
  const [patients, setPatients] = useState<PatientRow[]>([]);
  const [searchTerm, setSearchTerm] = useState('');

  // ── history modal ─────────────────────────────────────────────────────────
  const [historyPatient, setHistoryPatient] = useState<PatientRow | null>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  useEffect(() => {
    if (user) fetchPatients();
  }, [user]);

  const fetchPatients = async () => {
    setLoading(true);
    try {
      // 1. Resolve this provider's profile ID
      const { data: profile, error: profileError } = await supabase
        .from('provider_profiles')
        .select('id')
        .eq('user_id', user!.id)
        .maybeSingle();

      if (profileError) throw profileError;
      if (!profile) { setPatients([]); return; }
      setProviderProfileId(profile.id);

      // 2. Pull all appointments for this provider, joined with patient_profiles.
      //    Uses the same join that works on the provider dashboard.
      const { data: appts, error: apptsError } = await supabase
        .from('appointments')
        .select('patient_id, scheduled_at, status, patient_profiles(id, full_name, date_of_birth)')
        .eq('provider_id', profile.id)
        .not('status', 'in', '("cancelled","rejected")')
        .order('scheduled_at', { ascending: false });

      if (apptsError) throw apptsError;

      // 3. Deduplicate by patient_id and aggregate stats
      const map = new Map<
        string,
        { id: string; full_name: string; date_of_birth: string | null; appointmentCount: number; lastSeen: string | null }
      >();

      for (const appt of appts ?? []) {
        const pid = appt.patient_id as string;
        const pp = appt.patient_profiles as { id: string; full_name: string; date_of_birth: string } | null;

        if (!pp) continue; // patient_profiles blocked by RLS — skip silently

        if (map.has(pid)) {
          const entry = map.get(pid)!;
          entry.appointmentCount += 1;
          // appts are ordered desc so first encounter = most recent
        } else {
          map.set(pid, {
            id: pp.id,
            full_name: pp.full_name,
            date_of_birth: pp.date_of_birth ?? null,
            appointmentCount: 1,
            lastSeen: appt.scheduled_at as string,
          });
        }
      }

      setPatients(Array.from(map.values()));
    } catch (error: any) {
      console.error('fetchPatients error:', error);
      toast.error('Failed to fetch patients');
    } finally {
      setLoading(false);
    }
  };

  const openHistory = async (patient: PatientRow) => {
    setHistoryPatient(patient);
    setHistory([]);
    setHistoryLoading(true);
    try {
      console.log('[PatientHistory] querying appointments', {
        patient_id: patient.id,
        provider_id: providerProfileId,
      });
      const { data, error } = await supabase
        .from('appointments')
        .select('id, scheduled_at, status, consultation_type, appointment_type, cancellation_reason, provider_reason')
        .eq('patient_id', patient.id)
        .eq('provider_id', providerProfileId!)
        .order('scheduled_at', { ascending: false });

      console.log('[PatientHistory] result →', { count: data?.length, data, error });
      if (error) throw error;
      setHistory(data ?? []);
    } catch (err: any) {
      console.error('[PatientHistory] fetch error:', err);
      toast.error('Failed to load appointment history.');
    } finally {
      setHistoryLoading(false);
    }
  };

  const filteredPatients = patients.filter((p) =>
    p.full_name.toLowerCase().includes(searchTerm.toLowerCase()),
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">My Patients</h1>
          <p className="text-slate-500">
            {patients.length > 0
              ? `${patients.length} patient${patients.length !== 1 ? 's' : ''} from your appointments.`
              : 'Patients will appear here once you have accepted appointments.'}
          </p>
        </div>
        {patients.length > 0 && (
          <div className="relative w-full md:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <Input
              placeholder="Search patients..."
              className="pl-10"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        )}
      </div>

      {patients.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 bg-white rounded-2xl border border-dashed border-slate-300 text-center gap-4">
          <div className="w-16 h-16 bg-slate-100 rounded-full flex items-center justify-center">
            <Users className="w-8 h-8 text-slate-400" />
          </div>
          <div>
            <p className="font-semibold text-slate-700">No patients yet</p>
            <p className="text-slate-500 text-sm mt-1">
              Accept booking requests to start building your patient list.
            </p>
          </div>
        </div>
      ) : filteredPatients.length === 0 ? (
        <div className="py-12 text-center text-slate-500">
          No patients match your search.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredPatients.map((patient) => {
            const age = patient.date_of_birth
              ? new Date().getFullYear() - new Date(patient.date_of_birth).getFullYear()
              : null;

            return (
              <Card key={patient.id} className="hover:shadow-md transition-shadow border-slate-200">
                <CardContent className="p-6">
                  <div className="flex items-start gap-4 mb-5">
                    <div className="w-12 h-12 bg-primary/10 rounded-full flex items-center justify-center text-primary font-bold text-lg shrink-0">
                      {patient.full_name.charAt(0)}
                    </div>
                    <div>
                      <h3 className="font-bold text-lg leading-tight">{patient.full_name}</h3>
                      {age !== null && (
                        <p className="text-sm text-slate-500">{age} years old</p>
                      )}
                    </div>
                  </div>

                  <div className="space-y-2 py-4 border-y border-slate-100 text-sm text-slate-600">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-2">
                        <Calendar className="w-4 h-4 text-slate-400" />
                        Last seen
                      </span>
                      <span className="font-medium text-slate-800">
                        {patient.lastSeen
                          ? new Date(patient.lastSeen).toLocaleDateString('en-CA', {
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric',
                            })
                          : '—'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Appointments</span>
                      <Badge variant="secondary">{patient.appointmentCount}</Badge>
                    </div>
                  </div>

                  <div className="mt-4">
                    <Button
                      variant="outline"
                      className="w-full text-sm"
                      onClick={() => openHistory(patient)}
                    >
                      <Calendar className="w-4 h-4 mr-2" />
                      View Appointment History
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* ── Appointment History Modal ── */}
      <Dialog
        open={!!historyPatient}
        onOpenChange={(open) => { if (!open) setHistoryPatient(null); }}
      >
        <DialogContent className="sm:max-w-[560px]">
          <DialogHeader>
            <DialogTitle>
              Appointment History — {historyPatient?.full_name}
            </DialogTitle>
          </DialogHeader>

          {historyLoading ? (
            <div className="flex items-center justify-center py-10">
              <Loader2 className="w-6 h-6 animate-spin text-primary" />
            </div>
          ) : history.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              No appointments found with this patient.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto -mx-4 px-4">
              {history.map((appt) => {
                const d = new Date(appt.scheduled_at);
                return (
                  <div key={appt.id} className="py-3 flex items-start gap-3">
                    {/* Date block */}
                    <div className="w-12 text-center shrink-0">
                      <p className="text-xs font-semibold text-slate-400 uppercase">
                        {d.toLocaleDateString('en-CA', { month: 'short' })}
                      </p>
                      <p className="text-xl font-bold text-slate-800 leading-none">
                        {d.getDate()}
                      </p>
                      <p className="text-xs text-slate-400">{d.getFullYear()}</p>
                    </div>

                    {/* Details */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold capitalize ${
                            STATUS_BADGE[appt.status] ?? 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {appt.status.replace('_', ' ')}
                        </span>
                        <span className="flex items-center gap-1 text-xs text-slate-500 capitalize">
                          {CONSULT_ICON[appt.consultation_type]}
                          {appt.consultation_type}
                        </span>
                        <span className="text-xs text-slate-400 capitalize">
                          {appt.appointment_type}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-1 flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {d.toLocaleTimeString('en-CA', { hour: '2-digit', minute: '2-digit' })}
                      </p>
                      {appt.cancellation_reason && (
                        <p className="text-xs text-slate-400 mt-0.5 italic">
                          {appt.cancellation_reason}
                        </p>
                      )}
                      {appt.provider_reason && (
                        <p className="text-xs text-slate-400 mt-0.5 italic">
                          Note: {appt.provider_reason}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <DialogFooter showCloseButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
