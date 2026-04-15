import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/src/lib/supabase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { 
  Users, 
  Stethoscope, 
  DollarSign, 
  Activity, 
  AlertCircle, 
  ChevronRight, 
  Loader2,
  TrendingUp,
  ShieldCheck,
  ArrowUpRight,
  ArrowDownRight
} from 'lucide-react';

export default function AdminDashboard() {
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({
    totalPatients: 0,
    totalProviders: 0,
    pendingVerifications: 0,
    totalRevenue: 0,
    platformFees: 0
  });
  const [recentProviders, setRecentProviders] = useState<any[]>([]);

  useEffect(() => {
    fetchAdminData();
  }, []);

  const fetchAdminData = async () => {
    setLoading(true);
    try {
      // 1. Fetch Counts
      const { count: patientCount } = await supabase
        .from('patient_profiles')
        .select('*', { count: 'exact', head: true });

      const { count: providerCount } = await supabase
        .from('provider_profiles')
        .select('*', { count: 'exact', head: true });

      const { count: pendingCount } = await supabase
        .from('provider_profiles')
        .select('*', { count: 'exact', head: true })
        .eq('verification_status', 'pending');

      // 2. Fetch Revenue
      const { data: payments } = await supabase
        .from('payments')
        .select('gross_amount, platform_fee')
        .eq('status', 'completed');

      const totalRevenue = payments?.reduce((sum, p) => sum + p.gross_amount, 0) || 0;
      const platformFees = payments?.reduce((sum, p) => sum + p.platform_fee, 0) || 0;

      // 3. Fetch Recent Pending Providers
      const { data: recent } = await supabase
        .from('provider_profiles')
        .select('*')
        .eq('verification_status', 'pending')
        .order('created_at', { ascending: false })
        .limit(5);

      setStats({
        totalPatients: patientCount || 0,
        totalProviders: providerCount || 0,
        pendingVerifications: pendingCount || 0,
        totalRevenue,
        platformFees
      });
      setRecentProviders(recent || []);

    } catch (error: any) {
      console.error('Error fetching admin data:', error);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Platform Overview</h1>
        <p className="text-slate-500">Real-time performance and management dashboard.</p>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <Card className="border-slate-200">
          <CardContent className="p-6">
            <div className="flex items-center justify-between">
              <div className="w-10 h-10 bg-blue-50 rounded-lg flex items-center justify-center text-blue-600">
                <Users className="w-5 h-5" />
              </div>
              <Badge variant="secondary" className="bg-green-50 text-green-700 hover:bg-green-50 border-none">
                <ArrowUpRight className="w-3 h-3 mr-1" />
                12%
              </Badge>
            </div>
            <div className="mt-4">
              <p className="text-sm text-slate-500 font-medium">Total Patients</p>
              <h3 className="text-2xl font-bold">{stats.totalPatients}</h3>
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200">
          <CardContent className="p-6">
            <div className="flex items-center justify-between">
              <div className="w-10 h-10 bg-purple-50 rounded-lg flex items-center justify-center text-purple-600">
                <Stethoscope className="w-5 h-5" />
              </div>
              <Badge variant="secondary" className="bg-green-50 text-green-700 hover:bg-green-50 border-none">
                <ArrowUpRight className="w-3 h-3 mr-1" />
                5%
              </Badge>
            </div>
            <div className="mt-4">
              <p className="text-sm text-slate-500 font-medium">Verified Providers</p>
              <h3 className="text-2xl font-bold">{stats.totalProviders}</h3>
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200">
          <CardContent className="p-6">
            <div className="flex items-center justify-between">
              <div className="w-10 h-10 bg-green-50 rounded-lg flex items-center justify-center text-green-600">
                <DollarSign className="w-5 h-5" />
              </div>
              <Badge variant="secondary" className="bg-green-50 text-green-700 hover:bg-green-50 border-none">
                <ArrowUpRight className="w-3 h-3 mr-1" />
                24%
              </Badge>
            </div>
            <div className="mt-4">
              <p className="text-sm text-slate-500 font-medium">Total GMV</p>
              <h3 className="text-2xl font-bold">${stats.totalRevenue.toLocaleString()}</h3>
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200 bg-slate-900 text-white">
          <CardContent className="p-6">
            <div className="flex items-center justify-between">
              <div className="w-10 h-10 bg-white/10 rounded-lg flex items-center justify-center text-white">
                <TrendingUp className="w-5 h-5" />
              </div>
              <Badge variant="secondary" className="bg-white/10 text-white hover:bg-white/10 border-none">
                Net Profit
              </Badge>
            </div>
            <div className="mt-4">
              <p className="text-sm text-slate-400 font-medium">Platform Fees (19%)</p>
              <h3 className="text-2xl font-bold">${stats.platformFees.toLocaleString()}</h3>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Verification Queue Summary */}
        <div className="lg:col-span-2 space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-primary" />
              Pending Verifications
            </h2>
            <Button variant="ghost" size="sm" asChild>
              <Link to="/admin/providers">View Full Queue</Link>
            </Button>
          </div>

          {recentProviders.length === 0 ? (
            <Card className="border-dashed border-slate-300 bg-slate-50/50">
              <CardContent className="py-12 text-center">
                <p className="text-slate-500">No pending provider applications.</p>
              </CardContent>
            </Card>
          ) : (
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="divide-y divide-slate-100">
                {recentProviders.map((provider) => (
                  <div key={provider.id} className="p-4 hover:bg-slate-50 transition-colors flex items-center justify-between">
                    <div className="flex items-center gap-4">
                      <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center font-bold text-slate-600">
                        {provider.full_name[0]}
                      </div>
                      <div>
                        <p className="font-bold text-sm">{provider.full_name}</p>
                        <p className="text-xs text-slate-500 capitalize">{provider.provider_type.replace('_', ' ')} • {provider.specialty}</p>
                      </div>
                    </div>
                    <Button variant="outline" size="sm" asChild>
                      <Link to="/admin/providers">Review</Link>
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Platform Health */}
        <div className="space-y-6">
          <h2 className="text-xl font-bold flex items-center gap-2">
            <Activity className="w-5 h-5 text-primary" />
            Platform Health
          </h2>
          <Card className="border-slate-200">
            <CardContent className="p-6 space-y-6">
              <div className="space-y-2">
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">Server Status</span>
                  <span className="text-green-600 font-bold">Operational</span>
                </div>
                <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div className="w-full h-full bg-green-500" />
                </div>
              </div>
              <div className="space-y-2">
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">API Latency</span>
                  <span className="text-slate-900 font-bold">42ms</span>
                </div>
                <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div className="w-[95%] h-full bg-blue-500" />
                </div>
              </div>
              <div className="space-y-2">
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">Storage Usage</span>
                  <span className="text-slate-900 font-bold">12.4 GB</span>
                </div>
                <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div className="w-[15%] h-full bg-amber-500" />
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="p-4 bg-primary/5 rounded-xl border border-primary/10 space-y-3">
            <div className="flex items-center gap-2 text-primary font-bold text-sm">
              <AlertCircle className="w-4 h-4" />
              Admin Notice
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Newfoundland and Labrador health regulations updated. Please review the compliance checklist in settings.
            </p>
            <Button variant="link" className="p-0 h-auto text-xs text-primary font-bold">
              View Checklist <ChevronRight className="w-3 h-3 ml-1" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
