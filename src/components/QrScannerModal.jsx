import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';

export function extractRockolaTokenFromScan(rawValue) {
  const clean = String(rawValue || '').trim();
  if (!clean) return '';

  if (/^https?:\/\//i.test(clean) || clean.includes('/musica')) {
    try {
      const normalizedUrl = clean.startsWith('/') ? `https://lemalua.com${clean}` : clean;
      const u = new URL(normalizedUrl);
      const qsToken = (u.searchParams.get('token') || u.searchParams.get('rockola') || '').trim();
      if (/^[A-Za-z0-9_-]{8,160}$/.test(qsToken)) return qsToken;

      const match = u.pathname.match(/\/musica\/([A-Za-z0-9_-]{8,160})\/?$/i);
      if (match?.[1]) return match[1];
    } catch {
      // fallback regex
    }
    const regexMatch = clean.match(/\/musica\/([A-Za-z0-9_-]{8,160})/i);
    if (regexMatch?.[1]) return regexMatch[1];
  }

  if (/^[A-Za-z0-9_-]{8,160}$/.test(clean)) {
    return clean;
  }

  return '';
}

export default function QrScannerModal({ open, onClose, onDetected }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const detectedRef = useRef(false);

  const [cameraError, setCameraError] = useState('');
  const [cameraReady, setCameraReady] = useState(false);
  const [manualInput, setManualInput] = useState('');
  const [manualError, setManualError] = useState('');

  useEffect(() => {
    if (!open) return undefined;

    let cancelled = false;
    detectedRef.current = false;
    setCameraError('');
    setCameraReady(false);
    setManualError('');

    const stopStream = () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => {
          try {
            track.stop();
          } catch {
            // ignore
          }
        });
        streamRef.current = null;
      }
    };

    const startCamera = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraError('Tu navegador no permite abrir la cámara desde esta vista. Pega el enlace o código debajo.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        video.setAttribute('playsinline', 'true');
        await video.play().catch(() => {});
        if (!cancelled) {
          setCameraReady(true);
        }

        let lastScanMs = 0;
        const tick = (nowMs) => {
          if (cancelled || detectedRef.current) return;
          const v = videoRef.current;
          const c = canvasRef.current;
          if (v && c && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0 && nowMs - lastScanMs >= 160) {
            lastScanMs = nowMs;
            const targetWidth = Math.min(640, v.videoWidth);
            const scale = targetWidth / v.videoWidth;
            const targetHeight = Math.max(1, Math.round(v.videoHeight * scale));
            if (c.width !== targetWidth || c.height !== targetHeight) {
              c.width = targetWidth;
              c.height = targetHeight;
            }
            const ctx = c.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, targetWidth, targetHeight);
              const imgData = ctx.getImageData(0, 0, targetWidth, targetHeight);
              const code = jsQR(imgData.data, imgData.width, imgData.height, {
                inversionAttempts: 'dontInvert',
              });
              if (code?.data) {
                const token = extractRockolaTokenFromScan(code.data);
                if (token) {
                  detectedRef.current = true;
                  stopStream();
                  onDetected?.(token);
                  return;
                }
              }
            }
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      } catch (err) {
        if (cancelled) return;
        const msg =
          err?.name === 'NotAllowedError'
            ? 'Permiso de cámara denegado. Habilita la cámara para Lemalua o pega el enlace abajo.'
            : 'No pudimos acceder a la cámara trasera. Puedes pegar el enlace o código del QR abajo.';
        setCameraError(msg);
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [open, onDetected]);

  if (!open) return null;

  const handleManualSubmit = (e) => {
    e.preventDefault();
    const token = extractRockolaTokenFromScan(manualInput);
    if (!token) {
      setManualError('El enlace o código no corresponde a un QR de rockola válido.');
      return;
    }
    setManualError('');
    setManualInput('');
    onDetected?.(token);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-md bg-[#1a1c1c] border border-[#e9c176]/75 rounded-2xl p-4 sm:p-5 space-y-3.5 shadow-2xl">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[11px] uppercase tracking-widest text-[#e9c176] font-bold">
              📷 Escanear QR de tu mesa
            </p>
            <h2 className="font-headline-sm text-lg text-[#ffdea5] mt-0.5">
              Conéctate sin salir de Lemalua
            </h2>
          </div>
          <button
            type="button"
            aria-label="Cerrar escáner"
            onClick={onClose}
            className="text-sm text-[#c4c7c7] hover:text-white px-2 py-1"
          >
            ✕
          </button>
        </div>

        <div className="relative w-full aspect-square max-h-72 rounded-2xl overflow-hidden bg-[#0d0e0f] border border-[#444748]/80 flex items-center justify-center">
          {cameraError ? (
            <div className="p-4 text-center text-xs text-amber-200 space-y-2">
              <p className="text-2xl">📵</p>
              <p>{cameraError}</p>
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className="w-full h-full object-cover"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-6 border-2 border-[#e9c176]/85 rounded-2xl shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]"
              />
              {!cameraReady && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-xs text-[#ffdea5]">
                  Activando cámara...
                </div>
              )}
            </>
          )}
          <canvas ref={canvasRef} className="hidden" />
        </div>

        <form onSubmit={handleManualSubmit} className="space-y-2 pt-1 border-t border-[#444748]/50">
          <label className="block text-[11px] text-[#c4c7c7]">
            ¿Prefieres pegar el enlace o código del QR?
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              placeholder="https://lemalua.com/musica/..."
              className="flex-1 min-w-0 bg-[#121414] border border-[#444748] focus:border-[#e9c176] rounded-xl px-3 py-2 text-xs text-[#e3e2e2] placeholder-[#8e9192] outline-none"
            />
            <button
              type="submit"
              className="shrink-0 px-3.5 py-2 rounded-xl bg-[#e9c176] text-[#261900] text-xs font-bold hover:bg-[#ffdea5] transition"
            >
              Entrar
            </button>
          </div>
          {manualError && <p className="text-[11px] text-rose-300">{manualError}</p>}
        </form>
      </div>
    </div>
  );
}
