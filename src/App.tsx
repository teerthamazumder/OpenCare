import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from '@/src/lib/auth-context';
import ProtectedRoute from '@/src/components/auth/ProtectedRoute';
import { Toaster } from '@/components/ui/sonner';

// Layouts
import AuthLayout from '@/src/components/layouts/AuthLayout';
import PatientLayout from '@/src/components/layouts/PatientLayout';
import ProviderLayout from '@/src/components/layouts/ProviderLayout';
import AdminLayout from '@/src/components/layouts/AdminLayout';

// Pages
import Login from '@/src/pages/auth/Login';
import Register from '@/src/pages/auth/Register';
import Onboarding from '@/src/pages/provider/Onboarding';
import ProviderDashboard from '@/src/pages/provider/Dashboard';
import ProviderSchedule from '@/src/pages/provider/Schedule';
import ProviderPatients from '@/src/pages/provider/Patients';
import ProviderPrescriptions from '@/src/pages/provider/Prescriptions';
import ProviderEarnings from '@/src/pages/provider/Earnings';
import ApplicationReview from '@/src/pages/provider/ApplicationReview';
import PatientOnboarding from '@/src/pages/patient/Onboarding';
import PatientDashboard from '@/src/pages/patient/Dashboard';
import PatientAppointments from '@/src/pages/patient/Appointments';
import AppointmentDetail from '@/src/pages/patient/AppointmentDetail';
import PatientConsultations from '@/src/pages/patient/Consultations';
import PatientPrescriptions from '@/src/pages/patient/Prescriptions';
import AdminDashboard from '@/src/pages/admin/Dashboard';
import AdminUserManagement from '@/src/pages/admin/UserManagement';
import AdminRevenue from '@/src/pages/admin/Revenue';
import AdminPayoutRequests from '@/src/pages/admin/PayoutRequests';
import BrowseProviders from '@/src/pages/patient/BrowseProviders';
import ProviderProfile from '@/src/pages/patient/ProviderProfile';
import WaitingRoom from '@/src/pages/patient/WaitingRoom';
import ConsultationRoom from '@/src/pages/shared/ConsultationRoom';
import ProviderQueue from '@/src/pages/admin/ProviderQueue';
import ProviderPatientQueue from '@/src/pages/provider/PatientQueue';
import IssuePrescription from '@/src/pages/provider/IssuePrescription';
import PatientPayments from '@/src/pages/patient/Payments';

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Public Routes */}
          <Route element={<AuthLayout />}>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
          </Route>

          {/* Patient Routes */}
          <Route path="/patient" element={
            <ProtectedRoute allowedRoles={['patient']}>
              <PatientLayout />
            </ProtectedRoute>
          }>
            <Route path="dashboard" element={<PatientDashboard />} />
            <Route path="onboarding" element={<PatientOnboarding />} />
            <Route path="browse" element={<BrowseProviders />} />
            <Route path="provider/:id" element={<ProviderProfile />} />
            <Route path="waiting-room/:appointmentId" element={<WaitingRoom />} />
            <Route path="consultation/:appointmentId" element={<ConsultationRoom />} />
            <Route path="appointments" element={<PatientAppointments />} />
            <Route path="appointments/:id" element={<AppointmentDetail />} />
            <Route path="consultations" element={<PatientConsultations />} />
            <Route path="prescriptions" element={<PatientPrescriptions />} />
            <Route path="payments" element={<PatientPayments />} />
            <Route index element={<Navigate to="dashboard" replace />} />
          </Route>

          {/* Provider Routes */}
          <Route path="/provider" element={
            <ProtectedRoute allowedRoles={['provider']}>
              <ProviderLayout />
            </ProtectedRoute>
          }>
            <Route path="dashboard" element={<ProviderDashboard />} />
            <Route path="onboarding" element={<Onboarding />} />
            <Route path="consultation/:appointmentId" element={<ConsultationRoom />} />
            <Route path="schedule" element={<ProviderSchedule />} />
            <Route path="queue" element={<ProviderPatientQueue />} />
            <Route path="patients" element={<ProviderPatients />} />
            <Route path="prescriptions" element={<ProviderPrescriptions />} />
            <Route path="prescription/new/:appointmentId" element={<IssuePrescription />} />
            <Route path="earnings" element={<ProviderEarnings />} />
            <Route path="application-review" element={<ApplicationReview />} />
            <Route index element={<Navigate to="dashboard" replace />} />
          </Route>

          {/* Admin Routes */}
          <Route path="/admin" element={
            <ProtectedRoute allowedRoles={['admin']}>
              <AdminLayout />
            </ProtectedRoute>
          }>
            <Route path="dashboard" element={<AdminDashboard />} />
            <Route path="providers" element={<ProviderQueue />} />
            <Route path="users" element={<AdminUserManagement />} />
            <Route path="revenue" element={<AdminRevenue />} />
            <Route path="payouts" element={<AdminPayoutRequests />} />
            <Route path="settings" element={<div>Platform Settings</div>} />
            <Route index element={<Navigate to="dashboard" replace />} />
          </Route>

          {/* Root Redirect */}
          <Route path="/" element={<Navigate to="/login" replace />} />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </BrowserRouter>
      <Toaster position="top-right" />
    </AuthProvider>
  );
}
