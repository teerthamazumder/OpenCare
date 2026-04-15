import { useState, useEffect } from 'react';
import { supabase } from '@/src/lib/supabase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { 
  DollarSign, 
  TrendingUp, 
  ArrowUpRight, 
  ArrowDownRight,
  Loader2,
  Calendar,
  Download
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';

export default function AdminRevenue() {
  const [loading, setLoading] = useState(true);
  const [payments, setPayments] = useState<any[]>([]);
  const [stats, setStats] = useState({
    totalVolume: 0,
    platformRevenue: 0,
    providerPayouts: 0
  });

  useEffect(() => {
    fetchRevenue();
  }, []);

  const fetchRevenue = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('payments')
        .select(`
          *,
          appointments(
            patient_profiles(full_name),
            provider_profiles(full_name)
          )
        `)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setPayments(data || []);

      const total = data?.reduce((sum, p) => sum + p.gross_amount, 0) || 0;
      const revenue = data?.reduce((sum, p) => sum + p.platform_fee, 0) || 0;
      const payouts = data?.reduce((sum, p) => sum + p.provider_payout, 0) || 0;

      setStats({
        totalVolume: total,
        platformRevenue: revenue,
        providerPayouts: payouts
      });
    } catch (error: any) {
      toast.error('Failed to fetch revenue data');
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
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Revenue Analytics</h1>
          <p className="text-slate-500">Track platform volume, fees, and provider payouts.</p>
        </div>
        <Button variant="outline">
          <Download className="w-4 h-4 mr-2" />
          Export Report
        </Button>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card>
          <CardContent className="p-6">
            <div className="flex items-center justify-between">
              <div className="w-10 h-10 bg-blue-50 rounded-lg flex items-center justify-center text-blue-600">
                <DollarSign className="w-5 h-5" />
              </div>
              <Badge className="bg-green-50 text-green-700 border-none">+12.5%</Badge>
            </div>
            <div className="mt-4">
              <p className="text-sm text-slate-500 font-medium">Total Volume (Gross)</p>
              <h3 className="text-3xl font-bold">${stats.totalVolume.toFixed(2)}</h3>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-slate-900 text-white border-none">
          <CardContent className="p-6">
            <div className="flex items-center justify-between">
              <div className="w-10 h-10 bg-white/10 rounded-lg flex items-center justify-center">
                <TrendingUp className="w-5 h-5" />
              </div>
              <Badge className="bg-white/10 text-white border-none">+8.2%</Badge>
            </div>
            <div className="mt-4">
              <p className="text-sm text-slate-400 font-medium">Platform Revenue (19%)</p>
              <h3 className="text-3xl font-bold">${stats.platformRevenue.toFixed(2)}</h3>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-6">
            <div className="flex items-center justify-between">
              <div className="w-10 h-10 bg-indigo-50 rounded-lg flex items-center justify-center text-indigo-600">
                <ArrowUpRight className="w-5 h-5" />
              </div>
            </div>
            <div className="mt-4">
              <p className="text-sm text-slate-500 font-medium">Provider Payouts (81%)</p>
              <h3 className="text-3xl font-bold">${stats.providerPayouts.toFixed(2)}</h3>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Transactions Table */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Recent Transactions</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Patient</TableHead>
                <TableHead>Provider</TableHead>
                <TableHead>Gross</TableHead>
                <TableHead>Fee</TableHead>
                <TableHead>Payout</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {payments.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="text-sm text-slate-500">
                    {new Date(p.created_at).toLocaleDateString()}
                  </TableCell>
                  <TableCell className="font-medium">
                    {p.appointments?.patient_profiles?.full_name}
                  </TableCell>
                  <TableCell className="font-medium">
                    {p.appointments?.provider_profiles?.full_name}
                  </TableCell>
                  <TableCell>${p.gross_amount.toFixed(2)}</TableCell>
                  <TableCell className="text-blue-600 font-medium">${p.platform_fee.toFixed(2)}</TableCell>
                  <TableCell className="text-green-600 font-medium">${p.provider_payout.toFixed(2)}</TableCell>
                  <TableCell>
                    <Badge variant="secondary" className="bg-green-50 text-green-700 border-none capitalize">
                      {p.status}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
