import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase } from '@/src/lib/supabase';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { 
  Star, 
  Languages, 
  MapPin, 
  Stethoscope, 
  Clock, 
  Award, 
  ShieldCheck,
  ChevronLeft,
  Loader2,
  CalendarDays,
  Video,
  Mic,
  MessageSquare,
  AlertCircle
} from 'lucide-react';
import BookingDialog from '@/src/components/patient/BookingDialog';

export default function ProviderProfile() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [provider, setProvider] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [isBookingOpen, setIsBookingOpen] = useState(false);

  useEffect(() => {
    if (id) fetchProvider();
  }, [id]);

  const fetchProvider = async () => {
    setLoading(true);
    console.log('[ProviderProfile] route param id =', id);
    try {
      // TEMP: simplified to select('*') — reviews(*) removed to isolate whether
      // the reviews relation or its RLS is causing fetch failures.
      // Restore select('*, reviews(*)') once the basic load is confirmed working.
      const { data, error } = await supabase
        .from('provider_profiles')
        .select('*')
        .eq('id', id)
        .maybeSingle(); // maybeSingle returns null instead of throwing on 0 rows

      console.log('[ProviderProfile] query result:', { data, error });

      if (error) {
        console.error('[ProviderProfile] Supabase error:', error.code, error.message, error.details);
        throw error;
      }

      if (!data) {
        console.warn('[ProviderProfile] No provider found for id =', id);
        // provider state stays null → "Provider not found" shown
        return;
      }

      // reviews is not fetched in the simplified query — default to empty.
      const ratings = (data.reviews ?? []).map((r: any) => r.rating);
      const avgRating = ratings.length > 0
        ? ratings.reduce((a: number, b: number) => a + b, 0) / ratings.length
        : 0;

      setProvider({ ...data, reviews: data.reviews ?? [], avgRating, reviewCount: ratings.length });
    } catch (error: any) {
      console.error('[ProviderProfile] fetch error:', error);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!provider) {
    return (
      <div className="text-center py-20 space-y-4">
        {/* DEBUG — remove after diagnosis */}
        <div className="font-mono text-xs bg-yellow-50 border border-yellow-300 rounded p-3 text-left max-w-md mx-auto space-y-1">
          <p>DEBUG provider route id: {id ?? 'MISSING'}</p>
          <p>DEBUG provider loaded: no</p>
        </div>
        <p className="text-slate-500">Provider not found.</p>
        <Button variant="link" onClick={() => navigate('/patient/browse')}>Back to search</Button>
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-20">
      {/* DEBUG — remove after diagnosis */}
      <div className="font-mono text-xs bg-yellow-50 border border-yellow-300 rounded p-3 space-y-1">
        <p>DEBUG provider route id: {id ?? 'MISSING'}</p>
        <p>DEBUG provider loaded: yes</p>
      </div>
      <Button variant="ghost" onClick={() => navigate(-1)} className="mb-4">
        <ChevronLeft className="w-4 h-4 mr-2" />
        Back to search
      </Button>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Left Column: Profile Info */}
        <div className="lg:col-span-2 space-y-8">
          <div className="flex flex-col md:flex-row gap-6 items-start">
            <Avatar className="w-32 h-32 border-4 border-white shadow-lg">
              <AvatarImage src={provider.profile_photo_url} />
              <AvatarFallback className="bg-primary/5 text-primary text-4xl font-bold">
                {provider.full_name[0]}
              </AvatarFallback>
            </Avatar>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-3xl font-bold">{provider.full_name}</h1>
                <Badge className="bg-primary/10 text-primary hover:bg-primary/10 border-none capitalize">
                  {provider.provider_type.replace('_', ' ')}
                </Badge>
                {provider.is_available_urgently && (
                  <Badge className="bg-green-100 text-green-700 hover:bg-green-100 border-none flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />
                    Available Now
                  </Badge>
                )}
                {!provider.is_available_urgently && provider.accepting_scheduled_bookings !== false && (
                  <Badge className="bg-blue-50 text-blue-700 hover:bg-blue-50 border-none">
                    Accepting Bookings
                  </Badge>
                )}
              </div>
              <p className="text-xl text-slate-600">{provider.specialty}</p>
              <div className="flex items-center gap-4 text-sm text-slate-500 mt-2">
                <div className="flex items-center gap-1">
                  <Star className="w-4 h-4 text-amber-400 fill-amber-400" />
                  <span className="font-bold text-slate-900">{provider.avgRating.toFixed(1)}</span>
                  <span>({provider.reviewCount} reviews)</span>
                </div>
                <div className="flex items-center gap-1">
                  <MapPin className="w-4 h-4" />
                  <span>Licensed in {provider.province_licensed.join(', ')}</span>
                </div>
              </div>
            </div>
          </div>

          <Tabs defaultValue="about" className="w-full">
            <TabsList className="w-full justify-start border-b rounded-none bg-transparent h-auto p-0 space-x-8">
              <TabsTrigger 
                value="about" 
                className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent px-0 py-4"
              >
                About
              </TabsTrigger>
              <TabsTrigger 
                value="credentials" 
                className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent px-0 py-4"
              >
                Credentials
              </TabsTrigger>
              <TabsTrigger 
                value="reviews" 
                className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent px-0 py-4"
              >
                Reviews
              </TabsTrigger>
            </TabsList>
            <TabsContent value="about" className="py-6 space-y-6">
              <div className="space-y-4">
                <h3 className="text-xl font-bold">Biography</h3>
                <p className="text-slate-600 leading-relaxed whitespace-pre-wrap">
                  {provider.bio}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-6">
                <div className="space-y-2">
                  <h4 className="font-semibold flex items-center gap-2">
                    <Languages className="w-4 h-4 text-primary" />
                    Languages
                  </h4>
                  <p className="text-slate-600">{provider.languages_spoken.join(', ')}</p>
                </div>
                <div className="space-y-2">
                  <h4 className="font-semibold flex items-center gap-2">
                    <Clock className="w-4 h-4 text-primary" />
                    Experience
                  </h4>
                  <p className="text-slate-600">{provider.years_of_experience} years in practice</p>
                </div>
              </div>
            </TabsContent>
            <TabsContent value="credentials" className="py-6 space-y-6">
              <div className="space-y-4">
                <div className="flex items-start gap-4 p-4 bg-slate-50 rounded-xl border border-slate-100">
                  <Award className="w-6 h-6 text-primary mt-1" />
                  <div>
                    <h4 className="font-bold">Medical License</h4>
                    <p className="text-sm text-slate-600">License Number: {provider.license_number}</p>
                    <p className="text-sm text-slate-600">Verified by OpenCare Admin Team</p>
                  </div>
                </div>
                <div className="flex items-start gap-4 p-4 bg-slate-50 rounded-xl border border-slate-100">
                  <ShieldCheck className="w-6 h-6 text-primary mt-1" />
                  <div>
                    <h4 className="font-bold">Identity Verified</h4>
                    <p className="text-sm text-slate-600">Government ID and credentials have been manually reviewed.</p>
                  </div>
                </div>
              </div>
            </TabsContent>
            <TabsContent value="reviews" className="py-6 space-y-6">
              {provider.reviews?.length === 0 ? (
                <div className="text-center py-12 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                  <p className="text-slate-500">No reviews yet for this provider.</p>
                </div>
              ) : (
                <div className="space-y-6">
                  {provider.reviews?.map((review: any) => (
                    <div key={review.id} className="space-y-2 pb-6 border-b border-slate-100 last:border-0">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <div className="flex">
                            {[1, 2, 3, 4, 5].map((star) => (
                              <Star
                                key={star}
                                className={`w-3 h-3 ${star <= review.rating ? 'text-amber-400 fill-amber-400' : 'text-slate-200'}`}
                              />
                            ))}
                          </div>
                          <span className="text-sm font-bold">Verified Patient</span>
                        </div>
                        <span className="text-xs text-slate-400">{new Date(review.created_at).toLocaleDateString()}</span>
                      </div>
                      <p className="text-slate-600 text-sm">{review.comment}</p>
                    </div>
                  ))}
                </div>
              )}
            </TabsContent>
          </Tabs>
        </div>

        {/* Right Column: Booking Card */}
        <div className="space-y-6">
          <Card className="sticky top-24 border-slate-200 shadow-lg">
            <CardHeader>
              <CardTitle>Book a Consultation</CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="flex items-center justify-between p-4 bg-primary/5 rounded-xl border border-primary/10">
                <span className="text-slate-600 font-medium">Consultation Fee</span>
                <span className="text-2xl font-bold text-primary">${provider.consultation_fee}</span>
              </div>

              <div className="space-y-3">
                <h4 className="text-sm font-semibold text-slate-500 uppercase tracking-wider">Available Formats</h4>
                <div className="grid grid-cols-3 gap-2">
                  <div className="flex flex-col items-center gap-1 p-2 rounded-lg border border-slate-100 bg-slate-50">
                    <Video className="w-4 h-4 text-slate-600" />
                    <span className="text-[10px] font-medium">Video</span>
                  </div>
                  <div className="flex flex-col items-center gap-1 p-2 rounded-lg border border-slate-100 bg-slate-50">
                    <Mic className="w-4 h-4 text-slate-600" />
                    <span className="text-[10px] font-medium">Voice</span>
                  </div>
                  <div className="flex flex-col items-center gap-1 p-2 rounded-lg border border-slate-100 bg-slate-50">
                    <MessageSquare className="w-4 h-4 text-slate-600" />
                    <span className="text-[10px] font-medium">Text</span>
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                {provider.is_available_urgently && (
                  <Button
                    className="w-full bg-green-600 hover:bg-green-700 h-12 text-base font-bold"
                    onClick={() => setIsBookingOpen(true)}
                  >
                    <AlertCircle className="w-5 h-5 mr-2" />
                    Consult Now (Immediate)
                  </Button>
                )}
                {provider.accepting_scheduled_bookings !== false ? (
                  <Button
                    variant={provider.is_available_urgently ? 'outline' : 'default'}
                    className="w-full h-12 text-base font-bold"
                    onClick={() => setIsBookingOpen(true)}
                  >
                    <CalendarDays className="w-5 h-5 mr-2" />
                    Schedule Appointment
                  </Button>
                ) : (
                  !provider.is_available_urgently && (
                    <div className="flex items-center justify-center gap-2 h-12 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-400">
                      Not accepting bookings right now
                    </div>
                  )
                )}
              </div>

              <p className="text-[10px] text-center text-slate-400">
                Secure payment via Stripe. Insurance receipt provided after consultation.
              </p>
            </CardContent>
          </Card>

          <div className="p-4 bg-amber-50 rounded-xl border border-amber-100 flex gap-3">
            <AlertCircle className="w-5 h-5 text-amber-600 shrink-0" />
            <p className="text-xs text-amber-800 leading-relaxed">
              If you are experiencing a medical emergency, please call 911 immediately or visit your nearest emergency department.
            </p>
          </div>
        </div>
      </div>

      <BookingDialog 
        provider={provider} 
        isOpen={isBookingOpen} 
        onClose={() => setIsBookingOpen(false)} 
      />
    </div>
  );
}
