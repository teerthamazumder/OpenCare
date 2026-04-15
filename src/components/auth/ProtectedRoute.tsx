import * as React from "react"
import { Navigate } from 'react-router-dom';
import { useAuth } from '@/src/lib/auth-context';
import { UserRole } from '@/src/types/database';
import { Button } from '@/components/ui/button';

interface ProtectedRouteProps {
  children: React.ReactNode;
  allowedRoles?: UserRole[];
}

export default function ProtectedRoute({ children, allowedRoles }: ProtectedRouteProps) {
  const { user, role, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center space-y-4">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
        <p className="text-slate-500 text-sm">Verifying your session...</p>
        <Button 
          variant="ghost" 
          size="sm" 
          className="mt-8 text-slate-400"
          onClick={() => window.location.reload()}
        >
          Taking too long? Click to refresh
        </Button>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles && role && !allowedRoles.includes(role)) {
    // Redirect to their own dashboard if they try to access a route they don't have permission for
    return <Navigate to={`/${role}/dashboard`} replace />;
  }

  return <>{children}</>;
}
