import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import DailyIframe from '@daily-co/daily-js';
import { supabase } from '@/src/lib/supabase';
import { useAuth } from '@/src/lib/auth-context';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Loader2,
  PhoneOff,
  Video,
  VideoOff,
  Mic,
  MicOff,
  FileText,
  User,
  Clock,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import PrescriptionWriter from '@/src/components/provider/PrescriptionWriter';

export default function ConsultationRoom() {
  const { appointmentId } = useParams<{ appointmentId: string }>();
  const { user, role } = useAuth();
  const navigate = useNavigate();
  const containerRef = useRef<HTMLDivElement>(null);

  const [loading, setLoading] = useState(true);
  const [appointment, setAppointment] = useState<any>(null);
  const [callFrame, setCallFrame] = useState<any>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [showPrescriptionWriter, setShowPrescriptionWriter] = useState(false);

  // ── post-call prescription prompt (provider only) ─────────────────────────
  const [showRxPrompt, setShowRxPrompt] = useState(false);

  useEffect(() => {
    if (appointmentId) fetchAppointmentAndJoin();
    return () => {
      if (callFrame) callFrame.destroy();
    };
  }, [appointmentId]);

  const fetchAppointmentAndJoin = async () => {
    try {
      const { data, error } = await supabase
        .from('appointments')
        .select('*, provider_profiles(*), patient_profiles(*)')
        .eq('id', appointmentId)
        .single();

      if (error) throw error;
      setAppointment(data);

      const response = await fetch('/api/daily/create-room', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appointmentId }),
      });
      const { url, patientToken, providerToken } = await response.json();

      const frame = DailyIframe.createFrame(containerRef.current!, {
        iframeStyle: {
          width: '100%',
          height: '100%',
          border: '0',
          borderRadius: '12px',
        },
        showLeaveButton: false,
        showFullscreenButton: true,
      });

      setCallFrame(frame);

      await frame.join({
        url,
        token: role === 'provider' ? providerToken : patientToken,
      });

      setLoading(false);

      frame.on('left-meeting', () => {
        handleEndCall();
      });

    } catch (error: any) {
      toast.error('Failed to join consultation');
      navigate(-1);
    }
  };

  const toggleAudio = () => {
    callFrame.setLocalAudio(!isMuted);
    setIsMuted(!isMuted);
  };

  const toggleVideo = () => {
    callFrame.setLocalVideo(!isVideoOff);
    setIsVideoOff(!isVideoOff);
  };

  const handleEndCall = async () => {
    if (callFrame) await callFrame.leave();

    // Mark consultation as ended
    if (role === 'provider') {
      await supabase
        .from('consultations')
        .update({ ended_at: new Date().toISOString() })
        .eq('appointment_id', appointmentId);
    }

    toast.success('Consultation ended');

    if (role === 'provider') {
      // Show prescription prompt instead of navigating immediately
      setShowRxPrompt(true);
    } else {
      navigate('/patient/dashboard');
    }
  };

  // ── prescription prompt handlers ──────────────────────────────────────────
  const skipPrescription = () => {
    navigate('/provider/dashboard');
  };

  const goToPrescriptionWorkspace = () => {
    navigate(`/provider/prescription/new/${appointmentId}`);
  };

  // ── loading screen ────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center h-screen space-y-4">
        <Loader2 className="w-12 h-12 animate-spin text-primary" />
        <p className="text-slate-500 font-medium">Connecting to secure consultation room...</p>
      </div>
    );
  }

  // ── post-call prescription prompt ─────────────────────────────────────────
  if (showRxPrompt) {
    const patientName = appointment?.patient_profiles?.full_name ?? 'the patient';
    return (
      <div className="min-h-screen bg-slate-900/95 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-8 text-center space-y-6">
          {/* Icon */}
          <div className="w-20 h-20 bg-primary/10 rounded-full flex items-center justify-center mx-auto">
            <FileText className="w-10 h-10 text-primary" />
          </div>

          {/* Heading */}
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Consultation Ended</h2>
            <p className="text-slate-500 mt-2">
              Would you like to issue a prescription for{' '}
              <span className="font-semibold text-slate-700">{patientName}</span>?
            </p>
          </div>

          {/* Actions */}
          <div className="flex flex-col gap-3">
            <Button
              size="lg"
              className="w-full bg-primary hover:bg-primary/90 text-white"
              onClick={goToPrescriptionWorkspace}
            >
              <CheckCircle2 className="w-5 h-5 mr-2" />
              Yes, Issue a Prescription
            </Button>
            <Button
              size="lg"
              variant="outline"
              className="w-full text-slate-600"
              onClick={skipPrescription}
            >
              <XCircle className="w-5 h-5 mr-2 text-slate-400" />
              No, Complete Without Prescription
            </Button>
          </div>

          <p className="text-xs text-slate-400">
            You can also issue prescriptions later from the Prescriptions page.
          </p>
        </div>
      </div>
    );
  }

  // ── main consultation room ────────────────────────────────────────────────
  return (
    <div className="h-[calc(100vh-2rem)] flex flex-col gap-4">
      {/* Header */}
      <div className="flex items-center justify-between bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
        <div className="flex items-center gap-4">
          <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center text-primary">
            <User className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-bold">
              {role === 'provider'
                ? appointment?.patient_profiles?.full_name
                : appointment?.provider_profiles?.full_name}
            </h2>
            <p className="text-xs text-slate-500 flex items-center gap-1">
              <Clock className="w-3 h-3" />
              Consultation in progress
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" onClick={toggleAudio}>
            {isMuted ? <MicOff className="text-destructive" /> : <Mic />}
          </Button>
          <Button variant="outline" size="icon" onClick={toggleVideo}>
            {isVideoOff ? <VideoOff className="text-destructive" /> : <Video />}
          </Button>
          {role === 'provider' && (
            <Button variant="outline" onClick={() => setShowPrescriptionWriter(true)}>
              <FileText className="w-4 h-4 mr-2" />
              Write Prescription
            </Button>
          )}
          <Button variant="destructive" onClick={handleEndCall}>
            <PhoneOff className="w-4 h-4 mr-2" />
            End Call
          </Button>
        </div>
      </div>

      {/* Main Area */}
      <div className="flex-1 flex gap-4 overflow-hidden">
        {/* Video Container */}
        <div
          className="flex-1 bg-slate-900 rounded-xl overflow-hidden relative"
          ref={containerRef}
        />

        {/* Sidebar — Patient Info (provider only) */}
        {role === 'provider' && (
          <aside className="w-80 flex flex-col gap-4">
            <Card className="flex-1 border-slate-200 overflow-hidden flex flex-col">
              <CardHeader className="bg-slate-50 border-b py-3">
                <CardTitle className="text-sm font-bold uppercase tracking-wider text-slate-500">
                  Patient Profile
                </CardTitle>
              </CardHeader>
              <CardContent className="p-4 space-y-6 overflow-y-auto">
                <div className="space-y-1">
                  <p className="text-xs text-slate-400 font-medium">Full Name</p>
                  <p className="font-bold">{appointment?.patient_profiles?.full_name}</p>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <p className="text-xs text-slate-400 font-medium">DOB</p>
                    <p className="text-sm font-medium">{appointment?.patient_profiles?.date_of_birth}</p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs text-slate-400 font-medium">Province</p>
                    <p className="text-sm font-medium">{appointment?.patient_profiles?.province}</p>
                  </div>
                </div>
                <div className="space-y-1">
                  <p className="text-xs text-slate-400 font-medium">Health Card</p>
                  <p className="text-sm font-mono bg-slate-100 p-1 rounded text-center">
                    {appointment?.patient_profiles?.health_card_number || 'Not provided'}
                  </p>
                </div>
                <div className="pt-4 border-t border-slate-100 space-y-2">
                  <p className="text-xs text-slate-400 font-medium">Emergency Contact</p>
                  <p className="text-sm font-bold">{appointment?.patient_profiles?.emergency_contact_name}</p>
                  <p className="text-sm text-slate-600">{appointment?.patient_profiles?.emergency_contact_phone}</p>
                </div>
              </CardContent>
            </Card>
          </aside>
        )}
      </div>

      {/* Prescription Writer Modal (mid-call quick write) */}
      {role === 'provider' && (
        <PrescriptionWriter
          isOpen={showPrescriptionWriter}
          onClose={() => setShowPrescriptionWriter(false)}
          appointment={appointment}
        />
      )}
    </div>
  );
}
