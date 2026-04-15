import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/src/lib/supabase';
import { useAuth } from '@/src/lib/auth-context';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  Calendar,
  Clock,
  FileText,
  Video,
  ChevronRight,
  Plus,
  ArrowRight,
  Loader2,
  AlertCircle,
  MapPin,
  Search,
  Stethoscope,
  User,
  Phone,
  History,
} from 'lucide-react';

// ── Types ────────────────────────────────────────────────────────────────────

interface ProviderSnippet {
  id: string;
  full_name: string;
  provider_type: string;
  specialty: string;
  province_licensed: string[];
  bio?: string;
  profile_photo_url?: string;
  is_available_urgently: boolean;
  accepting_scheduled_bookings: boolean;
  years_of_experience: number;
  consultation_fee: number;
}

// ── ProvidersGrid (reused in both the "no profile" and "full dashboard" views) ──

function ProvidersGrid({ providers }: { providers: ProviderSnippet[] }) {
  if (providers.length === 0) {
    return (
      <Card className="border-dashed border-slate-300 bg-slate-50/50">
        <CardContent className="py-12 text-center">
          <p className="text-slate-500">No approved providers available yet.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      {providers.map((provider) => (
        <Card
          key={provider.id}
          className="group hover:shadow-md transition-all border-slate-200 flex flex-col"
        >
          <CardContent className="p-5 flex-1 space-y-3">
            {/* Avatar + name row */}
            <div className="flex items-start gap-3">
              <Avatar className="w-12 h-12 border-2 border-slate-100 shrink-0">
                <AvatarImage src={provider.profile_photo_url} />
                <AvatarFallback className="bg-primary/5 text-primary font-bold">
                  {provider.full_name?.[0] ?? '?'}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <h3 className="font-bold text-sm group-hover:text-primary transition-colors truncate">
                  {provider.full_name}
                </h3>
                <p className="text-xs text-primary font-medium capitalize">
                  {provider.provider_type?.replace(/_/g, ' ')}
                </p>
                <p className="text-xs text-slate-500 truncate">{provider.specialty}</p>
              </div>
              {provider.is_available_urgently && (
                <Badge className="bg-green-100 text-green-700 border-none text-[10px] shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-green-500 mr-1 animate-pulse inline-block" />
                  Now
                </Badge>
              )}
            </div>

            {/* Short bio */}
            {provider.bio && (
              <p className="text-xs text-slate-500 line-clamp-2">{provider.bio}</p>
            )}

            {/* Province / experience */}
            <div className="flex items-center gap-3 text-xs text-slate-500">
              {provider.province_licensed?.length > 0 && (
                <span className="flex items-center gap-1">
                  <MapPin className="w-3 h-3" />
                  {provider.province_licensed.slice(0, 2).join(', ')}
                  {provider.province_licensed.length > 2 &&
                    ` +${provider.province_licensed.length - 2}`}
                </span>
              )}
              {provider.years_of_experience > 0 && (
                <span className="flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {provider.years_of_experience}y exp
                </span>
              )}
            </div>

            {/* Fee + CTA */}
            <div className="flex items-center justify-between pt-2 border-t border-slate-100">
              <div>
                <p className="text-xs text-slate-400">From</p>
                <p className="font-bold text-sm">${provider.consultation_fee}</p>
              </div>
              <Button size="sm" asChild>
                <Link
                  to={`/patient/provider/${provider.id}`}
                  onClick={() => console.log('[Dashboard] View Profile — provider.id:', provider.id, 'user_id:', (provider as any).user_id)}
                >
                  View Profile
                  <ChevronRight className="w-3 h-3 ml-1" />
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

// ── Main Dashboard ────────────────────────────────────────────────────────────

export default function PatientDashboard() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<any>(null);
  const [appointments, setAppointments] = useState<any[]>([]);
  const [prescriptions, setPrescriptions] = useState<any[]>([]);
  const [consultations, setConsultations] = useState<any[]>([]);
  const [providers, setProviders] = useState<ProviderSnippet[]>([]);

  useEffect(() => {
    if (user) fetchData();
  }, [user]);

  const fetchData = async () => {
    setLoading(true);
    try {
      // ── 1. Patient profile ──────────────────────────────────────────────
      console.log('[PatientDashboard] user.id =', user?.id);
      console.log('[PatientDashboard] user.email =', user?.email);

      // maybeSingle() returns null (not an error) when no row exists,
      // avoiding the PGRST116 error that .single() would throw.
      const { data: profileData, error: profileError } = await supabase
        .from('patient_profiles')
        .select('*')
        .eq('user_id', user?.id)
        .maybeSingle();

      console.log('[PatientDashboard] patient_profiles query result =', profileData);
      console.log('[PatientDashboard] patient_profiles query error =', profileError);

      if (profileError) {
        console.error('[PatientDashboard] Patient profile fetch error:', profileError);
      }

      setProfile(profileData ?? null);

      if (profileData) {
        // ── 2. Upcoming appointments (future only) ──────────────────────
        const { data: appts } = await supabase
          .from('appointments')
          .select('*, provider_profiles(full_name, specialty)')
          .eq('patient_id', profileData.id)
          .gte('scheduled_at', new Date().toISOString())
          .order('scheduled_at', { ascending: true })
          .limit(3);

        setAppointments(appts ?? []);

        // ── 3. Recent prescriptions ─────────────────────────────────────
        const { data: rx } = await supabase
          .from('prescriptions')
          .select('*, provider_profiles(full_name)')
          .eq('patient_id', profileData.id)
          .order('issued_at', { ascending: false })
          .limit(3);

        setPrescriptions(rx ?? []);

        // ── 4. Recent consultations ─────────────────────────────────────
        // Fetch completed appointments and expand their consultations.
        const { data: completedAppts } = await supabase
          .from('appointments')
          .select(`
            id,
            scheduled_at,
            consultation_type,
            provider_profiles(full_name, specialty),
            consultations(id, started_at, ended_at, duration_minutes, created_at)
          `)
          .eq('patient_id', profileData.id)
          .eq('status', 'completed')
          .order('scheduled_at', { ascending: false })
          .limit(5);

        const flatConsultations = (completedAppts ?? [])
          .filter((a: any) => a.consultations?.length > 0)
          .flatMap((a: any) =>
            a.consultations.map((c: any) => ({
              ...c,
              provider: a.provider_profiles,
              consultation_type: a.consultation_type,
              appointment_date: a.scheduled_at,
            }))
          )
          .slice(0, 3);

        setConsultations(flatConsultations);
      }

      // ── 5. Approved providers (shown regardless of profile state) ──────
      const { data: providerData } = await supabase
        .from('provider_profiles')
        .select(
          'id, full_name, provider_type, specialty, province_licensed, bio, profile_photo_url, is_available_urgently, accepting_scheduled_bookings, years_of_experience, consultation_fee'
        )
        .eq('verification_status', 'approved')
        .limit(6);

      setProviders((providerData as ProviderSnippet[]) ?? []);
    } catch (error: any) {
      console.error('Dashboard data fetch error:', error);
    } finally {
      setLoading(false);
    }
  };

  // ── Loading state ─────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  // ── No profile yet ────────────────────────────────────────────────────────

  // DEBUG BLOCK — remove after diagnosis
  const _debugAuthId = user?.id ?? 'NO_USER';
  const _debugProfileFound = profile ? 'yes' : 'no';

  if (!profile) {
    return (
      <div className="space-y-10">
        {/* DEBUG — remove after diagnosis */}
        <div className="font-mono text-xs bg-yellow-50 border border-yellow-300 rounded p-3 space-y-1">
          <p>DEBUG dashboard auth user id: {_debugAuthId}</p>
          <p>DEBUG patient profile found: {_debugProfileFound}</p>
        </div>
        <div className="max-w-2xl mx-auto py-16 text-center space-y-6">
          <div className="w-20 h-20 bg-primary/10 rounded-full flex items-center justify-center mx-auto">
            <AlertCircle className="w-10 h-10 text-primary" />
          </div>
          <div className="space-y-2">
            <h1 className="text-3xl font-bold">Complete Profile Setup</h1>
            <p className="text-slate-500">
              Please complete your profile to unlock your full dashboard.
            </p>
          </div>
          <Button asChild size="lg">
            <Link to="/patient/onboarding">Complete Profile Setup</Link>
          </Button>
        </div>

        {/* Show available providers even before onboarding */}
        {providers.length > 0 && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold flex items-center gap-2">
                <Stethoscope className="w-5 h-5 text-primary" />
                Available Providers
              </h2>
              <Button variant="ghost" size="sm" asChild>
                <Link to="/patient/browse">Browse All</Link>
              </Button>
            </div>
            <ProvidersGrid providers={providers} />
          </div>
        )}
      </div>
    );
  }

  // ── Full dashboard ────────────────────────────────────────────────────────

  return (
    <div className="space-y-8">
      {/* DEBUG — remove after diagnosis */}
      <div className="font-mono text-xs bg-yellow-50 border border-yellow-300 rounded p-3 space-y-1">
        <p>DEBUG dashboard auth user id: {_debugAuthId}</p>
        <p>DEBUG patient profile found: {_debugProfileFound}</p>
      </div>
      {/* ── Header ── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">
            Welcome back, {profile.full_name}
          </h1>
          <div className="flex items-center gap-2 mt-1 text-slate-500">
            <MapPin className="w-4 h-4" />
            <span className="text-sm">{profile.province}</span>
          </div>
        </div>
        <Button asChild className="shadow-lg shadow-primary/20">
          <Link to="/patient/browse">
            <Plus className="w-4 h-4 mr-2" />
            Book New Consultation
          </Link>
        </Button>
      </div>

      {/* ── Profile Summary Card ── */}
      <Card className="border-slate-200">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <User className="w-4 h-4 text-primary" />
            Your Profile
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
            <div>
              <p className="text-xs text-slate-500 mb-1">Full Name</p>
              <p className="font-medium">{profile.full_name}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500 mb-1">Date of Birth</p>
              <p className="font-medium">
                {profile.date_of_birth
                  ? new Date(profile.date_of_birth + 'T00:00:00').toLocaleDateString('en-CA')
                  : '—'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 mb-1">Province</p>
              <p className="font-medium">{profile.province}</p>
            </div>
            {profile.health_card_number ? (
              <div>
                <p className="text-xs text-slate-500 mb-1">Health Card / MCP</p>
                <p className="font-medium font-mono">{profile.health_card_number}</p>
              </div>
            ) : (
              <div>
                <p className="text-xs text-slate-500 mb-1">Health Card / MCP</p>
                <p className="text-slate-400 text-sm italic">Not provided</p>
              </div>
            )}
          </div>

          {(profile.emergency_contact_name || profile.emergency_contact_phone) && (
            <div className="pt-3 border-t border-slate-100 flex items-center gap-3 text-sm">
              <Phone className="w-4 h-4 text-slate-400 shrink-0" />
              <div>
                <span className="text-xs text-slate-500">Emergency Contact: </span>
                <span className="font-medium">{profile.emergency_contact_name}</span>
                {profile.emergency_contact_phone && (
                  <span className="text-slate-500"> · {profile.emergency_contact_phone}</span>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── Quick Actions ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Card className="border-primary/20 bg-primary/5 hover:bg-primary/10 transition-colors cursor-pointer">
          <CardContent className="p-5">
            <Link to="/patient/browse" className="flex items-center gap-4">
              <div className="w-12 h-12 bg-primary/10 rounded-xl flex items-center justify-center shrink-0">
                <Search className="w-6 h-6 text-primary" />
              </div>
              <div>
                <p className="font-semibold">Browse Providers</p>
                <p className="text-sm text-slate-500">Find doctors and specialists</p>
              </div>
              <ChevronRight className="w-5 h-5 text-slate-400 ml-auto" />
            </Link>
          </CardContent>
        </Card>
        <Card className="border-slate-200 hover:bg-slate-50 transition-colors cursor-pointer">
          <CardContent className="p-5">
            <Link to="/patient/appointments" className="flex items-center gap-4">
              <div className="w-12 h-12 bg-slate-100 rounded-xl flex items-center justify-center shrink-0">
                <Stethoscope className="w-6 h-6 text-slate-600" />
              </div>
              <div>
                <p className="font-semibold">My Appointments</p>
                <p className="text-sm text-slate-500">View and manage bookings</p>
              </div>
              <ChevronRight className="w-5 h-5 text-slate-400 ml-auto" />
            </Link>
          </CardContent>
        </Card>
      </div>

      {/* ── Main 2-column grid ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Left column: Appointments + Consultations */}
        <div className="lg:col-span-2 space-y-8">
          {/* Upcoming Appointments */}
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold flex items-center gap-2">
                <Calendar className="w-5 h-5 text-primary" />
                Upcoming Appointments
              </h2>
              <Button variant="ghost" size="sm" asChild>
                <Link to="/patient/appointments">View All</Link>
              </Button>
            </div>

            {appointments.length === 0 ? (
              <Card className="border-dashed border-slate-300 bg-slate-50/50">
                <CardContent className="py-12 text-center space-y-4">
                  <p className="text-slate-500">No upcoming appointments scheduled.</p>
                  <Button variant="outline" asChild>
                    <Link to="/patient/browse">Find a Provider</Link>
                  </Button>
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-4">
                {appointments.map((appt) => (
                  <Card key={appt.id} className="group hover:shadow-md transition-all border-slate-200">
                    <CardContent className="p-0">
                      <div className="flex flex-col md:flex-row md:items-center p-6 gap-6">
                        <div className="flex flex-col items-center justify-center w-20 h-20 bg-primary/5 rounded-2xl text-primary shrink-0">
                          <span className="text-xs font-bold uppercase">
                            {new Date(appt.scheduled_at).toLocaleString('default', { month: 'short' })}
                          </span>
                          <span className="text-2xl font-black">
                            {new Date(appt.scheduled_at).getDate()}
                          </span>
                        </div>
                        <div className="flex-1 space-y-1">
                          <div className="flex items-center gap-2">
                            <h4 className="font-bold text-lg">
                              {appt.provider_profiles?.full_name}
                            </h4>
                            <Badge variant="secondary" className="capitalize">
                              {appt.consultation_type}
                            </Badge>
                          </div>
                          <p className="text-sm text-slate-500">
                            {appt.provider_profiles?.specialty}
                          </p>
                          <div className="flex items-center gap-4 mt-2 text-sm text-slate-400">
                            <span className="flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {new Date(appt.scheduled_at).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                            <span className="flex items-center gap-1">
                              <Video className="w-3 h-3" />
                              Online Consultation
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          {new Date(appt.scheduled_at).getTime() - Date.now() < 15 * 60 * 1000 && (
                            <Button asChild className="bg-green-600 hover:bg-green-700">
                              <Link to={`/patient/waiting-room/${appt.id}`}>Join Room</Link>
                            </Button>
                          )}
                          <Button variant="ghost" size="icon" asChild>
                            <Link to={`/patient/appointments/${appt.id}`}>
                              <ChevronRight className="w-5 h-5" />
                            </Link>
                          </Button>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </section>

          {/* Recent Consultations */}
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold flex items-center gap-2">
                <History className="w-5 h-5 text-primary" />
                Recent Consultations
              </h2>
              <Button variant="ghost" size="sm" asChild>
                <Link to="/patient/consultations">View All</Link>
              </Button>
            </div>

            {consultations.length === 0 ? (
              <Card className="border-dashed border-slate-300 bg-slate-50/50">
                <CardContent className="py-8 text-center">
                  <p className="text-slate-500 text-sm">No past consultations yet.</p>
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-3">
                {consultations.map((c) => (
                  <Card key={c.id} className="border-slate-200">
                    <CardContent className="p-4 flex items-center gap-4">
                      <div className="w-10 h-10 bg-slate-100 rounded-xl flex items-center justify-center shrink-0">
                        <History className="w-5 h-5 text-slate-500" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-sm truncate">{c.provider?.full_name}</p>
                        <p className="text-xs text-slate-500">{c.provider?.specialty}</p>
                        <p className="text-xs text-slate-400 mt-0.5">
                          {new Date(c.appointment_date).toLocaleDateString('en-CA')}
                          {c.duration_minutes ? ` · ${c.duration_minutes} min` : ''}
                        </p>
                      </div>
                      <Badge variant="outline" className="capitalize text-xs shrink-0">
                        {c.consultation_type}
                      </Badge>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right sidebar: Prescriptions + Support */}
        <div className="space-y-8">
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold flex items-center gap-2">
                <FileText className="w-5 h-5 text-primary" />
                Recent Prescriptions
              </h2>
              <Button variant="ghost" size="sm" asChild>
                <Link to="/patient/prescriptions">View All</Link>
              </Button>
            </div>
            <Card className="border-slate-200">
              <CardContent className="p-0">
                {prescriptions.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">
                    No prescriptions found.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {prescriptions.map((rx) => (
                      <div
                        key={rx.id}
                        className="p-4 hover:bg-slate-50 transition-colors flex items-center justify-between"
                      >
                        <div className="space-y-0.5">
                          <p className="font-bold text-sm">{rx.drug_name}</p>
                          <p className="text-xs text-slate-500">
                            {rx.dosage} · {rx.frequency}
                          </p>
                          <p className="text-xs text-slate-400">
                            By {rx.provider_profiles?.full_name}
                          </p>
                        </div>
                        <Button variant="ghost" size="icon" className="text-primary" asChild>
                          <Link to="/patient/prescriptions">
                            <ArrowRight className="w-4 h-4" />
                          </Link>
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </section>

          <Card className="bg-slate-900 text-white border-none shadow-xl">
            <CardHeader>
              <CardTitle className="text-lg">Need help?</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-slate-400">
                Our support team is available 24/7 for any technical or billing issues.
              </p>
              <Button variant="secondary" className="w-full">
                Contact Support
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* ── Available Providers ── */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold flex items-center gap-2">
            <Stethoscope className="w-5 h-5 text-primary" />
            Available Providers
          </h2>
          <Button variant="ghost" size="sm" asChild>
            <Link to="/patient/browse">Browse All</Link>
          </Button>
        </div>
        <ProvidersGrid providers={providers} />
      </section>
    </div>
  );
}
