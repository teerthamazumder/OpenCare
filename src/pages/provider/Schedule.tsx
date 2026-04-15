import { useState, useEffect } from 'react';
import { supabase } from '@/src/lib/supabase';
import { useAuth } from '@/src/lib/auth-context';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  Calendar,
  Clock,
  Video,
  Phone,
  MessageSquare,
  User,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Edit2,
  Save,
  X,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { Link } from 'react-router-dom';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

interface AvailabilitySlot {
  id?: string;
  provider_id?: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  is_active: boolean;
}

const STATUS_CONFIG: Record<string, { label: string; badge: string; bar: string }> = {
  pending:     { label: 'Pending',     badge: 'bg-yellow-100 text-yellow-800', bar: 'bg-yellow-400' },
  accepted:    { label: 'Accepted',    badge: 'bg-blue-100 text-blue-800',     bar: 'bg-blue-500' },
  confirmed:   { label: 'Confirmed',   badge: 'bg-blue-100 text-blue-800',     bar: 'bg-blue-500' },
  in_progress: { label: 'In Progress', badge: 'bg-green-100 text-green-800',   bar: 'bg-green-500' },
  completed:   { label: 'Completed',   badge: 'bg-slate-100 text-slate-600',   bar: 'bg-slate-400' },
  cancelled:   { label: 'Cancelled',   badge: 'bg-red-100 text-red-700',       bar: 'bg-red-400' },
  rejected:    { label: 'Rejected',    badge: 'bg-red-100 text-red-700',       bar: 'bg-red-400' },
  on_hold:     { label: 'On Hold',     badge: 'bg-orange-100 text-orange-800', bar: 'bg-orange-400' },
};

function getWeekDays(date: Date): Date[] {
  const start = new Date(date);
  const dow = start.getDay();
  const diff = start.getDate() - dow + (dow === 0 ? -6 : 1); // Monday first
  start.setDate(diff);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    return d;
  });
}

function ConsultationIcon({ type }: { type: string }) {
  if (type === 'video') return <Video className="w-3.5 h-3.5" />;
  if (type === 'voice') return <Phone className="w-3.5 h-3.5" />;
  return <MessageSquare className="w-3.5 h-3.5" />;
}

function Toggle({
  checked,
  onChange,
  disabled,
}: {
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onChange}
      disabled={disabled}
      className={`relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50 disabled:cursor-not-allowed ${
        checked ? 'bg-primary' : 'bg-slate-200'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  );
}

export default function ProviderSchedule() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [appointments, setAppointments] = useState<any[]>([]);
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [providerProfile, setProviderProfile] = useState<any>(null);
  const [availability, setAvailability] = useState<AvailabilitySlot[]>([]);
  const [editingAvailability, setEditingAvailability] = useState(false);
  const [localAvailability, setLocalAvailability] = useState<AvailabilitySlot[]>([]);
  const [saving, setSaving] = useState(false);
  // Availability toggles — own state so they work even if providerProfile shape changes
  const [liveNow, setLiveNow] = useState(false);
  const [acceptingScheduled, setAcceptingScheduled] = useState(true);
  const [savingLive, setSavingLive] = useState(false);
  const [savingScheduled, setSavingScheduled] = useState(false);

  // ── Initial load ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    const load = async () => {
      setLoading(true);
      try {
        // Fetch base profile — deliberately omit accepting_scheduled_bookings here
        // because the column may not exist yet (migration pending). We fetch it
        // separately below with a graceful fallback so the page still loads.
        const { data: profile, error: profileError } = await supabase
          .from('provider_profiles')
          .select('id, is_available_urgently')
          .eq('user_id', user.id)
          .maybeSingle();

        if (cancelled) return;
        if (profileError) {
          console.error('[Schedule] provider_profiles fetch error:', profileError);
          throw profileError;
        }
        if (!profile) {
          console.warn('[Schedule] no provider_profiles row for user', user.id);
          return;
        }

        setProviderProfile(profile);
        // Seed toggle state from DB values
        setLiveNow(!!profile.is_available_urgently);

        // Fetch accepting_scheduled_bookings separately — column may not exist yet
        const { data: schedData } = await supabase
          .from('provider_profiles')
          .select('accepting_scheduled_bookings')
          .eq('id', profile.id)
          .maybeSingle();
        if (schedData && schedData.accepting_scheduled_bookings !== undefined) {
          setAcceptingScheduled(schedData.accepting_scheduled_bookings !== false);
        }
        // If the column doesn't exist yet the query returns null/undefined — default stays true

        const [aptsRes, availRes] = await Promise.all([
          supabase
            .from('appointments')
            .select('*, patient_profiles(full_name, date_of_birth)')
            .eq('provider_id', profile.id)
            .order('scheduled_at', { ascending: true }),
          supabase
            .from('provider_availability')
            .select('*')
            .eq('provider_id', profile.id),
        ]);

        if (cancelled) return;
        if (aptsRes.error) throw aptsRes.error;
        setAppointments(aptsRes.data || []);
        // availRes may 403 if RLS migration hasn't been run — handle gracefully
        setAvailability(availRes.data || []);
      } catch {
        if (!cancelled) toast.error('Failed to load schedule');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    load();
    return () => { cancelled = true; };
  }, [user?.id]);

  // ── Real-time appointment updates ─────────────────────────────────────────
  useEffect(() => {
    if (!providerProfile?.id) return;

    const channel = supabase
      .channel(`schedule_${providerProfile.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'appointments', filter: `provider_id=eq.${providerProfile.id}` },
        async () => {
          const { data } = await supabase
            .from('appointments')
            .select('*, patient_profiles(full_name, date_of_birth)')
            .eq('provider_id', providerProfile.id)
            .order('scheduled_at', { ascending: true });
          if (data) setAppointments(data);
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [providerProfile?.id]);

  // ── "Go Live" toggle — available for immediate consultation right now ────────
  const toggleLiveNow = async () => {
    // Log fires immediately on click, before any guard, to confirm handler fires
    console.log('[Schedule] live_now clicked — providerProfile:', providerProfile?.id, '| current liveNow:', liveNow);
    if (!providerProfile?.id || savingLive) {
      console.warn('[Schedule] live_now toggle blocked — no profile or already saving');
      return;
    }
    const newVal = !liveNow;
    console.log('[Schedule] live_now toggled →', newVal);

    // Optimistic: update UI immediately
    setLiveNow(newVal);
    setSavingLive(true);

    const { error } = await supabase
      .from('provider_profiles')
      .update({ is_available_urgently: newVal })
      .eq('id', providerProfile.id);

    setSavingLive(false);

    if (error) {
      console.error('[Schedule] live_now DB update failed →', error.message, error);
      setLiveNow(!newVal); // revert
      toast.error(`Failed to update live status: ${error.message}`);
    } else {
      console.log('[Schedule] live_now saved to DB →', newVal);
      toast.success(newVal
        ? 'You are now live — patients can request immediate consultations'
        : 'You are no longer shown as available now');
    }
  };

  // ── Scheduled bookings toggle — accept future appointments ────────────────
  const toggleScheduledBookings = async () => {
    // Log fires immediately on click, before any guard
    console.log('[Schedule] accepting_scheduled clicked — providerProfile:', providerProfile?.id, '| current:', acceptingScheduled);
    if (!providerProfile?.id || savingScheduled) {
      console.warn('[Schedule] accepting_scheduled toggle blocked — no profile or already saving');
      return;
    }
    const newVal = !acceptingScheduled;
    console.log('[Schedule] accepting_scheduled toggled →', newVal);

    // Optimistic: update UI immediately
    setAcceptingScheduled(newVal);
    setSavingScheduled(true);

    const { error } = await supabase
      .from('provider_profiles')
      .update({ accepting_scheduled_bookings: newVal })
      .eq('id', providerProfile.id);

    setSavingScheduled(false);

    if (error) {
      console.error('[Schedule] accepting_scheduled DB update failed →', error.message, error);
      setAcceptingScheduled(!newVal); // revert
      // If this errors with "column not found", the migration hasn't been run yet
      toast.error(`Failed to update booking status: ${error.message}`);
    } else {
      console.log('[Schedule] accepting_scheduled saved to DB →', newVal);
      toast.success(newVal ? 'Now accepting scheduled appointments' : 'Scheduled appointments paused');
    }
  };

  // ── Availability editing ──────────────────────────────────────────────────
  const startEditAvailability = () => {
    const slots: AvailabilitySlot[] = DAY_NAMES.map((_, dayIdx) => {
      const existing = availability.find(a => a.day_of_week === dayIdx);
      return existing
        ? { ...existing }
        : { day_of_week: dayIdx, start_time: '09:00', end_time: '17:00', is_active: false };
    });
    setLocalAvailability(slots);
    setEditingAvailability(true);
  };

  const toggleDay = (dayIdx: number) => {
    setLocalAvailability(prev =>
      prev.map(s => s.day_of_week === dayIdx ? { ...s, is_active: !s.is_active } : s)
    );
  };

  const updateTime = (dayIdx: number, field: 'start_time' | 'end_time', value: string) => {
    setLocalAvailability(prev =>
      prev.map(s => s.day_of_week === dayIdx ? { ...s, [field]: value } : s)
    );
  };

  const saveAvailability = async () => {
    if (!providerProfile?.id) return;
    setSaving(true);
    try {
      // Replace all rows for this provider
      await supabase.from('provider_availability').delete().eq('provider_id', providerProfile.id);

      const activeSlots = localAvailability
        .filter(s => s.is_active)
        .map(({ day_of_week, start_time, end_time }) => ({
          provider_id: providerProfile.id,
          day_of_week,
          start_time,
          end_time,
          is_active: true,
        }));

      if (activeSlots.length > 0) {
        const { error } = await supabase.from('provider_availability').insert(activeSlots);
        if (error) throw error;
      }

      // Refresh from DB to get generated IDs
      const { data } = await supabase
        .from('provider_availability')
        .select('*')
        .eq('provider_id', providerProfile.id);
      setAvailability(data || []);
      setEditingAvailability(false);
      toast.success('Availability saved');
    } catch {
      toast.error('Failed to save availability — make sure the availability RLS migration has been run in Supabase');
    } finally {
      setSaving(false);
    }
  };

  // ── Derived state ─────────────────────────────────────────────────────────
  const today = new Date();
  const isToday = selectedDate.toDateString() === today.toDateString();

  const filteredAppointments = appointments.filter(apt =>
    new Date(apt.scheduled_at).toDateString() === selectedDate.toDateString()
  );

  const appointmentCountByDate = appointments.reduce((acc, apt) => {
    const key = new Date(apt.scheduled_at).toDateString();
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  const weekDays = getWeekDays(selectedDate);

  const goToPrevDay = () =>
    setSelectedDate(prev => { const d = new Date(prev); d.setDate(d.getDate() - 1); return d; });
  const goToNextDay = () =>
    setSelectedDate(prev => { const d = new Date(prev); d.setDate(d.getDate() + 1); return d; });

  // ── Loading ───────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  // liveNow and acceptingScheduled are now dedicated useState — see top of component

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-6">
      {/* Page heading */}
      <div>
        <h1 className="text-3xl font-bold tracking-tight">My Schedule</h1>
        <p className="text-slate-500">Manage your appointments and availability.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

        {/* ── Left: schedule view ─────────────────────────────────────────── */}
        <div className="lg:col-span-2 space-y-5">

          {/* Week strip + day header */}
          <Card>
            <CardContent className="pt-5 pb-4 px-5">
              {/* Day header with nav */}
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="icon" className="h-8 w-8" onClick={goToPrevDay}>
                    <ChevronLeft className="w-4 h-4" />
                  </Button>
                  <h2 className="text-base font-semibold px-2">
                    {selectedDate.toLocaleDateString('en-CA', {
                      weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
                    })}
                  </h2>
                  <Button variant="ghost" size="icon" className="h-8 w-8" onClick={goToNextDay}>
                    <ChevronRight className="w-4 h-4" />
                  </Button>
                </div>
                {!isToday && (
                  <Button variant="outline" size="sm" onClick={() => setSelectedDate(new Date())} className="h-8 text-xs">
                    Today
                  </Button>
                )}
              </div>

              {/* 7-day strip (Mon – Sun) */}
              <div className="grid grid-cols-7 gap-1">
                {weekDays.map((day) => {
                  const isSelected = day.toDateString() === selectedDate.toDateString();
                  const isCurrentDay = day.toDateString() === today.toDateString();
                  const count = appointmentCountByDate[day.toDateString()] || 0;

                  return (
                    <button
                      key={day.toDateString()}
                      onClick={() => setSelectedDate(new Date(day))}
                      className={`flex flex-col items-center gap-0.5 rounded-xl py-2 px-1 transition-colors ${
                        isSelected
                          ? 'bg-primary text-primary-foreground shadow-sm'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      <span className={`text-[11px] font-semibold uppercase tracking-wide ${
                        isSelected ? 'text-primary-foreground/80' : 'text-slate-400'
                      }`}>
                        {DAY_SHORT[day.getDay()]}
                      </span>
                      <span className={`text-sm font-bold leading-none ${
                        isCurrentDay && !isSelected ? 'text-primary' : ''
                      }`}>
                        {day.getDate()}
                      </span>
                      {count > 0 ? (
                        <span className={`mt-0.5 text-[10px] font-bold w-4 h-4 rounded-full flex items-center justify-center ${
                          isSelected
                            ? 'bg-white/25 text-white'
                            : 'bg-primary/10 text-primary'
                        }`}>
                          {count}
                        </span>
                      ) : (
                        <span className="mt-0.5 w-4 h-4" />
                      )}
                    </button>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          {/* Appointment list */}
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm text-slate-500 font-medium px-1">
              <Clock className="w-4 h-4 text-primary" />
              {filteredAppointments.length === 0
                ? `No appointments ${isToday ? 'today' : `on ${selectedDate.toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric' })}`}`
                : `${filteredAppointments.length} appointment${filteredAppointments.length !== 1 ? 's' : ''} ${isToday ? 'today' : `on ${selectedDate.toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric' })}`}`
              }
            </div>

            {filteredAppointments.length === 0 ? (
              <Card className="border-dashed border-2 bg-slate-50/60">
                <CardContent className="flex flex-col items-center justify-center py-16 text-center">
                  <div className="w-14 h-14 bg-white rounded-full flex items-center justify-center shadow-sm mb-4">
                    <Calendar className="w-7 h-7 text-slate-300" />
                  </div>
                  <p className="font-semibold text-slate-600">Clear schedule</p>
                  <p className="text-slate-400 text-sm mt-1">No appointments booked for this day.</p>
                </CardContent>
              </Card>
            ) : (
              filteredAppointments.map((apt) => {
                const patientName = apt.patient_profiles?.full_name ?? 'Patient';
                const dob = apt.patient_profiles?.date_of_birth;
                const age = dob
                  ? Math.floor((Date.now() - new Date(dob).getTime()) / (365.25 * 24 * 3600 * 1000))
                  : null;
                const aptDate = new Date(apt.scheduled_at);
                const timeStr = aptDate.toLocaleTimeString('en-CA', {
                  hour: '2-digit', minute: '2-digit', hour12: true,
                });
                const cfg = STATUS_CONFIG[apt.status] ?? STATUS_CONFIG.pending;
                const canStart = ['accepted', 'confirmed', 'in_progress'].includes(apt.status);

                return (
                  <Card key={apt.id} className="overflow-hidden hover:shadow-md transition-shadow">
                    {/* Coloured top bar */}
                    <div className={`h-1 w-full ${cfg.bar}`} />
                    <CardContent className="p-5">
                      <div className="flex items-start gap-4">
                        {/* Time block */}
                        <div className="flex-shrink-0 flex flex-col items-center justify-center bg-slate-50 border border-slate-100 rounded-xl w-16 py-2.5">
                          <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">
                            {DAY_SHORT[aptDate.getDay()]}
                          </span>
                          <span className="text-sm font-bold text-slate-800 leading-tight mt-0.5">
                            {timeStr.replace(' AM', '').replace(' PM', '')}
                          </span>
                          <span className="text-[10px] text-slate-400 uppercase">
                            {aptDate.getHours() < 12 ? 'AM' : 'PM'}
                          </span>
                        </div>

                        {/* Main content */}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-3">
                              <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold text-sm flex-shrink-0">
                                {patientName.charAt(0).toUpperCase()}
                              </div>
                              <div>
                                <p className="font-semibold text-slate-900 leading-tight">{patientName}</p>
                                {age !== null && (
                                  <p className="text-xs text-slate-400 flex items-center gap-1 mt-0.5">
                                    <User className="w-3 h-3" />
                                    {age} yrs old
                                  </p>
                                )}
                              </div>
                            </div>

                            {/* Status badge */}
                            <span className={`flex-shrink-0 inline-flex items-center text-xs font-semibold px-2.5 py-0.5 rounded-full capitalize ${cfg.badge}`}>
                              {cfg.label}
                            </span>
                          </div>

                          {/* Meta row */}
                          <div className="flex flex-wrap items-center gap-3 mt-3 text-xs text-slate-500">
                            <span className="flex items-center gap-1 capitalize font-medium">
                              <ConsultationIcon type={apt.consultation_type} />
                              {apt.consultation_type}
                            </span>
                            <span className="text-slate-300">·</span>
                            <span className="capitalize">{apt.appointment_type}</span>
                            <span className="text-slate-300">·</span>
                            <span>{apt.duration_minutes} min</span>
                            <span className="text-slate-300">·</span>
                            <span className="font-mono">{timeStr}</span>
                          </div>

                          {/* Patient notes */}
                          {apt.patient_notes && (
                            <p className="mt-2.5 text-xs text-slate-500 bg-slate-50 border border-slate-100 rounded-lg px-3 py-2 italic line-clamp-2">
                              "{apt.patient_notes}"
                            </p>
                          )}

                          {/* Action */}
                          {canStart && (
                            <div className="mt-3">
                              <Button size="sm" className="bg-indigo-600 hover:bg-indigo-700 h-8 text-xs" asChild>
                                <Link to={`/provider/consultation/${apt.id}`}>
                                  <Video className="w-3.5 h-3.5 mr-1.5" />
                                  Start Session
                                </Link>
                              </Button>
                            </div>
                          )}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })
            )}
          </div>
        </div>

        {/* ── Right: sidebar ──────────────────────────────────────────────── */}
        <div className="space-y-5">

          {/* Availability panel */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base">Availability</CardTitle>
                {!editingAvailability ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={startEditAvailability}
                    className="h-8 text-xs text-slate-500 hover:text-slate-900"
                  >
                    <Edit2 className="w-3.5 h-3.5 mr-1" />
                    Edit
                  </Button>
                ) : (
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setEditingAvailability(false)}
                      className="h-8 text-xs text-slate-400"
                    >
                      <X className="w-3.5 h-3.5 mr-1" />
                      Cancel
                    </Button>
                    <Button
                      size="sm"
                      onClick={saveAvailability}
                      disabled={saving}
                      className="h-8 text-xs"
                    >
                      {saving
                        ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />
                        : <Save className="w-3.5 h-3.5 mr-1" />
                      }
                      Save
                    </Button>
                  </div>
                )}
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              {/* Available Now toggle — live for immediate consultations */}
              <div className={`flex items-center justify-between p-3 rounded-xl border transition-colors ${
                liveNow ? 'bg-green-50 border-green-200' : 'bg-slate-50 border-slate-200'
              }`}>
                <div className="flex items-center gap-2.5">
                  {savingLive
                    ? <Loader2 className="w-4 h-4 text-green-500 animate-spin flex-shrink-0" />
                    : liveNow
                      ? <CheckCircle2 className="w-4 h-4 text-green-600 flex-shrink-0" />
                      : <XCircle className="w-4 h-4 text-slate-400 flex-shrink-0" />
                  }
                  <div>
                    <p className={`text-sm font-semibold ${liveNow ? 'text-green-800' : 'text-slate-600'}`}>
                      {liveNow ? 'Available Now (Live)' : 'Not Live'}
                    </p>
                    <p className="text-xs text-slate-400">Immediate consultations right now</p>
                  </div>
                </div>
                <Toggle
                  checked={liveNow}
                  onChange={toggleLiveNow}
                  disabled={savingLive}
                />
              </div>

              {/* Accepting scheduled bookings toggle */}
              <div className={`flex items-center justify-between p-3 rounded-xl border transition-colors ${
                acceptingScheduled ? 'bg-blue-50 border-blue-200' : 'bg-slate-50 border-slate-200'
              }`}>
                <div className="flex items-center gap-2.5">
                  {savingScheduled
                    ? <Loader2 className="w-4 h-4 text-blue-500 animate-spin flex-shrink-0" />
                    : acceptingScheduled
                      ? <CheckCircle2 className="w-4 h-4 text-blue-600 flex-shrink-0" />
                      : <XCircle className="w-4 h-4 text-slate-400 flex-shrink-0" />
                  }
                  <div>
                    <p className={`text-sm font-semibold ${acceptingScheduled ? 'text-blue-800' : 'text-slate-600'}`}>
                      {acceptingScheduled ? 'Accepting Scheduled Bookings' : 'Scheduled Bookings Paused'}
                    </p>
                    <p className="text-xs text-slate-400">Future appointment requests</p>
                  </div>
                </div>
                <Toggle
                  checked={acceptingScheduled}
                  onChange={toggleScheduledBookings}
                  disabled={savingScheduled}
                />
              </div>

              {/* Static availability display */}
              {!editingAvailability && (
                availability.length === 0 ? (
                  <p className="text-xs text-slate-400 italic text-center py-3">
                    No available hours set. Click <strong>Edit</strong> to configure.
                  </p>
                ) : (
                  <div>
                    <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-2">
                      Available Hours
                    </p>
                    <div className="space-y-1.5">
                      {[...availability]
                        .sort((a, b) => a.day_of_week - b.day_of_week)
                        .map(slot => (
                          <div key={slot.id ?? slot.day_of_week} className="flex items-center justify-between">
                            <span className="text-sm font-medium text-slate-700">
                              {DAY_SHORT[slot.day_of_week]}
                            </span>
                            <span className="text-xs font-mono text-slate-500 tabular-nums">
                              {slot.start_time.slice(0, 5)} – {slot.end_time.slice(0, 5)}
                            </span>
                          </div>
                        ))}
                    </div>
                  </div>
                )
              )}

              {/* Edit mode */}
              {editingAvailability && (
                <div>
                  <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-3">
                    Select available days & hours
                  </p>
                  <div className="space-y-3">
                    {localAvailability.map(slot => (
                      <div key={slot.day_of_week}>
                        {/* Day toggle row */}
                        <label className="flex items-center gap-2.5 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={slot.is_active}
                            onChange={() => toggleDay(slot.day_of_week)}
                            className="w-4 h-4 rounded border-slate-300 text-primary accent-primary cursor-pointer"
                          />
                          <span className={`text-sm font-medium ${slot.is_active ? 'text-slate-900' : 'text-slate-400'}`}>
                            {DAY_NAMES[slot.day_of_week]}
                          </span>
                        </label>

                        {/* Time inputs (visible only when active) */}
                        {slot.is_active && (
                          <div className="mt-1.5 ml-6 flex items-center gap-1.5">
                            <input
                              type="time"
                              value={slot.start_time}
                              onChange={e => updateTime(slot.day_of_week, 'start_time', e.target.value)}
                              className="flex-1 text-xs border border-slate-200 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary bg-white"
                            />
                            <span className="text-slate-400 text-xs font-medium">–</span>
                            <input
                              type="time"
                              value={slot.end_time}
                              onChange={e => updateTime(slot.day_of_week, 'end_time', e.target.value)}
                              className="flex-1 text-xs border border-slate-200 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary bg-white"
                            />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Stats */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Overview</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                <StatRow
                  label="All appointments"
                  value={appointments.length}
                  color="text-slate-900"
                />
                <StatRow
                  label="Upcoming"
                  value={appointments.filter(a => ['pending', 'accepted', 'confirmed'].includes(a.status)).length}
                  color="text-blue-600"
                />
                <StatRow
                  label="Completed"
                  value={appointments.filter(a => a.status === 'completed').length}
                  color="text-green-600"
                />
                <StatRow
                  label="Cancelled / Rejected"
                  value={appointments.filter(a => ['cancelled', 'rejected'].includes(a.status)).length}
                  color="text-red-500"
                />
                <div className="border-t border-slate-100 pt-3">
                  <StatRow
                    label="Today"
                    value={appointmentCountByDate[today.toDateString()] || 0}
                    color="text-slate-900"
                  />
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function StatRow({
  label,
  value,
  color,
}: {
  label: string;
  value: number;
  color: string;
}) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-sm text-slate-500">{label}</span>
      <span className={`font-bold ${color}`}>{value}</span>
    </div>
  );
}
