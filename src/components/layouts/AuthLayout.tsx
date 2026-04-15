import { Outlet, Link } from 'react-router-dom';

export default function AuthLayout() {
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
      <div className="mb-8 text-center">
        <Link to="/" className="text-4xl font-bold text-primary tracking-tight">OpenCare</Link>
        <p className="text-slate-500 mt-2">Healthcare marketplace for everyone</p>
      </div>
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl shadow-slate-200/50 border border-slate-100 p-8">
        <Outlet />
      </div>
      <div className="mt-8 text-slate-400 text-sm">
        &copy; {new Date().getFullYear()} OpenCare. All rights reserved.
      </div>
    </div>
  );
}
