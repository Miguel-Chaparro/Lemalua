import React, { useCallback, useEffect, useRef, useState } from 'react';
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

function decodeQrFromImageElement(img, canvas) {
  const natW = img.naturalWidth || img.width || 0;
  const natH = img.naturalHeight || img.height || 0;
  if (!natW || !natH) return '';

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return '';

  const passes = [
    { maxDim: 1200, cropRatio: 1 },
    { maxDim: 720, cropRatio: 1 },
    { maxDim: 800, cropRatio: 0.65 },
  ];

  for (const pass of passes) {
    const srcW = Math.max(1, Math.round(natW * pass.cropRatio));
    const srcH = Math.max(1, Math.round(natH * pass.cropRatio));
    const srcX = Math.max(0, Math.round((natW - srcW) / 2));
    const srcY = Math.max(0, Math.round((natH - srcH) / 2));

    const longest = Math.max(srcW, srcH);
    const scale = longest > pass.maxDim ? pass.maxDim / longest : 1;
    const dstW = Math.max(1, Math.round(srcW * scale));
    const dstH = Math.max(1, Math.round(srcH * scale));

    canvas.width = dstW;
    canvas.height = dstH;
    ctx.drawImage(img, srcX, srcY, srcW, srcH, 0, 0, dstW, dstH);

    const imgData = ctx.getImageData(0, 0, dstW, dstH);
    const code = jsQR(imgData.data, imgData.width, imgData.height, {
      inversionAttempts: 'attemptBoth',
    });
    if (code?.data) {
      const token = extractRockolaTokenFromScan(code.data);
      if (token) return token;
    }
  }

  return '';
}

export default function QrScannerModal({ open, onClose, onDetected }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const detectedRef = useRef(false);
  const onDetectedRef = useRef(onDetected);
  const fileInputRef = useRef(null);

  const [cameraError, setCameraError] = useState('');
  const [cameraReady, setCameraReady] = useState(false);
  const [needsTapToPlay, setNeedsTapToPlay] = useState(false);
  const [photoScanning, setPhotoScanning] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [manualInput, setManualInput] = useState('');
  const [manualError, setManualError] = useState('');

  useEffect(() => {
    onDetectedRef.current = onDetected;
  }, [onDetected]);

  const stopStream = useCallback(() => {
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
    const video = videoRef.current;
    if (video) {
      try {
        video.pause();
      } catch {
        // ignore
      }
      video.srcObject = null;
      video.removeAttribute('src');
    }
  }, []);

  useEffect(() => {
    if (!open) return undefined;

    let cancelled = false;
    let removeVideoListeners = () => {};
    detectedRef.current = false;
    setCameraError('');
    setCameraReady(false);
    setNeedsTapToPlay(false);
    setPhotoScanning(false);
    setManualError('');

    const startCamera = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraError('Tu navegador no permite abrir la cámara desde esta vista. Toma una foto del QR o pega el enlace debajo.');
        return;
      }

      try {
        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' } },
            audio: false,
          });
        } catch (primaryErr) {
          if (primaryErr?.name === 'NotAllowedError' || primaryErr?.name === 'SecurityError') {
            throw primaryErr;
          }
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        const video = videoRef.current;
        if (!video) return;

        // Configure iOS WebKit playback attributes before attaching srcObject
        video.muted = true;
        video.defaultMuted = true;
        video.playsInline = true;
        video.autoplay = true;
        video.setAttribute('playsinline', '');
        video.setAttribute('webkit-playsinline', '');
        video.setAttribute('muted', '');
        video.setAttribute('autoplay', '');

        const markReadyIfHasDimensions = () => {
          if (cancelled) return;
          if (video.videoWidth > 0 && video.videoHeight > 0) {
            setCameraReady(true);
            if (!video.paused) {
              setNeedsTapToPlay(false);
            }
          }
        };

        video.addEventListener('loadeddata', markReadyIfHasDimensions);
        video.addEventListener('playing', markReadyIfHasDimensions);
        removeVideoListeners = () => {
          video.removeEventListener('loadeddata', markReadyIfHasDimensions);
          video.removeEventListener('playing', markReadyIfHasDimensions);
        };

        video.srcObject = stream;

        if (video.readyState < 1) {
          await new Promise((resolve) => {
            let settled = false;
            const finish = () => {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              video.removeEventListener('loadedmetadata', finish);
              resolve();
            };
            const timer = setTimeout(finish, 1500);
            video.addEventListener('loadedmetadata', finish);
          });
        }

        if (cancelled) return;

        try {
          await video.play();
        } catch {
          if (!cancelled) {
            setNeedsTapToPlay(true);
          }
        }

        if (cancelled) return;

        if (video.paused) {
          setNeedsTapToPlay(true);
        } else {
          markReadyIfHasDimensions();
        }

        let lastScanMs = 0;
        const tick = (nowMs) => {
          if (cancelled || detectedRef.current) return;
          const v = videoRef.current;
          const c = canvasRef.current;
          if (v && v.videoWidth > 0 && v.videoHeight > 0) {
            setCameraReady(true);
            if (!v.paused) {
              setNeedsTapToPlay(false);
            }
          }
          if (v && c && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0 && nowMs - lastScanMs >= 180) {
            lastScanMs = nowMs;
            const targetWidth = Math.min(560, v.videoWidth);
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
                inversionAttempts: 'attemptBoth',
              });
              if (code?.data) {
                const token = extractRockolaTokenFromScan(code.data);
                if (token) {
                  detectedRef.current = true;
                  stopStream();
                  onDetectedRef.current?.(token);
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
          err?.name === 'NotAllowedError' || err?.name === 'SecurityError'
            ? 'Permiso de cámara denegado. Habilita la cámara para Lemalua, toma una foto del QR o pega el enlace abajo.'
            : 'No pudimos acceder a la cámara trasera. Puedes tomar una foto del QR o pegar el enlace abajo.';
        setCameraError(msg);
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      removeVideoListeners();
      stopStream();
    };
  }, [open, retryKey, stopStream]);

  if (!open) return null;

  const handleManualPlay = async () => {
    const video = videoRef.current;
    if (!video) return;
    try {
      video.muted = true;
      video.playsInline = true;
      await video.play();
      setNeedsTapToPlay(false);
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        setCameraReady(true);
      }
    } catch {
      setNeedsTapToPlay(true);
    }
  };

  const handlePhotoCapture = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setManualError('');
    setPhotoScanning(true);

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      try {
        const canvas = canvasRef.current || document.createElement('canvas');
        const token = decodeQrFromImageElement(img, canvas);
        setPhotoScanning(false);
        if (token) {
          detectedRef.current = true;
          stopStream();
          onDetectedRef.current?.(token);
          return;
        }
        setManualError('No pudimos leer el código QR en la foto. Acerca un poco más la cámara e inténtalo de nuevo.');
      } catch {
        setPhotoScanning(false);
        setManualError('No se pudo procesar la foto del QR. Intenta tomar otra o pega el enlace.');
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setPhotoScanning(false);
      setManualError('No pudimos abrir la foto seleccionada. Intenta nuevamente.');
    };

    img.src = objectUrl;
  };

  const handleManualSubmit = (e) => {
    e.preventDefault();
    const token = extractRockolaTokenFromScan(manualInput);
    if (!token) {
      setManualError('El enlace o código no corresponde a un QR de rockola válido.');
      return;
    }
    setManualError('');
    setManualInput('');
    stopStream();
    onDetectedRef.current?.(token);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 flex items-end sm:items-center justify-center p-3 sm:p-4 safe-area-modal">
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

        <div className="relative w-full h-72 rounded-2xl overflow-hidden bg-[#0d0e0f] border border-[#444748]/80">
          {cameraError ? (
            <div className="h-full p-4 flex flex-col items-center justify-center text-center text-xs text-amber-200 space-y-2.5">
              <p className="text-2xl">📵</p>
              <p>{cameraError}</p>
              <button
                type="button"
                onClick={() => setRetryKey((k) => k + 1)}
                className="px-3 py-1.5 rounded-lg border border-[#e9c176]/60 text-[#ffdea5] font-semibold hover:bg-[#e9c176]/10 transition"
              >
                Reintentar cámara
              </button>
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                controls={false}
                disablePictureInPicture
                className="block w-full h-full object-cover"
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-6 border-2 border-[#e9c176]/85 rounded-2xl"
              />
              {needsTapToPlay ? (
                <div className="absolute inset-0 flex items-center justify-center bg-black/65 p-4">
                  <button
                    type="button"
                    onClick={handleManualPlay}
                    className="px-4 py-2.5 rounded-xl bg-[#e9c176] text-[#261900] text-xs font-bold shadow-lg hover:bg-[#ffdea5] transition"
                  >
                    ▶️ Tocar para activar la cámara
                  </button>
                </div>
              ) : (
                !cameraReady && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/60 text-xs text-[#ffdea5]">
                    Activando cámara...
                  </div>
                )
              )}
            </>
          )}
          <canvas ref={canvasRef} className="hidden" />
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handlePhotoCapture}
          className="hidden"
        />
        <button
          type="button"
          disabled={photoScanning}
          onClick={() => fileInputRef.current?.click()}
          className="w-full py-2.5 px-3 rounded-xl bg-[#26292a] border border-[#e9c176]/45 text-[#ffdea5] text-xs font-semibold hover:bg-[#313536] disabled:opacity-60 transition"
        >
          {photoScanning ? 'Leyendo QR de la foto...' : '📸 Tomar foto del QR'}
        </button>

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
