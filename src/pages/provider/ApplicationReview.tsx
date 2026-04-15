import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/src/lib/supabase';
import { useAuth } from '@/src/lib/auth-context';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Loader2, ArrowLeft, CheckCircle2, Clock, XCircle, FileText } from 'lucide-react';

export default function ApplicationReview() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<any>(null);
  const [documents, setDocuments] = useState<any[]>([]);

  useEffect(() => {
    if (!user) return;
    const load = async () => {
      const { data: profileData } = await supabase
        .from('provider_profiles')
        .select('*')
        .eq('user_id', user.id)
        .single();

      setProfile(profileData);

      if (profileData) {
        const { data: docs } = await supabase
          .from('provider_documents')
          .select('*')
          .eq('provider_id', profileData.id);
        setDocuments(docs || []);
      }

      setLoading(false);
    };
    load();
  }, [user]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="max-w-2xl mx-auto py-20 text-center space-y-4">
        <p className="text-slate-500">No application found.</p>
        <Button asChild><Link to="/provider/onboarding">Start Onboarding</Link></Button>
      </div>
    );
  }

  const statusIcon =
    profile.verification_status === 'approved' ? <CheckCircle2 className="w-5 h-5 text-green-500" /> :
    profile.verification_status === 'rejected' ? <XCircle className="w-5 h-5 text-red-500" /> :
    <Clock className="w-5 h-5 text-amber-500" />;

  const statusVariant: any =
    profile.verification_status === 'approved' ? 'default' :
    profile.verification_status === 'rejected' ? 'destructive' :
    'secondary';

  const DOC_LABELS: Record<string, string> = {
    medical_license: 'Medical License / Certification',
    liability_insurance: 'Liability Insurance',
    government_id: 'Government Issued ID',
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="sm" asChild>
          <Link to="/provider/dashboard"><ArrowLeft className="w-4 h-4 mr-1" />Back</Link>
        </Button>
        <h1 className="text-2xl font-bold">Application Review</h1>
        <div className="ml-auto flex items-center gap-2">
          {statusIcon}
          <Badge variant={statusVariant} className="capitalize">{profile.verification_status}</Badge>
        </div>
      </div>

      <Card>
        <CardHeader><CardTitle>Personal & Professional Info</CardTitle></CardHeader>
        <CardContent className="grid grid-cols-2 gap-4 text-sm">
          <div><p className="text-slate-500">Full Name</p><p className="font-medium">{profile.full_name}</p></div>
          <div><p className="text-slate-500">Provider Type</p><p className="font-medium capitalize">{profile.provider_type?.replace(/_/g, ' ')}</p></div>
          <div><p className="text-slate-500">Specialty</p><p className="font-medium">{profile.specialty}</p></div>
          <div><p className="text-slate-500">License Number</p><p className="font-medium">{profile.license_number}</p></div>
          <div className="col-span-2"><p className="text-slate-500">Provinces Licensed In</p><p className="font-medium">{profile.province_licensed?.join(', ')}</p></div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Experience & Pricing</CardTitle></CardHeader>
        <CardContent className="grid grid-cols-2 gap-4 text-sm">
          <div><p className="text-slate-500">Years of Experience</p><p className="font-medium">{profile.years_of_experience}</p></div>
          <div><p className="text-slate-500">Consultation Fee</p><p className="font-medium">${profile.consultation_fee} CAD</p></div>
          <div className="col-span-2"><p className="text-slate-500">Languages Spoken</p><p className="font-medium">{profile.languages_spoken?.join(', ')}</p></div>
          <div className="col-span-2"><p className="text-slate-500">Bio</p><p className="font-medium">{profile.bio}</p></div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Uploaded Documents</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {['medical_license', 'liability_insurance', 'government_id'].map((type) => {
            const doc = documents.find(d => d.document_type === type);
            return (
              <div key={type} className="flex items-center justify-between p-3 border border-slate-200 rounded-lg">
                <div className="flex items-center gap-3">
                  <FileText className="w-5 h-5 text-slate-400" />
                  <span className="text-sm font-medium">{DOC_LABELS[type]}</span>
                </div>
                {doc ? (
                  <CheckCircle2 className="w-5 h-5 text-green-500" />
                ) : (
                  <span className="text-xs text-slate-400">Not uploaded</span>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}
