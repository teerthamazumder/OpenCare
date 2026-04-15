import { Outlet, Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/src/lib/auth-context';
import { supabase } from '@/src/lib/supabase';
import { Button } from '@/components/ui/button';
import {
  LayoutDashboard,
  Calendar,
  Users,
  FileText,
  DollarSign,
  LogOut,
  Menu,
  X,
  Clock
} from 'lucide-react';
import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';

export default function ProviderLayout() {
  const { signOut, user } = useAuth();
  const navigate = useNavigate();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [verificationStatus, setVerificationStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;

    const fetchVerificationStatus = async () => {
      const { data, error } = await supabase
        .from('provider_profiles')
        .select('verification_status')
        .eq('user_id', user.id)
        .maybeSingle();

      if (error) {
        console.error('Failed to fetch provider verification status:', error);
        setVerificationStatus(null);
        return;
      }

      setVerificationStatus(data?.verification_status ?? null);
    };

    fetchVerificationStatus();
  }, [user?.id]);

  const statusLabel =
    verificationStatus === 'approved' ? 'Verified Provider' :
    verificationStatus === 'pending'  ? 'Pending Review' :
    verificationStatus === 'rejected' ? 'Application Rejected' :
    'Provider';

  const statusColor =
    verificationStatus === 'approved' ? 'text-green-400' :
    verificationStatus === 'pending'  ? 'text-amber-400' :
    verificationStatus === 'rejected' ? 'text-red-400' :
    'text-slate-400';

  const handleSignOut = async () => {
    await signOut();
    navigate('/login');
  };

  const navItems = [
    { label: 'Dashboard', href: '/provider/dashboard', icon: LayoutDashboard },
    { label: 'Schedule', href: '/provider/schedule', icon: Calendar },
    { label: 'Patient Queue', href: '/provider/queue', icon: Clock },
    { label: 'My Patients', href: '/provider/patients', icon: Users },
    { label: 'Prescriptions', href: '/provider/prescriptions', icon: FileText },
    { label: 'Earnings', href: '/provider/earnings', icon: DollarSign },
  ];

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-64 bg-slate-900 text-slate-300 border-r border-slate-800 flex-col">
        <div className="p-6">
          <Link to="/provider/dashboard" className="text-2xl font-bold text-white">OpenCare</Link>
          <p className="text-xs text-slate-400 mt-1">Provider Portal</p>
        </div>

        <nav className="flex-1 px-4 space-y-1">
          {navItems.map((item) => (
            <Link
              key={item.href}
              to={item.href}
              className="flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-md hover:bg-slate-800 hover:text-white transition-colors"
            >
              <item.icon className="w-4 h-4" />
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="p-4 border-t border-slate-800">
          <div className="flex items-center gap-3 mb-4 px-2">
            <div className="w-8 h-8 rounded-full bg-slate-700 flex items-center justify-center text-white font-bold">
              {user?.email?.[0].toUpperCase()}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-white truncate">{user?.email}</p>
              <p className={`text-xs ${statusColor}`}>{statusLabel}</p>
            </div>
          </div>
          <Button
            variant="ghost"
            className="w-full justify-start text-slate-400 hover:text-white hover:bg-slate-800"
            onClick={handleSignOut}
          >
            <LogOut className="w-4 h-4 mr-2" />
            Sign Out
          </Button>
        </div>
      </aside>

      {/* Mobile Header */}
      <header className="md:hidden bg-slate-900 text-white p-4 flex items-center justify-between sticky top-0 z-50">
        <Link to="/provider/dashboard" className="text-xl font-bold">OpenCare</Link>
        <Button variant="ghost" size="icon" onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}>
          {isMobileMenuOpen ? <X /> : <Menu />}
        </Button>
      </header>

      {/* Mobile Menu Overlay */}
      <AnimatePresence>
        {isMobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0, x: -100 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -100 }}
            className="md:hidden fixed inset-0 top-[65px] bg-slate-900 z-40 p-4 text-slate-300"
          >
            <nav className="space-y-2">
              {navItems.map((item) => (
                <Link
                  key={item.href}
                  to={item.href}
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="flex items-center gap-3 px-4 py-3 text-base font-medium rounded-lg hover:bg-slate-800 hover:text-white"
                >
                  <item.icon className="w-5 h-5" />
                  {item.label}
                </Link>
              ))}
              <div className="pt-4 mt-4 border-t border-slate-800">
                <Button
                  variant="ghost"
                  className="w-full justify-start text-slate-400"
                  onClick={handleSignOut}
                >
                  <LogOut className="w-5 h-5 mr-3" />
                  Sign Out
                </Button>
              </div>
            </nav>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <main className="flex-1 p-4 md:p-8 overflow-auto">
        <div className="max-w-6xl mx-auto">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
