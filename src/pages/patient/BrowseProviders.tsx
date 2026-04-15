import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/src/lib/supabase';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  Search,
  Filter,
  Star,
  MapPin,
  Stethoscope,
  Clock,
  ChevronRight,
  Loader2,
  CalendarDays,
} from 'lucide-react';
import BookingDialog from '@/src/components/patient/BookingDialog';

export default function BrowseProviders() {
  const [providers, setProviders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [provinceFilter, setProvinceFilter] = useState('all');
  const [bookingProvider, setBookingProvider] = useState<any>(null);

  useEffect(() => {
    fetchProviders();
  }, [typeFilter, provinceFilter]);

  const fetchProviders = async () => {
    setLoading(true);
    try {
      let query = supabase
        .from('provider_profiles')
        .select('*, reviews(rating)')
        .eq('verification_status', 'approved');

      if (typeFilter !== 'all') {
        query = query.eq('provider_type', typeFilter);
      }

      if (provinceFilter !== 'all') {
        query = query.contains('province_licensed', [provinceFilter]);
      }

      const { data, error } = await query;
      if (error) throw error;

      const providersWithRating = data.map((p) => {
        const ratings = p.reviews?.map((r: any) => r.rating) || [];
        const avgRating =
          ratings.length > 0
            ? ratings.reduce((a: number, b: number) => a + b, 0) / ratings.length
            : 0;
        return { ...p, avgRating, reviewCount: ratings.length };
      });

      setProviders(providersWithRating);
    } catch (error: any) {
      console.error('Error fetching providers:', error);
    } finally {
      setLoading(false);
    }
  };

  const filteredProviders = providers.filter(
    (p) =>
      p.full_name.toLowerCase().includes(search.toLowerCase()) ||
      p.specialty.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Find a Provider</h1>
          <p className="text-slate-500">Connect with verified healthcare professionals</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="secondary" className="px-3 py-1">
            {filteredProviders.length} Providers Available
          </Badge>
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <Input
            placeholder="Search name or specialty..."
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger>
            <div className="flex items-center gap-2">
              <Stethoscope className="w-4 h-4 text-slate-400" />
              <SelectValue placeholder="Provider Type" />
            </div>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Types</SelectItem>
            <SelectItem value="doctor">Doctor</SelectItem>
            <SelectItem value="nurse_practitioner">Nurse Practitioner</SelectItem>
            <SelectItem value="registered_nurse">Registered Nurse</SelectItem>
            <SelectItem value="dietitian">Dietitian</SelectItem>
            <SelectItem value="mental_health_counselor">Mental Health Counselor</SelectItem>
            <SelectItem value="home_support_worker">Home Support Worker</SelectItem>
          </SelectContent>
        </Select>

        <Select value={provinceFilter} onValueChange={setProvinceFilter}>
          <SelectTrigger>
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-slate-400" />
              <SelectValue placeholder="Province" />
            </div>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Provinces</SelectItem>
            <SelectItem value="Newfoundland and Labrador">Newfoundland and Labrador</SelectItem>
            <SelectItem value="Nova Scotia">Nova Scotia</SelectItem>
            <SelectItem value="Ontario">Ontario</SelectItem>
            <SelectItem value="British Columbia">British Columbia</SelectItem>
            <SelectItem value="Alberta">Alberta</SelectItem>
            <SelectItem value="Quebec">Quebec</SelectItem>
            <SelectItem value="Manitoba">Manitoba</SelectItem>
            <SelectItem value="Saskatchewan">Saskatchewan</SelectItem>
          </SelectContent>
        </Select>

        <Button
          variant="outline"
          className="md:w-auto"
          onClick={() => {
            setSearch('');
            setTypeFilter('all');
            setProvinceFilter('all');
          }}
        >
          <Filter className="w-4 h-4 mr-2" />
          Clear Filters
        </Button>
      </div>

      {/* Provider Grid */}
      {loading ? (
        <div className="flex items-center justify-center h-64">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredProviders.length === 0 ? (
            <div className="col-span-full text-center py-20 bg-white rounded-2xl border border-dashed border-slate-300">
              <p className="text-slate-500">No providers found matching your criteria.</p>
              <Button
                variant="link"
                onClick={() => {
                  setSearch('');
                  setTypeFilter('all');
                  setProvinceFilter('all');
                }}
              >
                Clear all filters
              </Button>
            </div>
          ) : (
            filteredProviders.map((provider) => (
              <Card
                key={provider.id}
                className="group hover:shadow-md transition-all border-slate-200 overflow-hidden flex flex-col"
              >
                <CardHeader className="pb-4">
                  <div className="flex items-start justify-between">
                    <Avatar className="w-16 h-16 border-2 border-slate-100">
                      <AvatarImage src={provider.profile_photo_url} />
                      <AvatarFallback className="bg-primary/5 text-primary text-xl font-bold">
                        {provider.full_name[0]}
                      </AvatarFallback>
                    </Avatar>
                    {provider.is_available_urgently && (
                      <Badge className="bg-green-100 text-green-700 hover:bg-green-100 border-none flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />
                        Available Now
                      </Badge>
                    )}
                  </div>
                  <div className="mt-4">
                    <h3 className="text-lg font-bold group-hover:text-primary transition-colors">
                      {provider.full_name}
                    </h3>
                    <p className="text-sm text-primary font-medium capitalize">
                      {provider.provider_type.replace(/_/g, ' ')}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">{provider.specialty}</p>
                  </div>
                </CardHeader>

                <CardContent className="flex-1 space-y-3">
                  {/* Rating + experience */}
                  <div className="flex items-center gap-4 text-sm text-slate-600">
                    <div className="flex items-center gap-1">
                      <Star className="w-4 h-4 text-amber-400 fill-amber-400" />
                      <span className="font-semibold">{provider.avgRating.toFixed(1)}</span>
                      <span className="text-slate-400">({provider.reviewCount})</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <Clock className="w-4 h-4 text-slate-400" />
                      <span>{provider.years_of_experience}y exp</span>
                    </div>
                  </div>

                  {/* Bio snippet */}
                  {provider.bio && (
                    <p className="text-xs text-slate-500 leading-relaxed line-clamp-2">
                      {provider.bio}
                    </p>
                  )}

                  {/* Languages */}
                  <div className="flex flex-wrap gap-1">
                    {provider.languages_spoken.slice(0, 3).map((lang: string) => (
                      <Badge key={lang} variant="outline" className="text-[10px] font-normal py-0">
                        {lang}
                      </Badge>
                    ))}
                    {provider.languages_spoken.length > 3 && (
                      <span className="text-[10px] text-slate-400">
                        +{provider.languages_spoken.length - 3} more
                      </span>
                    )}
                  </div>

                  {/* Province */}
                  <div className="flex items-center gap-1 text-xs text-slate-500">
                    <MapPin className="w-3 h-3" />
                    <span className="truncate">{provider.province_licensed.join(', ')}</span>
                  </div>

                  {/* Availability label */}
                  <div className="flex items-center gap-1 text-xs text-slate-500">
                    <CalendarDays className="w-3 h-3" />
                    <span>
                      {provider.accepting_scheduled_bookings !== false
                        ? 'Accepting scheduled appointments'
                        : 'Scheduled bookings paused'}
                    </span>
                  </div>
                </CardContent>

                <CardFooter className="pt-4 border-t border-slate-50 bg-slate-50/50 flex items-center justify-between gap-2">
                  <div className="text-sm shrink-0">
                    <span className="text-slate-500 text-xs">Fee from</span>
                    <p className="font-bold text-slate-900">${provider.consultation_fee}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        console.log('[BrowseProviders] Book Now — provider.id:', provider.id, 'user_id:', provider.user_id);
                        setBookingProvider(provider);
                      }}
                    >
                      Book Now
                    </Button>
                    <Button asChild size="sm">
                      <Link
                        to={`/patient/provider/${provider.id}`}
                        onClick={() => console.log('[BrowseProviders] View Profile — navigating to id:', provider.id)}
                      >
                        View Profile
                        <ChevronRight className="w-4 h-4 ml-1" />
                      </Link>
                    </Button>
                  </div>
                </CardFooter>
              </Card>
            ))
          )}
        </div>
      )}

      {/* Booking dialog — triggered directly from card */}
      {bookingProvider && (
        <BookingDialog
          provider={bookingProvider}
          isOpen={!!bookingProvider}
          onClose={() => setBookingProvider(null)}
        />
      )}
    </div>
  );
}
