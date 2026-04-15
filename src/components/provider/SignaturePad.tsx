/**
 * SignaturePad
 *
 * Provider signature widget with two modes:
 *   Draw  — canvas-based freehand drawing (mouse + touch)
 *   Upload — file picker for a pre-existing signature image
 *
 * Calls onChange(dataUrl) whenever the signature changes, or onChange(null) on clear.
 * The dataUrl is a PNG base64 string that can be embedded directly in the PDF and preview.
 */

import { useRef, useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { PenLine, Upload, Trash2 } from 'lucide-react';

// Internal canvas resolution (drawing space). CSS scales this to 100% width.
const CANVAS_W = 600;
const CANVAS_H = 150;

interface Props {
  value: string | null;
  onChange: (dataUrl: string | null) => void;
}

export default function SignaturePad({ value, onChange }: Props) {
  const canvasRef   = useRef<HTMLCanvasElement>(null);
  const isDrawing   = useRef(false);
  const lastPos     = useRef<{ x: number; y: number } | null>(null);

  const [mode, setMode]           = useState<'draw' | 'upload'>('draw');
  const [canvasHasStrokes, setCanvasHasStrokes] = useState(false);

  // ── init canvas context style ──────────────────────────────────────────────
  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    ctx.strokeStyle = '#1e293b';
    ctx.fillStyle   = '#1e293b';
    ctx.lineWidth   = 2.2;
    ctx.lineCap     = 'round';
    ctx.lineJoin    = 'round';
  }, []);

  // ── coordinate helper (handles CSS ↔ canvas pixel scaling) ────────────────
  const getPos = (e: React.MouseEvent | React.TouchEvent) => {
    const canvas = canvasRef.current!;
    const rect   = canvas.getBoundingClientRect();
    const scaleX = CANVAS_W / rect.width;
    const scaleY = CANVAS_H / rect.height;
    if ('touches' in e) {
      return {
        x: (e.touches[0].clientX - rect.left) * scaleX,
        y: (e.touches[0].clientY - rect.top)  * scaleY,
      };
    }
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top)  * scaleY,
    };
  };

  // ── drawing handlers ───────────────────────────────────────────────────────
  const onStart = (e: React.MouseEvent | React.TouchEvent) => {
    e.preventDefault();
    const canvas = canvasRef.current!;
    const ctx    = canvas.getContext('2d')!;
    const pos    = getPos(e);
    // paint a dot so a single tap leaves a mark
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 1.1, 0, 2 * Math.PI);
    ctx.fill();
    lastPos.current  = pos;
    isDrawing.current = true;
    setCanvasHasStrokes(true);
  };

  const onMove = (e: React.MouseEvent | React.TouchEvent) => {
    if (!isDrawing.current) return;
    e.preventDefault();
    const canvas = canvasRef.current!;
    const ctx    = canvas.getContext('2d')!;
    const pos    = getPos(e);
    if (lastPos.current) {
      ctx.beginPath();
      ctx.moveTo(lastPos.current.x, lastPos.current.y);
      ctx.lineTo(pos.x, pos.y);
      ctx.stroke();
    }
    lastPos.current = pos;
  };

  const onEnd = () => {
    if (!isDrawing.current) return;
    isDrawing.current = false;
    lastPos.current   = null;
    // export after every completed stroke
    onChange(canvasRef.current!.toDataURL('image/png'));
  };

  // ── clear canvas ──────────────────────────────────────────────────────────
  const clearCanvas = () => {
    const canvas = canvasRef.current!;
    const ctx    = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    setCanvasHasStrokes(false);
    onChange(null);
  };

  // ── file upload ───────────────────────────────────────────────────────────
  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => onChange((ev.target?.result as string) ?? null);
    reader.readAsDataURL(file);
    e.target.value = ''; // allow re-selecting the same file
  };

  // ── which panel is showing a value ────────────────────────────────────────
  const hasUploadValue = mode === 'upload' && !!value;

  return (
    <div className="space-y-3">

      {/* ── mode toggle ── */}
      <div className="flex items-center gap-1 bg-slate-100 rounded-lg p-1 w-fit">
        {(['draw', 'upload'] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
              mode === m
                ? 'bg-white shadow-sm text-slate-900'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            {m === 'draw' ? <PenLine className="w-3.5 h-3.5" /> : <Upload className="w-3.5 h-3.5" />}
            {m === 'draw' ? 'Draw' : 'Upload'}
          </button>
        ))}
      </div>

      {/* ── Draw mode ── */}
      {mode === 'draw' && (
        <div className="space-y-2">
          <div className="relative border-2 border-dashed border-slate-300 rounded-lg overflow-hidden bg-white hover:border-primary/40 transition-colors">
            {/* Signature baseline guide */}
            <div
              className="absolute left-3 right-3 border-b border-slate-200 pointer-events-none"
              style={{ bottom: '32px' }}
            />
            <div className="absolute bottom-2 left-3 text-[10px] text-slate-300 pointer-events-none select-none font-mono">
              Sign here
            </div>

            <canvas
              ref={canvasRef}
              width={CANVAS_W}
              height={CANVAS_H}
              // touch-none stops browser scroll-capture while drawing
              className="w-full cursor-crosshair touch-none select-none block"
              style={{ height: '150px' }}
              onMouseDown={onStart}
              onMouseMove={onMove}
              onMouseUp={onEnd}
              onMouseLeave={onEnd}
              onTouchStart={onStart}
              onTouchMove={onMove}
              onTouchEnd={onEnd}
            />
          </div>

          <div className="flex items-center justify-between">
            {canvasHasStrokes || value ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={clearCanvas}
                className="text-slate-500 h-7 px-2 text-xs"
              >
                <Trash2 className="w-3.5 h-3.5 mr-1.5" />
                Clear
              </Button>
            ) : (
              <p className="text-xs text-slate-400">
                Use mouse or touchscreen to draw your signature.
              </p>
            )}
          </div>
        </div>
      )}

      {/* ── Upload mode ── */}
      {mode === 'upload' && (
        <div className="space-y-2">
          {hasUploadValue ? (
            <div className="relative border border-slate-200 rounded-lg p-4 bg-slate-50 flex items-center justify-center min-h-[100px]">
              <img
                src={value!}
                alt="Uploaded signature"
                className="max-h-[90px] max-w-full object-contain"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => onChange(null)}
                className="absolute top-2 right-2 h-7 w-7 text-slate-400 hover:text-destructive"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </div>
          ) : (
            <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 rounded-lg p-6 cursor-pointer hover:border-primary/40 hover:bg-slate-50 transition-colors min-h-[100px]">
              <Upload className="w-7 h-7 text-slate-300 mb-2" />
              <span className="text-sm font-medium text-slate-600">Click to upload signature image</span>
              <span className="text-xs text-slate-400 mt-1">PNG, JPG, SVG · transparent background preferred</span>
              <input type="file" accept="image/*" className="hidden" onChange={handleFile} />
            </label>
          )}
        </div>
      )}
    </div>
  );
}
