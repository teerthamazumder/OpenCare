import { useState, useEffect } from 'react';
import { supabase } from '@/src/lib/supabase';
import { Button } from '@/components/ui/button';
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from '@/components/ui/table';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogFooter,
  DialogDescription
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { Loader2, ExternalLink, CheckCircle, XCircle, Eye } from 'lucide-react';
import { ProviderProfile } from '@/src/types/database';

export default function ProviderQueue() {
  const [providers, setProviders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedProvider, setSelectedProvider] = useState<any>(null);
  const [isReviewOpen, setIsReviewOpen] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);

  useEffect(() => {
    fetchPendingProviders();
  }, []);

  const fetchPendingProviders = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('provider_profiles')
        .select('*, provider_documents(*)')
        .eq('verification_status', 'pending');

      if (error) throw error;
      setProviders(data || []);
    } catch (error: any) {
      toast.error('Failed to fetch pending providers');
    } finally {
      setLoading(false);
    }
  };

  const handleReview = (provider: any) => {
    setSelectedProvider(provider);
    setIsReviewOpen(true);
    setRejectionReason('');
  };

  const updateStatus = async (status: 'approved' | 'rejected') => {
    if (status === 'rejected' && !rejectionReason) {
      toast.error('Please provide a reason for rejection');
      return;
    }

    setIsProcessing(true);
    try {
      const { error } = await supabase
        .from('provider_profiles')
        .update({ 
          verification_status: status,
          rejection_reason: status === 'rejected' ? rejectionReason : null
        })
        .eq('id', selectedProvider.id);

      if (error) throw error;

      toast.success(`Provider ${status} successfully`);
      setIsReviewOpen(false);
      fetchPendingProviders();
    } catch (error: any) {
      toast.error(`Failed to ${status} provider`);
    } finally {
      setIsProcessing(false);
    }
  };

  const getDocumentUrl = async (doc: any) => {
    const BUCKET = 'provider-documents';
    const path: string = doc.storage_url;

    console.log('[getDocumentUrl] document row:', doc);
    console.log('[getDocumentUrl] bucket:', BUCKET);
    console.log('[getDocumentUrl] storage_url / path:', path);

    if (!path) {
      toast.error('Document has no storage path recorded.');
      return;
    }

    // Open the window synchronously (before any await) so the browser
    // treats it as a direct user gesture and does not block it as a popup.
    const tab = window.open('', '_blank');

    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(path, 300); // 5-minute expiry

    if (error) {
      console.error('[getDocumentUrl] Supabase storage error:', error);
      tab?.close();
      toast.error(`Failed to generate document link: ${error.message}`);
      return;
    }

    console.log('[getDocumentUrl] signed URL generated:', data.signedUrl);
    if (tab) {
      tab.location.href = data.signedUrl;
    } else {
      // Fallback if tab was blocked anyway
      window.location.href = data.signedUrl;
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
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold tracking-tight">Provider Application Queue</h1>
        <Badge variant="outline" className="px-3 py-1">
          {providers.length} Pending Applications
        </Badge>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Provider Name</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Specialty</TableHead>
              <TableHead>License #</TableHead>
              <TableHead>Applied On</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {providers.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-center py-12 text-slate-500">
                  No pending applications found.
                </TableCell>
              </TableRow>
            ) : (
              providers.map((provider) => (
                <TableRow key={provider.id}>
                  <TableCell className="font-medium">{provider.full_name}</TableCell>
                  <TableCell className="capitalize">{provider.provider_type.replace('_', ' ')}</TableCell>
                  <TableCell>{provider.specialty}</TableCell>
                  <TableCell className="font-mono text-xs">{provider.license_number}</TableCell>
                  <TableCell>{new Date(provider.created_at).toLocaleDateString()}</TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="sm" onClick={() => handleReview(provider)}>
                      <Eye className="w-4 h-4 mr-2" />
                      Review
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={isReviewOpen} onOpenChange={setIsReviewOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Review Application: {selectedProvider?.full_name}</DialogTitle>
            <DialogDescription>
              Carefully verify the credentials and documents before approving.
            </DialogDescription>
          </DialogHeader>

          {selectedProvider && (
            <div className="space-y-6 py-4">
              <div className="grid grid-cols-2 gap-6">
                <div className="space-y-4">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-500 uppercase tracking-wider">Professional Details</h4>
                    <div className="mt-2 space-y-1">
                      <p><span className="font-medium">Type:</span> {selectedProvider.provider_type}</p>
                      <p><span className="font-medium">Specialty:</span> {selectedProvider.specialty}</p>
                      <p><span className="font-medium">Experience:</span> {selectedProvider.years_of_experience} years</p>
                      <p><span className="font-medium">Fee:</span> ${selectedProvider.consultation_fee}</p>
                    </div>
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold text-slate-500 uppercase tracking-wider">Licensing</h4>
                    <div className="mt-2 space-y-1">
                      <p><span className="font-medium">License #:</span> {selectedProvider.license_number}</p>
                      <p><span className="font-medium">Provinces:</span> {selectedProvider.province_licensed.join(', ')}</p>
                    </div>
                  </div>
                </div>
                <div className="space-y-4">
                  <h4 className="text-sm font-semibold text-slate-500 uppercase tracking-wider">Submitted Documents</h4>
                  <div className="space-y-2">
                    {selectedProvider.provider_documents?.map((doc: any) => (
                      <div key={doc.id} className="flex items-center justify-between p-3 border border-slate-200 rounded-lg">
                        <span className="text-sm font-medium capitalize">{doc.document_type.replace('_', ' ')}</span>
                        <Button variant="outline" size="sm" onClick={() => getDocumentUrl(doc)}>
                          <ExternalLink className="w-3 h-3 mr-2" />
                          View
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="text-sm font-semibold text-slate-500 uppercase tracking-wider">Professional Bio</h4>
                <p className="text-sm text-slate-700 bg-slate-50 p-4 rounded-lg border border-slate-100">
                  {selectedProvider.bio}
                </p>
              </div>

              <div className="space-y-2 pt-4 border-t border-slate-100">
                <Label htmlFor="rejection-reason">Rejection Reason (only if rejecting)</Label>
                <Textarea 
                  id="rejection-reason" 
                  placeholder="Explain why the application is being rejected..."
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                />
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0">
            <Button 
              variant="destructive" 
              className="flex-1" 
              onClick={() => updateStatus('rejected')}
              disabled={isProcessing}
            >
              <XCircle className="w-4 h-4 mr-2" />
              Reject Application
            </Button>
            <Button 
              variant="default" 
              className="flex-1 bg-green-600 hover:bg-green-700" 
              onClick={() => updateStatus('approved')}
              disabled={isProcessing}
            >
              <CheckCircle className="w-4 h-4 mr-2" />
              Approve Provider
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
