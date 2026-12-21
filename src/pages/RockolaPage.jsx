import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Link, useParams, useSearchParams, useNavigate } from 'react-router-dom';
import {
  getRockolaEstado,
  buscarYoutube,
  agregarCancionACola,
  priorizarCancionEnCola,
  siguienteCancionEnCola,
  comprarPaqueteCreditos,
  getCatalogoMesaQr,
  getCuentaDetalleQr,
  getInteraccionesMesa,
  enviarObsequioMesa,
  responderObsequioMesa,
  crearPedidoMesaQr,
  llamarMeseroMesaQr,
} from '../utils/rockolaApi';
import { createRockolaRealtimeClient } from '../utils/rockolaRealtime';
import {
  getPushSupportState,
  getExistingPushSubscription,
  syncExistingPushIfGranted,
  registerAndSubscribePush,
  unsubscribePushSession,
  showLocalSystemNotification,
  unlockClientAudio,
  triggerLiveAlertFeedback,
} from '../utils/rockolaPush';
import {
  GiftHeaderBanner,
  ROCKOLA_TOKEN_STORAGE_KEY,
} from '../components/GiftHeaderBanner';
import QrScannerModal from '../components/QrScannerModal';
import CuentaDetalleModal from '../components/CuentaDetalleModal';

const DEFAULT_CREDIT_PACKAGES = [
  {
    id: 'pack_1',
    nombre: '1 Crédito Musical',
    creditos: 1,
    precio: 1000,
    ahorro: 0,
    descripcion: 'Ideal para pedir una canción ahora',
    destacado: false,
    maximo: false,
  },
  {
    id: 'pack_5',
    nombre: 'Paquete 5 Créditos',
    creditos: 5,
    precio: 4000,
    ahorro: 1000,
    descripcion: 'Ahorras $1.000 frente al valor unitario',
    destacado: true,
    maximo: false,
  },
  {
    id: 'pack_12',
    nombre: 'Paquete 12 Créditos',
    creditos: 12,
    precio: 9000,
    ahorro: 3000,
    descripcion: 'Paquete máximo · Ahorras $3.000',
    destacado: false,
    maximo: true,
  },
];

const REACTION_OPTIONS = [
  { emoji: '❤️', label: 'Me encanta' },
  { emoji: '🔥', label: 'Temazo' },
  { emoji: '👏', label: 'Aplausos' },
  { emoji: '🎉', label: 'Fiesta' },
  { emoji: '😍', label: 'Brutal' },
  { emoji: '🍻', label: 'Salud' },
  { emoji: '🎄', label: 'Navidad' },
];

const DECEMBER_MUSIC_PRESETS = [
  { id: 'diciembre', emoji: '🎄', label: 'Música de Diciembre', query: 'musica de diciembre bailable' },
  { id: 'parranda', emoji: '🎺', label: 'Parranda Decembrina', query: 'parranda decembrina exitos' },
  { id: 'fin_ano', emoji: '🥂', label: 'Clásicos Fin de Año', query: 'clasicos diciembre fin de año bailable' },
  { id: 'villancicos', emoji: '✨', label: 'Navidad & Villancicos', query: 'musica navideña clasica' },
];

const MAX_FLOATING_PARTICLES = 45;
const SKIP_END_BUFFER_SEC = 30;
const LAST_ROCKOLA_TOKEN_KEY = 'lemalua_last_rockola_token';

function formatDuration(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function formatCOP(amount) {
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Number(amount) || 0);
}

function AudioSpectrum({ className = '' }) {
  const delays = ['0s', '0.18s', '0.35s', '0.12s', '0.28s'];
  const heights = ['h-3', 'h-4', 'h-3.5', 'h-4', 'h-2.5'];
  return (
    <span
      className={`inline-flex items-end gap-[2px] h-4 shrink-0 ${className}`}
      aria-label="Sonando"
    >
      {delays.map((delay, idx) => (
        <span
          key={delay}
          style={{ animationDelay: delay }}
          className={`w-[3px] ${heights[idx]} rounded-full bg-emerald-400 audio-spectrum-bar`}
        />
      ))}
    </span>
  );
}

export default function RockolaPage() {
  const { token: paramToken } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const qrToken = (paramToken || searchParams.get('token') || '').trim();
  const [qrScannerOpen, setQrScannerOpen] = useState(false);

  const [loading, setLoading] = useState(true);
  const [blockedInfo, setBlockedInfo] = useState(null);
  const [sesion, setSesion] = useState(null);
  const [colaData, setColaData] = useState({
    sonando_ahora: null,
    cola_tv: [],
    mis_canciones: [],
    creditos_disponibles: 0,
  });

  const [activeTab, setActiveTab] = useState('buscar'); // 'buscar' | 'cola' | 'mias' | 'creditos'
  const [queryInput, setQueryInput] = useState('');
  const [lastSearchQuery, setLastSearchQuery] = useState('');
  const searchInputRef = useRef(null);
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [submittingId, setSubmittingId] = useState(null);
  const [itemToPrioritize, setItemToPrioritize] = useState(null);
  const [prioritizingId, setPrioritizingId] = useState(null);
  const [confirmSkipOpen, setConfirmSkipOpen] = useState(false);
  const [skippingSong, setSkippingSong] = useState(false);
  const [skipDeadlineMs, setSkipDeadlineMs] = useState(null);
  const [skipSecondsLeft, setSkipSecondsLeft] = useState(0);
  const [packageToConfirm, setPackageToConfirm] = useState(null);
  const [buyingPackage, setBuyingPackage] = useState(false);
  const [feedback, setFeedback] = useState(null); // { type: 'ok' | 'err', text: string }
  const [wsStatus, setWsStatus] = useState('connecting');
  const wsStatusRef = useRef('connecting');
  const realtimeClientRef = useRef(null);
  const [reactionStats, setReactionStats] = useState({ songId: null, counts: {}, total: 0 });
  const [recentReactions, setRecentReactions] = useState([]);
  const [floatingParticles, setFloatingParticles] = useState([]);
  const [recentReactionToast, setRecentReactionToast] = useState(null);
  const [pulsingEmoji, setPulsingEmoji] = useState(null);
  const particleTimersRef = useRef([]);
  const toastTimerRef = useRef(null);
  const pulseTimerRef = useRef(null);
  const activeSongIdRef = useRef(null);

  // Web Push, alertas en vivo iOS/WebSocket, pedidos QR y obsequios entre mesas
  const [pushState, setPushState] = useState(() => ({
    ...getPushSupportState(),
    subscribed: false,
    loading: false,
  }));
  const [liveAlertsEnabled, setLiveAlertsEnabled] = useState(true);
  const liveAlertsEnabledRef = useRef(true);
  const [showPushPromptCard, setShowPushPromptCard] = useState(false);
  const [iosInstallModalOpen, setIosInstallModalOpen] = useState(false);
  const [copiedMesaLink, setCopiedMesaLink] = useState(false);
  const pushAutoAttemptedRef = useRef(false);
  const baseTitleRef = useRef(typeof document !== 'undefined' ? document.title : 'Lemalua');
  const titleRestoreTimerRef = useRef(null);
  const [liveAlertBanner, setLiveAlertBanner] = useState(null);
  const liveAlertTimerRef = useRef(null);

  const [catalogoMesa, setCatalogoMesa] = useState({
    categorias: [],
    productos: [],
    total: 0,
    loadingMore: false,
  });
  const [loadingCatalogo, setLoadingCatalogo] = useState(false);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogCatId, setCatalogCatId] = useState('');
  const [orderVisibleCount, setOrderVisibleCount] = useState(40);
  const [giftVisibleCount, setGiftVisibleCount] = useState(40);
  const catalogoLoadRunRef = useRef(0);

  // Tab Pedir a mi mesa + Llamado al mesero
  const [orderCart, setOrderCart] = useState({});
  const [orderNota, setOrderNota] = useState('');
  const [sendingOrder, setSendingOrder] = useState(false);
  const [orderSummaryOpen, setOrderSummaryOpen] = useState(false);
  const [callingWaiter, setCallingWaiter] = useState(false);
  const [waiterCooldownSec, setWaiterCooldownSec] = useState(0);

  // Tab Obsequiar a otra mesa
  const [interacciones, setInteracciones] = useState({
    mesas_activas: [],
    obsequios_recibidos: [],
    obsequios_enviados: [],
    mensajes_envio: [],
    mensajes_respuesta: [],
  });
  const [loadingInteracciones, setLoadingInteracciones] = useState(false);
  const [giftDestCuentaId, setGiftDestCuentaId] = useState('');
  const [cuentaDetalleOpen, setCuentaDetalleOpen] = useState(false);
  const [cuentaDetalleData, setCuentaDetalleData] = useState(null);
  const [cuentaDetalleLoading, setCuentaDetalleLoading] = useState(false);
  const [cuentaDetalleError, setCuentaDetalleError] = useState('');
  const [giftMensajeCodigo, setGiftMensajeCodigo] = useState('salud');
  const [giftCart, setGiftCart] = useState({});
  const [sendingGift, setSendingGift] = useState(false);
  const [replyingGiftId, setReplyingGiftId] = useState(null);
  const [incomingGiftModal, setIncomingGiftModal] = useState(null);

  const syncSkipDeadlineFromCola = useCallback((cola) => {
    const song = cola?.sonando_ahora;
    if (!song || !song.es_mi_mesa) {
      setSkipDeadlineMs(null);
      setSkipSecondsLeft(0);
      setConfirmSkipOpen(false);
      return;
    }
    let secs = 0;
    if (typeof song.skip_segundos_restantes === 'number') {
      secs = Math.max(0, Math.floor(song.skip_segundos_restantes));
    } else {
      const durSec = Number(song.duracion_seg) > 0 ? Number(song.duracion_seg) : 180;
      const startedMs = new Date(song.played_at || song.created_at || Date.now()).getTime();
      const safeStart = Number.isFinite(startedMs) ? startedMs : Date.now();
      const allowedEndMs = safeStart + Math.max(0, durSec - SKIP_END_BUFFER_SEC) * 1000;
      secs = Math.max(0, Math.floor((allowedEndMs - Date.now()) / 1000));
    }
    setSkipDeadlineMs(secs > 0 ? Date.now() + secs * 1000 : 0);
    setSkipSecondsLeft(secs);
    if (secs <= 0) {
      setConfirmSkipOpen(false);
    }
  }, []);

  useEffect(() => {
    if (!skipDeadlineMs || skipDeadlineMs <= Date.now()) {
      return undefined;
    }
    const tick = () => {
      const rem = Math.max(0, Math.ceil((skipDeadlineMs - Date.now()) / 1000));
      setSkipSecondsLeft(rem);
      if (rem <= 0) {
        setConfirmSkipOpen(false);
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [skipDeadlineMs]);

  const syncReactionStatsFromCola = useCallback((cola) => {
    const activeSongId = cola?.sonando_ahora?.id ? String(cola.sonando_ahora.id) : null;
    if (activeSongId !== activeSongIdRef.current) {
      activeSongIdRef.current = activeSongId;
      setRecentReactions([]);
    }
    if (!activeSongId) {
      setReactionStats({ songId: null, counts: {}, total: 0 });
      return;
    }
    const incoming = cola?.reacciones;
    setReactionStats((prev) => {
      if (incoming && (!incoming.song_id || String(incoming.song_id) === activeSongId)) {
        return {
          songId: activeSongId,
          counts: incoming.counts || {},
          total: Number(incoming.total) || 0,
        };
      }
      if (prev.songId === activeSongId) {
        return prev;
      }
      return { songId: activeSongId, counts: {}, total: 0 };
    });
  }, []);

  useEffect(() => {
    liveAlertsEnabledRef.current = liveAlertsEnabled;
  }, [liveAlertsEnabled]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleUnlock = () => unlockClientAudio();
    window.addEventListener('pointerdown', handleUnlock, { passive: true, once: true });
    return () => {
      window.removeEventListener('pointerdown', handleUnlock);
    };
  }, []);

  const showLiveAlert = useCallback((alertPayload) => {
    if (!alertPayload) return;
    setLiveAlertBanner({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ...alertPayload,
    });
    if (typeof document !== 'undefined' && alertPayload.title) {
      document.title = `🔔 ${alertPayload.title}`;
      if (titleRestoreTimerRef.current) clearTimeout(titleRestoreTimerRef.current);
      titleRestoreTimerRef.current = setTimeout(() => {
        document.title = baseTitleRef.current || 'Lemalua';
      }, 6500);
    }
    if (liveAlertTimerRef.current) clearTimeout(liveAlertTimerRef.current);
    liveAlertTimerRef.current = setTimeout(() => {
      setLiveAlertBanner(null);
    }, 6500);
  }, []);

  const spawnStreamParticles = useCallback((emoji, { count = 2, mesa = null } = {}) => {
    const batch = Array.from({ length: count }).map((_, idx) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${idx}`;
      const durationMs = 1750 + Math.round(Math.random() * 750);
      return {
        id,
        emoji,
        mesa: idx === 0 && mesa ? mesa : null,
        leftPct: Math.round(12 + Math.random() * 72),
        driftX: Math.round((Math.random() - 0.5) * 34),
        swayX: Math.round((Math.random() - 0.5) * 42),
        rot: Math.round((Math.random() - 0.5) * 28),
        scale: idx === 0 ? 1.05 + Math.random() * 0.25 : 0.8 + Math.random() * 0.3,
        durationMs,
      };
    });

    setFloatingParticles((prev) => [...prev, ...batch].slice(-MAX_FLOATING_PARTICLES));

    batch.forEach((p) => {
      const t = setTimeout(() => {
        setFloatingParticles((prev) => prev.filter((item) => item.id !== p.id));
        particleTimersRef.current = particleTimersRef.current.filter((timerId) => timerId !== t);
      }, p.durationMs + 120);
      particleTimersRef.current.push(t);
    });
  }, []);

  useEffect(() => {
    let active = true;
    getExistingPushSubscription().then((sub) => {
      if (!active) return;
      setPushState((prev) => ({
        ...prev,
        ...getPushSupportState(),
        subscribed: Boolean(sub),
      }));
    });
    return () => {
      active = false;
      particleTimersRef.current.forEach((t) => clearTimeout(t));
      particleTimersRef.current = [];
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
      if (liveAlertTimerRef.current) clearTimeout(liveAlertTimerRef.current);
      if (titleRestoreTimerRef.current) clearTimeout(titleRestoreTimerRef.current);
      if (typeof document !== 'undefined' && baseTitleRef.current) {
        document.title = baseTitleRef.current;
      }
    };
  }, []);

  const handleBlockedError = useCallback((err) => {
    const blockedCodes = new Set([
      'QR_TOKEN_REQUIRED',
      'QR_INVALIDO',
      'MESA_INACTIVA',
      'DOMINIO_NO_AUTORIZADO',
      'ROCKOLA_DESACTIVADA',
    ]);
    if (blockedCodes.has(err?.code) || err?.status === 401 || err?.status === 403) {
      try {
        sessionStorage.removeItem(ROCKOLA_TOKEN_STORAGE_KEY);
        localStorage.removeItem(LAST_ROCKOLA_TOKEN_KEY);
      } catch {
        // ignore
      }
      setBlockedInfo({
        code: err.code,
        message:
          err.branding?.mensaje_invitacion ||
          err.message ||
          'El acceso musical de esta mesa ya no está disponible.',
        empresaNombre: err.branding?.empresa_nombre || 'Lemalua',
      });
      setSesion(null);
      return true;
    }
    return false;
  }, []);

  const handleQrDetected = useCallback(
    (detectedToken) => {
      setQrScannerOpen(false);
      if (!detectedToken) return;
      setBlockedInfo(null);
      setFeedback(null);
      try {
        sessionStorage.setItem(ROCKOLA_TOKEN_STORAGE_KEY, detectedToken);
        localStorage.setItem(LAST_ROCKOLA_TOKEN_KEY, detectedToken);
      } catch {
        // ignore
      }
      navigate(`/musica/${encodeURIComponent(detectedToken)}`, { replace: true });
    },
    [navigate]
  );

  const refreshAll = useCallback(
    async ({ silent = false } = {}) => {
      if (!qrToken) {
        let savedToken = '';
        try {
          savedToken = (localStorage.getItem(LAST_ROCKOLA_TOKEN_KEY) || '').trim();
        } catch {
          savedToken = '';
        }
        if (/^[A-Za-z0-9_-]{8,160}$/.test(savedToken)) {
          navigate(`/musica/${encodeURIComponent(savedToken)}`, { replace: true });
          return;
        }
        setBlockedInfo({
          code: 'QR_TOKEN_REQUIRED',
          message:
            'Escanea el código QR de tu mesa en Lemalua para desbloquear la rockola y elegir la música de la noche.',
          empresaNombre: 'Lemalua',
        });
        setLoading(false);
        return;
      }

      if (!silent) setLoading(true);
      try {
        const estadoRes = await getRockolaEstado(qrToken);
        if (estadoRes?.sesion) {
          setSesion(estadoRes.sesion);
          try {
            sessionStorage.setItem(ROCKOLA_TOKEN_STORAGE_KEY, qrToken);
            localStorage.setItem(LAST_ROCKOLA_TOKEN_KEY, qrToken);
          } catch {
            // ignore
          }
        }
        if (estadoRes?.cola) {
          setColaData(estadoRes.cola);
          syncReactionStatsFromCola(estadoRes.cola);
          syncSkipDeadlineFromCola(estadoRes.cola);
        }
        setBlockedInfo(null);
      } catch (err) {
        if (!handleBlockedError(err) && !silent) {
          setFeedback({ type: 'err', text: err.message });
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [qrToken, handleBlockedError]
  );

  useEffect(() => {
    if (!qrToken) {
      refreshAll();
      return undefined;
    }

    // Carga inicial rápida mientras se establece el canal WebSocket
    refreshAll();

    const client = createRockolaRealtimeClient({
      token: qrToken,
      onStatusChange: (nextStatus) => {
        wsStatusRef.current = nextStatus;
        setWsStatus(nextStatus);
      },
      onSnapshot: (snap) => {
        if (snap?.sesion) setSesion(snap.sesion);
        if (snap?.cola) {
          setColaData(snap.cola);
          syncReactionStatsFromCola(snap.cola);
          syncSkipDeadlineFromCola(snap.cola);
        }
        setBlockedInfo(null);
        setLoading(false);
      },
      onTvQueueUpdated: (tvData) => {
        setColaData((prev) => ({
          ...prev,
          costo_prioridad: tvData.costo_prioridad ?? prev.costo_prioridad,
          prioridad_activa: tvData.prioridad_activa ?? null,
          televisor: tvData.televisor || prev.televisor,
          sonando_ahora: tvData.sonando_ahora ?? null,
          cola_tv: Array.isArray(tvData.cola_tv) ? tvData.cola_tv : [],
          puede_pasar_siguiente: tvData.puede_pasar_siguiente,
          reacciones: tvData.reacciones ?? prev.reacciones,
        }));
        syncReactionStatsFromCola(tvData);
        syncSkipDeadlineFromCola(tvData);
      },
      onReaction: (evt) => {
        if (!evt?.emoji) return;
        const incomingSongId = evt.song_id ? String(evt.song_id) : null;
        setReactionStats((prev) => ({
          songId: incomingSongId && incomingSongId !== 'now' ? incomingSongId : prev.songId,
          counts: evt.counts || prev.counts,
          total: evt.total !== undefined ? Number(evt.total) || 0 : prev.total,
        }));
        const mesaLabel = evt.es_mi_mesa ? 'Tu mesa' : (evt.referencia_mesa || 'Otra mesa');
        setRecentReactions((prev) =>
          [
            {
              id: evt.id || `${Date.now()}`,
              emoji: evt.emoji,
              mesa: mesaLabel,
              es_mi_mesa: Boolean(evt.es_mi_mesa),
            },
            ...prev,
          ].slice(0, 6)
        );
        if (!evt.es_mi_mesa) {
          spawnStreamParticles(evt.emoji, { count: 2, mesa: evt.referencia_mesa || 'Otra mesa' });
          if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
          setRecentReactionToast({
            id: evt.id || `${Date.now()}`,
            text: `${evt.referencia_mesa || 'Otra mesa'} ${evt.emoji}`,
          });
          toastTimerRef.current = setTimeout(() => {
            setRecentReactionToast(null);
          }, 2400);
        }
      },
      onReactionNotice: (notice) => {
        if (!notice?.emoji) return;
        if (liveAlertsEnabledRef.current) {
          triggerLiveAlertFeedback('reaction');
        }
        showLiveAlert({
          kind: 'reaction',
          title: `${notice.emoji} ¡A ${notice.referencia_mesa || 'otra mesa'} le gustó tu canción!`,
          text: `"${notice.song_titulo || 'Tu canción'}" recibió ${notice.emoji}`,
        });
      },
      onGiftReceived: (gift) => {
        if (!gift?.id) return;
        if (liveAlertsEnabledRef.current) {
          triggerLiveAlertFeedback('gift');
          void showLocalSystemNotification({
            title: `🎁 ¡${gift.referencia_origen || 'Otra mesa'} l@s invitó!`,
            body: `${gift.resumen_productos || 'Nuevo obsequio'}${gift.mensaje_envio_texto ? ` — "${gift.mensaje_envio_texto}"` : ''}`,
            tag: `gift-${gift.id}`,
            data: { type: 'gift_received', giftId: gift.id },
          });
        }
        if (typeof document !== 'undefined') {
          document.title = `🎁 ¡${gift.referencia_origen || 'Otra mesa'} l@s invitó!`;
          if (titleRestoreTimerRef.current) clearTimeout(titleRestoreTimerRef.current);
          titleRestoreTimerRef.current = setTimeout(() => {
            document.title = baseTitleRef.current || 'Lemalua';
          }, 8000);
        }
        setInteracciones((prev) => ({
          ...prev,
          obsequios_recibidos: [
            gift,
            ...(prev.obsequios_recibidos || []).filter((g) => Number(g.id) !== Number(gift.id)),
          ],
        }));
        setIncomingGiftModal(gift);
      },
      onGiftReplyReceived: (gift) => {
        if (!gift?.id) return;
        if (liveAlertsEnabledRef.current) {
          triggerLiveAlertFeedback('reply');
        }
        setInteracciones((prev) => ({
          ...prev,
          obsequios_enviados: (prev.obsequios_enviados || []).map((g) =>
            Number(g.id) === Number(gift.id) ? gift : g
          ),
        }));
        showLiveAlert({
          kind: 'reply',
          title: `🥂 ${gift.referencia_destino || 'La mesa'} respondió a tu obsequio`,
          text: gift.respuesta_texto || '¡Muchas gracias!',
        });
      },
      onOrderAccepted: (order) => {
        if (liveAlertsEnabledRef.current) {
          triggerLiveAlertFeedback('reply');
          void showLocalSystemNotification({
            title: '✅ ¡Tu pedido fue aceptado!',
            body: `${order?.resumen || 'Tu pedido'} ya fue cargado a tu mesa y va en camino.`,
            tag: `order-accepted-${order?.id || 'now'}`,
            data: { type: 'order_accepted', pedidoId: order?.id },
          });
        }
        showLiveAlert({
          kind: 'reply',
          title: '✅ ¡Tu pedido fue aceptado!',
          text: `${order?.resumen || 'Tu pedido'} ya fue cargado a tu mesa y va en camino.`,
        });
      },
      onOrderRejected: (order) => {
        if (liveAlertsEnabledRef.current) {
          triggerLiveAlertFeedback('reaction');
          void showLocalSystemNotification({
            title: 'ℹ️ Actualización sobre tu pedido',
            body: order?.motivo || `No pudimos confirmar "${order?.resumen || 'tu solicitud'}".`,
            tag: `order-rejected-${order?.id || 'now'}`,
            data: { type: 'order_rejected', pedidoId: order?.id },
          });
        }
        showLiveAlert({
          kind: 'reaction',
          title: 'ℹ️ Actualización sobre tu pedido',
          text: order?.motivo || `No pudimos confirmar "${order?.resumen || 'tu solicitud'}".`,
        });
      },
      onWaiterOnTheWay: (info) => {
        if (liveAlertsEnabledRef.current) {
          triggerLiveAlertFeedback('reply');
          void showLocalSystemNotification({
            title: '🙋 ¡Tu mesero va en camino!',
            body: info?.mensaje || 'Recibimos tu llamado en caja y barra.',
            tag: `waiter-ok-${info?.id || 'now'}`,
            data: { type: 'waiter_on_the_way', llamadoId: info?.id },
          });
        }
        showLiveAlert({
          kind: 'reply',
          title: '🙋 ¡Tu mesero va en camino!',
          text: info?.mensaje || 'Recibimos tu llamado en caja y barra.',
        });
      },
      onCuentaUpdated: (cuentaData) => {
        if (cuentaData?.cuenta || cuentaData?.creditos) {
          setSesion((prev) =>
            prev
              ? {
                  ...prev,
                  ...(cuentaData.cuenta
                    ? {
                        cuenta: {
                          ...prev.cuenta,
                          referencia_mesa:
                            cuentaData.cuenta.referencia_mesa ?? prev.cuenta?.referencia_mesa,
                          total_acumulado: cuentaData.cuenta.total_acumulado,
                        },
                      }
                    : {}),
                  ...(cuentaData.creditos ? { creditos: cuentaData.creditos } : {}),
                }
              : prev
          );
        }
        setColaData((prev) => ({
          ...prev,
          ...(cuentaData?.creditos?.disponibles !== undefined
            ? { creditos_disponibles: cuentaData.creditos.disponibles }
            : {}),
          ...(Array.isArray(cuentaData?.mis_canciones)
            ? { mis_canciones: cuentaData.mis_canciones }
            : {}),
        }));
      },
      onRevoked: (errPayload) => {
        handleBlockedError({
          code: errPayload?.code || 'MESA_INACTIVA',
          message: errPayload?.message,
          branding: errPayload?.branding,
          status: 403,
        });
      },
    });
    realtimeClientRef.current = client;

    return () => {
      client.close();
      realtimeClientRef.current = null;
    };
  }, [qrToken, refreshAll, handleBlockedError, syncReactionStatsFromCola, syncSkipDeadlineFromCola, spawnStreamParticles, showLiveAlert]);

  // Polling de respaldo SOLO si el WebSocket cayó en fallback y la pestaña está visible
  useEffect(() => {
    if (!qrToken || blockedInfo || wsStatus === 'connected') return undefined;

    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      refreshAll({ silent: true });
    }, 25000);

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && wsStatusRef.current !== 'connected') {
        refreshAll({ silent: true });
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [qrToken, blockedInfo, wsStatus, refreshAll]);

  const runSearchQuery = async (rawQuery) => {
    const q = String(rawQuery || '').trim();
    if (q.length < 2) {
      const esSpotify = sesion?.televisor?.tipo_conexion === 'spotify_connect';
      setFeedback({
        type: 'err',
        text: esSpotify
          ? 'Escribe el nombre de una canción, artista o pega un enlace de Spotify.'
          : 'Escribe el nombre de una canción, artista o pega un enlace de YouTube.',
      });
      return;
    }

    setSearching(true);
    setFeedback(null);
    setLastSearchQuery(q);
    setQueryInput('');
    searchInputRef.current?.blur();
    try {
      const data = await buscarYoutube(qrToken, q);
      setSearchResults(data.items || []);
      setHasSearched(true);
    } catch (err) {
      if (!handleBlockedError(err)) {
        setFeedback({ type: 'err', text: err.message || 'No se pudo realizar la búsqueda.' });
      }
    } finally {
      setSearching(false);
    }
  };

  const handleSearch = async (e) => {
    e.preventDefault();
    await runSearchQuery(queryInput);
  };

  const handlePedirCancion = async (video) => {
    if (!video || submittingId) return;
    setSubmittingId(video.youtube_video_id);
    setFeedback(null);
    try {
      const res = await agregarCancionACola(qrToken, video.youtube_video_id);
      const tvName = sesion?.televisor?.nombre || 'televisor';
      spawnStreamParticles('✨', { count: 2 });
      spawnStreamParticles('🎄', { count: 2 });
      setFeedback({
        type: 'ok',
        text: res.started_immediately
          ? `"${video.titulo}" empezó a sonar en ${tvName}.`
          : res.va_a_volver_a_sonar
            ? `"${video.titulo}" se agregó nuevamente al final de la cola (volverá a sonar).`
            : `"${video.titulo}" fue agregada al final de la cola en ${tvName}.`,
      });
      setSearchResults((prev) =>
        prev.map((item) =>
          item.youtube_video_id === video.youtube_video_id
            ? {
                ...item,
                ya_en_cola: true,
                veces_en_cola: (item.veces_en_cola || 0) + 1,
              }
            : item
        )
      );
      setSesion((prev) =>
        prev
          ? {
              ...prev,
              creditos: {
                ...prev.creditos,
                disponibles: res.creditos_disponibles,
              },
            }
          : prev
      );
      await refreshAll({ silent: true });
    } catch (err) {
      if (!handleBlockedError(err)) {
        setFeedback({ type: 'err', text: err.message || 'No se pudo agregar la canción.' });
      }
    } finally {
      setSubmittingId(null);
    }
  };

  const handleSendReaction = (emoji) => {
    const activeSong = colaData.sonando_ahora;
    if (!activeSong || !emoji) return;

    const songId = String(activeSong.id);
    spawnStreamParticles(emoji, { count: 3 });

    setPulsingEmoji(emoji);
    if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
    pulseTimerRef.current = setTimeout(() => setPulsingEmoji(null), 180);

    setReactionStats((prev) => {
      const sameSong = prev.songId === songId;
      const baseCounts = sameSong ? prev.counts : {};
      const baseTotal = sameSong ? prev.total : 0;
      return {
        songId,
        counts: {
          ...baseCounts,
          [emoji]: (Number(baseCounts[emoji]) || 0) + 1,
        },
        total: baseTotal + 1,
      };
    });

    realtimeClientRef.current?.send({
      type: 'reaction',
      emoji,
      song_id: songId,
    });
  };

  const loadCatalogoMesaData = useCallback(async () => {
    if (!qrToken) return;
    const runId = catalogoLoadRunRef.current + 1;
    catalogoLoadRunRef.current = runId;
    setLoadingCatalogo(true);

    const mergeUniqueProducts = (currentList, incomingList) => {
      const seen = new Set(currentList.map((item) => Number(item.id)));
      const merged = [...currentList];
      for (const item of incomingList) {
        const idNum = Number(item.id);
        if (!seen.has(idNum)) {
          seen.add(idNum);
          merged.push(item);
        }
      }
      return merged;
    };

    try {
      const firstPage = await getCatalogoMesaQr(qrToken, { page: 1, limit: 100 });
      if (catalogoLoadRunRef.current !== runId) return;

      const cats = Array.isArray(firstPage?.categorias) ? firstPage.categorias : [];
      let allProducts = Array.isArray(firstPage?.productos) ? firstPage.productos : [];
      const pagination = firstPage?.pagination || {};
      const totalPages = Math.max(1, Number(pagination.totalPages) || 1);
      const totalRegistered = Number(pagination.total) || allProducts.length;
      const hasMore = totalPages > 1 || Boolean(pagination.hasNextPage);

      setCatalogoMesa({
        categorias: cats,
        productos: allProducts,
        total: totalRegistered,
        loadingMore: hasMore,
      });
      setLoadingCatalogo(false);

      if (hasMore) {
        for (let page = 2; page <= totalPages; page += 1) {
          if (catalogoLoadRunRef.current !== runId) return;
          const nextData = await getCatalogoMesaQr(qrToken, { page, limit: 100 });
          if (catalogoLoadRunRef.current !== runId) return;
          const pageItems = Array.isArray(nextData?.productos) ? nextData.productos : [];
          if (pageItems.length === 0) break;
          allProducts = mergeUniqueProducts(allProducts, pageItems);
          setCatalogoMesa((prev) => ({
            ...prev,
            productos: allProducts,
            total: Math.max(totalRegistered, allProducts.length),
          }));
        }
        if (catalogoLoadRunRef.current === runId) {
          setCatalogoMesa((prev) => ({ ...prev, loadingMore: false }));
        }
      }
    } catch (err) {
      if (catalogoLoadRunRef.current !== runId) return;
      if (!handleBlockedError(err)) {
        setFeedback({ type: 'err', text: err.message || 'No se pudo cargar la carta.' });
      }
      setCatalogoMesa((prev) => ({ ...prev, loadingMore: false }));
      setLoadingCatalogo(false);
    }
  }, [qrToken, handleBlockedError]);

  const loadInteraccionesData = useCallback(
    async ({ silent = false } = {}) => {
      if (!qrToken) return;
      if (!silent) setLoadingInteracciones(true);
      try {
        const data = await getInteraccionesMesa(qrToken);
        setInteracciones({
          mesas_activas: Array.isArray(data?.mesas_activas) ? data.mesas_activas : [],
          obsequios_recibidos: Array.isArray(data?.obsequios_recibidos) ? data.obsequios_recibidos : [],
          obsequios_enviados: Array.isArray(data?.obsequios_enviados) ? data.obsequios_enviados : [],
          mensajes_envio: Array.isArray(data?.mensajes_envio) ? data.mensajes_envio : [],
          mensajes_respuesta: Array.isArray(data?.mensajes_respuesta) ? data.mensajes_respuesta : [],
        });
        if (data?.mensajes_envio?.length && !giftMensajeCodigo) {
          setGiftMensajeCodigo(data.mensajes_envio[0].codigo);
        }
      } catch (err) {
        if (!silent && !handleBlockedError(err)) {
          setFeedback({ type: 'err', text: err.message || 'Error consultando mesas activas.' });
        }
      } finally {
        if (!silent) setLoadingInteracciones(false);
      }
    },
    [qrToken, giftMensajeCodigo, handleBlockedError]
  );

  const handleTogglePushNotifications = async () => {
    if (!qrToken || pushState.loading) return;
    unlockClientAudio();
    const support = getPushSupportState();

    // En iPhone/iPad Safari normal (no PWA) alternamos alertas en vivo con sonido/vibración sin tirar error
    if (!support.supported) {
      const nextLive = !liveAlertsEnabled;
      setLiveAlertsEnabled(nextLive);
      setPushState((prev) => ({ ...prev, ...support, loading: false }));
      if (nextLive) {
        triggerLiveAlertFeedback('reply');
        setFeedback({
          type: 'ok',
          text: '🔔 Alertas en vivo activadas en tu iPhone (sonido + avisos en pantalla mientras mantengas esta página abierta).',
        });
      } else {
        setFeedback({
          type: 'ok',
          text: '🔕 Sonido de alertas en vivo silenciado. Seguirás viendo los avisos en pantalla.',
        });
      }
      return;
    }

    setPushState((prev) => ({ ...prev, loading: true }));
    setFeedback(null);
    try {
      if (pushState.subscribed) {
        await unsubscribePushSession(qrToken);
        setPushState((prev) => ({ ...prev, ...support, subscribed: false, loading: false }));
        setFeedback({ type: 'ok', text: 'Notificaciones Push desactivadas en este celular.' });
      } else {
        const res = await registerAndSubscribePush(qrToken);
        if (res?.fallbackInApp) {
          setLiveAlertsEnabled(true);
          setPushState((prev) => ({ ...prev, ...getPushSupportState(), subscribed: false, loading: false }));
          triggerLiveAlertFeedback('reply');
          setFeedback({
            type: 'ok',
            text: '🔔 Alertas en vivo con sonido activadas en esta página.',
          });
          return;
        }
        setLiveAlertsEnabled(true);
        setShowPushPromptCard(false);
        setPushState((prev) => ({
          ...prev,
          ...getPushSupportState(),
          subscribed: true,
          loading: false,
        }));
        triggerLiveAlertFeedback('reply');
        setFeedback({
          type: 'ok',
          text: '🔔 ¡Notificaciones activadas! Recibirás avisos de obsequios, respuestas y reacciones.',
        });
      }
    } catch (err) {
      setPushState((prev) => ({
        ...prev,
        ...getPushSupportState(),
        loading: false,
      }));
      setFeedback({
        type: 'err',
        text: err.message || 'No se pudieron configurar las notificaciones Push.',
      });
    }
  };

  const handleDismissPushPrompt = () => {
    setShowPushPromptCard(false);
  };

  const handleCopyMesaLink = async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(window.location.href);
      }
      setCopiedMesaLink(true);
      setTimeout(() => setCopiedMesaLink(false), 3000);
    } catch {
      setCopiedMesaLink(false);
    }
  };

  useEffect(() => {
    pushAutoAttemptedRef.current = false;
  }, [qrToken]);

  // Al iniciar o refrescar sesión QR: sincroniza si ya está concedido o muestra SIEMPRE el aviso táctil (sin perderse al refrescar)
  useEffect(() => {
    if (!qrToken || !sesion || pushAutoAttemptedRef.current) return undefined;
    pushAutoAttemptedRef.current = true;
    let active = true;
    let cleanupTap = () => {};

    (async () => {
      const support = getPushSupportState();
      if (!active) return;

      if (support.supported && support.permission === 'granted') {
        const synced = await syncExistingPushIfGranted(qrToken);
        if (!active) return;
        if (synced?.subscribed) {
          setPushState((prev) => ({
            ...prev,
            ...getPushSupportState(),
            subscribed: true,
            loading: false,
          }));
          setShowPushPromptCard(false);
          return;
        }
        setPushState((prev) => ({ ...prev, ...support, subscribed: false, loading: false }));
        setShowPushPromptCard(true);
        return;
      }

      if (support.supported) {
        setPushState((prev) => ({ ...prev, ...support, subscribed: false, loading: false }));
        setShowPushPromptCard(true);
        // En Android (y escritorio), pre-registra el Service Worker y solicita permiso al primer toque si sigue en 'default'
        if (!support.isIos && support.permission === 'default') {
          if ('serviceWorker' in navigator) {
            navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
          }
          const askOnFirstTap = () => {
            window.removeEventListener('pointerdown', askOnFirstTap);
            if (!active || Notification.permission !== 'default') return;
            registerAndSubscribePush(qrToken)
              .then((res) => {
                if (!active || !res?.subscribed) return;
                setLiveAlertsEnabled(true);
                setShowPushPromptCard(false);
                setPushState((prev) => ({
                  ...prev,
                  ...getPushSupportState(),
                  subscribed: true,
                  loading: false,
                }));
              })
              .catch(() => {
                if (!active) return;
                setPushState((prev) => ({
                  ...prev,
                  ...getPushSupportState(),
                  loading: false,
                }));
              });
          };
          window.addEventListener('pointerdown', askOnFirstTap, { once: true });
          cleanupTap = () => window.removeEventListener('pointerdown', askOnFirstTap);
        }
        return;
      }

      if (support.isIosSafariNotStandalone || support.isAndroidInApp || !support.supported) {
        setLiveAlertsEnabled(true);
        setPushState((prev) => ({ ...prev, ...support, subscribed: false, loading: false }));
        setShowPushPromptCard(true);
      }
    })();

    return () => {
      active = false;
      cleanupTap();
    };
  }, [qrToken, sesion]);

  useEffect(() => {
    if (waiterCooldownSec <= 0) return undefined;
    const timer = setInterval(() => {
      setWaiterCooldownSec((sec) => (sec <= 1 ? 0 : sec - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [waiterCooldownSec]);

  const handleConfirmarPedidoQr = async () => {
    const items = Object.entries(orderCart)
      .filter(([, qty]) => Number(qty) > 0)
      .map(([pid, qty]) => ({ producto_id: Number(pid), cantidad: Number(qty) }));
    if (items.length === 0 || sendingOrder) return;
    setSendingOrder(true);
    setFeedback(null);
    try {
      const res = await crearPedidoMesaQr(qrToken, { items, nota: orderNota.trim() || undefined });
      setOrderCart({});
      setOrderNota('');
      setOrderSummaryOpen(false);
      triggerLiveAlertFeedback('reply');
      setFeedback({
        type: 'ok',
        text: `🛎️ ¡Solicitud enviada a barra (${res.resumen})! Se cargará a tu mesa (${formatCOP(res.total)}) al ser aceptada.`,
      });
    } catch (err) {
      if (!handleBlockedError(err)) {
        setFeedback({ type: 'err', text: err.message || 'No se pudo enviar tu pedido.' });
      }
    } finally {
      setSendingOrder(false);
    }
  };

  const handleLlamarMesero = async () => {
    if (!qrToken || callingWaiter || waiterCooldownSec > 0) return;
    unlockClientAudio();
    setCallingWaiter(true);
    setFeedback(null);
    try {
      const res = await llamarMeseroMesaQr(qrToken);
      setWaiterCooldownSec(45);
      triggerLiveAlertFeedback('reply');
      setFeedback({
        type: 'ok',
        text:
          res?.already_pending
            ? '🙋 Ya notificamos al mesero hace un momento, en seguida se acerca a tu mesa.'
            : '🙋 ¡Listo! Acabamos de avisar al mesero que lo necesitas en tu mesa.',
      });
    } catch (err) {
      if (!handleBlockedError(err)) {
        setFeedback({ type: 'err', text: err.message || 'No se pudo enviar el llamado al mesero.' });
      }
    } finally {
      setCallingWaiter(false);
    }
  };

  const handleEnviarObsequio = async () => {
    const items = Object.entries(giftCart)
      .filter(([, qty]) => Number(qty) > 0)
      .map(([pid, qty]) => ({ producto_id: Number(pid), cantidad: Number(qty) }));
    if (!giftDestCuentaId || items.length === 0 || sendingGift) return;
    setSendingGift(true);
    setFeedback(null);
    try {
      const res = await enviarObsequioMesa(qrToken, {
        cuentaDestinoId: Number(giftDestCuentaId),
        mensajeCodigo: giftMensajeCodigo,
        items,
      });
      setGiftCart({});
      setSesion((prev) =>
        prev
          ? {
              ...prev,
              creditos: { ...prev.creditos, disponibles: res.creditos_disponibles },
              cuenta: {
                ...prev.cuenta,
                total_acumulado:
                  res.total_acumulado !== undefined ? res.total_acumulado : prev.cuenta?.total_acumulado,
              },
            }
          : prev
      );
      if (res?.obsequio) {
        setInteracciones((prev) => ({
          ...prev,
          obsequios_enviados: [res.obsequio, ...(prev.obsequios_enviados || [])],
        }));
      }
      if (liveAlertsEnabledRef.current) {
        triggerLiveAlertFeedback('gift');
      }
      setFeedback({
        type: 'ok',
        text: `🎁 ¡Obsequio enviado a ${res?.obsequio?.referencia_destino || 'la mesa'}! Ya notificamos al mesero y a l@s invitad@s.`,
      });
    } catch (err) {
      if (!handleBlockedError(err)) {
        setFeedback({ type: 'err', text: err.message || 'No se pudo enviar el obsequio.' });
      }
    } finally {
      setSendingGift(false);
    }
  };

  const handleResponderObsequio = async (obsequioId, respuestaCodigo) => {
    if (!obsequioId || !respuestaCodigo || replyingGiftId) return;
    setReplyingGiftId(obsequioId);
    setFeedback(null);
    try {
      const res = await responderObsequioMesa(qrToken, obsequioId, respuestaCodigo);
      const updated = res?.obsequio;
      if (updated) {
        setInteracciones((prev) => ({
          ...prev,
          obsequios_recibidos: (prev.obsequios_recibidos || []).map((g) =>
            Number(g.id) === Number(updated.id) ? updated : g
          ),
        }));
      }
      setIncomingGiftModal(null);
      setFeedback({
        type: 'ok',
        text: `🥂 Respuesta enviada a ${updated?.referencia_origen || 'la mesa'}.`,
      });
    } catch (err) {
      if (!handleBlockedError(err)) {
        setFeedback({ type: 'err', text: err.message || 'No se pudo enviar la respuesta cordial.' });
      }
    } finally {
      setReplyingGiftId(null);
    }
  };

  const handleConfirmarSiguiente = async () => {
    if (skippingSong) return;
    setSkippingSong(true);
    setFeedback(null);
    try {
      const res = await siguienteCancionEnCola(qrToken);
      setFeedback({
        type: 'ok',
        text: `⏭ Pasando a "${res?.now_playing?.titulo || 'la siguiente canción'}" en ${sesion?.televisor?.nombre || 'reproductor'}.`,
      });
      setConfirmSkipOpen(false);
      if (wsStatusRef.current !== 'connected') {
        await refreshAll({ silent: true });
      }
    } catch (err) {
      setConfirmSkipOpen(false);
      if (!handleBlockedError(err)) {
        setFeedback({
          type: 'err',
          text: err.message || 'No se pudo pasar a la siguiente canción.',
        });
        await refreshAll({ silent: true });
      }
    } finally {
      setSkippingSong(false);
    }
  };

  const handleConfirmarPrioridad = async () => {
    if (!itemToPrioritize || prioritizingId) return;
    setPrioritizingId(itemToPrioritize.id);
    setFeedback(null);
    try {
      const res = await priorizarCancionEnCola(qrToken, itemToPrioritize.id);
      setSesion((prev) =>
        prev
          ? {
              ...prev,
              creditos: {
                ...prev.creditos,
                disponibles: res.creditos_disponibles,
              },
            }
          : prev
      );
      setFeedback({
        type: 'ok',
        text: `⚡ "${itemToPrioritize.titulo}" quedó de siguiente en la fila (-${res.costo_creditos ?? 3} créditos).`,
      });
      setItemToPrioritize(null);
      if (wsStatusRef.current !== 'connected') {
        await refreshAll({ silent: true });
      }
    } catch (err) {
      setItemToPrioritize(null);
      if (!handleBlockedError(err)) {
        setFeedback({
          type: 'err',
          text: err.message || 'No se pudo priorizar la canción en este momento.',
        });
        await refreshAll({ silent: true });
      }
    } finally {
      setPrioritizingId(null);
    }
  };

  const handleConfirmarCompraPaquete = async () => {
    if (!packageToConfirm || buyingPackage) return;
    setBuyingPackage(true);
    setFeedback(null);
    try {
      const res = await comprarPaqueteCreditos(qrToken, packageToConfirm.id);
      setSesion((prev) =>
        prev
          ? {
              ...prev,
              creditos: res.creditos || prev.creditos,
              cuenta: {
                ...prev.cuenta,
                total_acumulado:
                  res.total_acumulado !== undefined
                    ? res.total_acumulado
                    : prev.cuenta?.total_acumulado,
              },
            }
          : prev
      );
      setColaData((prev) => ({
        ...prev,
        creditos_disponibles:
          res.creditos?.disponibles ?? prev.creditos_disponibles,
      }));
      setFeedback({
        type: 'ok',
        text: `¡Listo! Se cargaron ${packageToConfirm.creditos} ${
          packageToConfirm.creditos === 1 ? 'crédito' : 'créditos'
        } (${formatCOP(packageToConfirm.precio)}) a la cuenta de tu mesa.`,
      });
      setPackageToConfirm(null);
      if (wsStatusRef.current !== 'connected') {
        await refreshAll({ silent: true });
      }
    } catch (err) {
      if (!handleBlockedError(err)) {
        setFeedback({
          type: 'err',
          text: err.message || 'No se pudo cargar el paquete de créditos.',
        });
      }
      setPackageToConfirm(null);
    } finally {
      setBuyingPackage(false);
    }
  };

  const creditosDisponibles =
    sesion?.creditos?.disponibles ?? colaData?.creditos_disponibles ?? 0;
  const mostrarTotalCuenta =
    sesion?.reglas?.mostrar_total_cuenta !== false &&
    sesion?.cuenta?.total_acumulado !== null &&
    sesion?.cuenta?.total_acumulado !== undefined;
  const permitirCompraCreditos = sesion?.reglas?.permitir_compra_creditos !== false;
  const permitirObsequiosMesas = sesion?.reglas?.permitir_obsequios_mesas !== false;
  const permitirPedidosQr = sesion?.reglas?.permitir_pedidos_qr !== false;
  const mensajesEnvio =
    interacciones.mensajes_envio?.length > 0
      ? interacciones.mensajes_envio
      : sesion?.mensajes_obsequio || [];
  const mensajesRespuesta =
    interacciones.mensajes_respuesta?.length > 0
      ? interacciones.mensajes_respuesta
      : sesion?.mensajes_respuesta || [];
  const pendingReceivedGifts = (interacciones.obsequios_recibidos || []).filter(
    (g) => !g.respuesta_codigo
  );
  const obsequiosSinResponder = pendingReceivedGifts.length;
  const paquetesCreditos = permitirCompraCreditos
    ? Array.isArray(sesion?.paquetes_creditos) && sesion.paquetes_creditos.length > 0
      ? sesion.paquetes_creditos
      : DEFAULT_CREDIT_PACKAGES
    : [];
  const maxMin = Math.max(1, Math.round((sesion?.reglas?.max_duracion_seg || 420) / 60));
  const cartaMesaUrl = qrToken
    ? `/catalogo?modo=mesa&rockola=${encodeURIComponent(qrToken)}`
    : '/catalogo?modo=mesa';

  const loadCuentaDetalle = useCallback(
    async ({ silent = false } = {}) => {
      if (!qrToken) return;
      if (!silent) {
        setCuentaDetalleLoading(true);
      }
      setCuentaDetalleError('');
      try {
        const res = await getCuentaDetalleQr(qrToken);
        setCuentaDetalleData(res || null);
      } catch (err) {
        if (!handleBlockedError(err)) {
          setCuentaDetalleError(err?.message || 'No pudimos consultar el detalle de tu cuenta.');
        }
      } finally {
        if (!silent) {
          setCuentaDetalleLoading(false);
        }
      }
    },
    [qrToken, handleBlockedError]
  );

  const handleOpenCuentaDetalle = () => {
    setCuentaDetalleOpen(true);
    loadCuentaDetalle();
  };

  useEffect(() => {
    if (!cuentaDetalleOpen || !qrToken) return;
    loadCuentaDetalle({ silent: true });
  }, [cuentaDetalleOpen, qrToken, sesion?.cuenta?.total_acumulado, loadCuentaDetalle]);

  useEffect(() => {
    if (!permitirCompraCreditos && activeTab === 'creditos') {
      setActiveTab('buscar');
      setPackageToConfirm(null);
    }
    if (!permitirObsequiosMesas && activeTab === 'obsequios') {
      setActiveTab('buscar');
    }
    if (!permitirPedidosQr && activeTab === 'carta') {
      setActiveTab('buscar');
    }
  }, [permitirCompraCreditos, permitirObsequiosMesas, permitirPedidosQr, activeTab]);

  useEffect(() => {
    if (!qrToken || !sesion) return;
    if (permitirObsequiosMesas) {
      loadInteraccionesData({ silent: true });
    }
  }, [qrToken, Boolean(sesion), permitirObsequiosMesas]);

  useEffect(() => {
    setOrderVisibleCount(40);
    setGiftVisibleCount(40);
  }, [catalogSearch, catalogCatId]);

  useEffect(() => {
    if (!qrToken || !sesion) return;
    if ((activeTab === 'carta' || activeTab === 'obsequios') && catalogoMesa.productos.length === 0 && !loadingCatalogo) {
      loadCatalogoMesaData();
    }
    if (activeTab === 'obsequios') {
      loadInteraccionesData({ silent: true });
    }
  }, [activeTab, qrToken, Boolean(sesion), catalogoMesa.productos.length, loadingCatalogo]);

  if (loading) {
    return (
      <div className="min-h-screen safe-area-screen bg-[#121414] text-[#e3e2e2] flex flex-col items-center justify-center px-6">
        <div className="w-12 h-12 rounded-full border-2 border-[#e9c176]/30 border-t-[#e9c176] animate-spin mb-4" />
        <p className="font-headline-sm text-xl text-[#e9c176]">Conectando con tu mesa...</p>
      </div>
    );
  }

  if (blockedInfo) {
    return (
      <div className="min-h-screen safe-area-screen sm:py-10 bg-[#121414] text-[#e3e2e2] flex items-center justify-center px-4">
        <div className="max-w-md w-full bg-[#1a1c1c] border border-[#e9c176]/30 rounded-2xl p-6 sm:p-7 text-center shadow-2xl">
          <img
            src="/lemalua.jpg"
            alt="Lemalua"
            className="w-20 h-20 rounded-full object-cover mx-auto mb-4 border border-[#e9c176]/50"
          />
          <span className="inline-block text-[11px] uppercase tracking-[0.2em] text-[#e9c176] mb-2">
            {blockedInfo.empresaNombre || 'Lemalua'} · Experiencia Musical
          </span>
          <h1 className="font-headline-md text-2xl sm:text-3xl text-[#ffdea5] mb-3">
            Acceso Musical No Disponible
          </h1>
          <p className="text-sm sm:text-base text-[#c4c7c7] leading-relaxed mb-5">
            {blockedInfo.message}
          </p>

          <div className="bg-[#121414] border border-[#444748]/60 rounded-xl p-4 mb-6 text-left text-xs text-[#c4c7c7] space-y-1.5">
            <p className="text-[#e9c176] font-semibold uppercase tracking-wider text-[11px]">
              ¿Cómo activar tu rockola?
            </p>
            <p>1. Visita nuestra barra o solicita abrir una mesa en Lemalua.</p>
            <p>2. Recibe tu código QR exclusivo de mesa y acumula créditos con tu consumo.</p>
            <p>3. Elige tus canciones favoritas de YouTube directamente en nuestro televisor.</p>
          </div>

          <div className="space-y-2.5 mb-4">
            <button
              type="button"
              onClick={() => setQrScannerOpen(true)}
              className="w-full min-h-[46px] px-5 py-3 rounded-xl bg-[#e9c176] text-[#261900] font-bold text-sm hover:bg-[#ffdea5] transition shadow-lg"
            >
              📷 Escanear QR de mi mesa
            </button>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link
              to="/catalogo?modo=mesa"
              className="px-5 py-3 rounded-xl border border-[#444748] text-[#e3e2e2] font-semibold text-sm hover:border-[#e9c176] hover:text-[#e9c176] transition"
            >
              Ver Carta y Licores
            </Link>
            <a
              href="https://wa.me/573044606679?text=Hola%20Lemalua%2C%20quiero%20reservar%20una%20mesa%20para%20vivir%20la%20experiencia"
              target="_blank"
              rel="noreferrer"
              className="px-5 py-3 rounded-xl border border-[#e9c176]/50 text-[#e9c176] font-semibold text-sm hover:bg-[#e9c176]/10 transition"
            >
              Reservar Mesa
            </a>
          </div>
        </div>
        <QrScannerModal
          open={qrScannerOpen}
          onClose={() => setQrScannerOpen(false)}
          onDetected={handleQrDetected}
        />
      </div>
    );
  }

  const isSpotifyTv = sesion?.televisor?.tipo_conexion === 'spotify_connect';
  const waitingInQueueIds = new Set((colaData.cola_tv || []).map((c) => c.youtube_video_id));
  const orderCartCount = Object.values(orderCart).reduce(
    (sum, qty) => sum + (Number(qty) > 0 ? Number(qty) : 0),
    0
  );
  const misCancionesCount = (colaData.mis_canciones || []).length;
  const totalColaActiva = (colaData.cola_tv || []).length + (colaData.sonando_ahora ? 1 : 0);

  const navTabs = [
    { id: 'buscar', icon: '🔍', label: 'Buscar', shortLabel: 'Buscar', badge: 0 },
    { id: 'cola', icon: '🎵', label: `Cola (${totalColaActiva})`, shortLabel: 'Cola', badge: totalColaActiva },
    { id: 'mias', icon: '📋', label: `Pedidos (${misCancionesCount})`, shortLabel: 'Pedidos', badge: misCancionesCount },
    ...(permitirPedidosQr
      ? [{ id: 'carta', icon: '🍽️', label: '🍽️ Pedir', shortLabel: 'Pedir', badge: orderCartCount }]
      : []),
    ...(permitirObsequiosMesas
      ? [
          {
            id: 'obsequios',
            icon: '🎁',
            label: '🎁 Obsequiar',
            shortLabel: 'Obsequiar',
            badge: obsequiosSinResponder,
            alertBadge: obsequiosSinResponder > 0,
          },
        ]
      : []),
    ...(permitirCompraCreditos
      ? [{ id: 'creditos', icon: '⚡', label: 'Créditos', shortLabel: 'Créditos', badge: 0 }]
      : []),
  ];

  const handleSelectNavTab = (tabId) => {
    setActiveTab(tabId);
    if (typeof window !== 'undefined' && window.innerWidth < 640) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };
  const costoPrioridad = Number(colaData.costo_prioridad ?? sesion?.reglas?.costo_prioridad ?? 3) || 3;
  const prioridadActiva =
    colaData.prioridad_activa || (colaData.cola_tv || []).find((c) => Boolean(c.prioritaria)) || null;
  const esMiCancionSonando = Boolean(colaData.sonando_ahora?.es_mi_mesa);
  const haySiguienteEnCola = (colaData.cola_tv || []).length > 0;
  const enVentanaSiguiente = skipSecondsLeft > 0;
  const puedePasarSiguiente = esMiCancionSonando && haySiguienteEnCola && enVentanaSiguiente;

  return (
    <div className="min-h-screen w-full max-w-full bg-[#121414] text-[#e3e2e2] pb-28 sm:pb-16 overflow-x-clip">
      {/* Cabecera compacta optimizada para móvil */}
      <header className="sticky top-0 z-30 w-full safe-area-header bg-[#121414]/95 backdrop-blur border-b border-[#444748]/60">
        {permitirObsequiosMesas && pendingReceivedGifts.length > 0 && (
          <GiftHeaderBanner
            pendingGifts={pendingReceivedGifts}
            replyMessages={mensajesRespuesta}
            replyingGiftId={replyingGiftId}
            onReply={handleResponderObsequio}
          />
        )}
        <div className="max-w-3xl mx-auto px-3 sm:px-4 py-3 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/lemalua.jpg"
              alt="Lemalua"
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-full object-cover border border-[#e9c176]/60 shrink-0"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <h1 className="font-headline-sm text-base sm:text-lg text-[#ffdea5] truncate leading-tight">
                  {sesion?.empresa?.empresa_nombre || 'Lemalua'} Rockola
                </h1>
                <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#2a1f14]/90 border border-[#e9c176]/45 text-[10px] font-semibold text-[#ffdea5]">
                  <span aria-hidden="true">🎄</span>
                  <span className="hidden xs:inline sm:inline">Diciembre</span>
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-[#c4c7c7] truncate">
                {sesion?.cuenta?.referencia_mesa || 'Mesa'} ·{' '}
                <span className="text-[#e9c176] font-medium">
                  {sesion?.televisor?.nombre || (isSpotifyTv ? 'Spotify' : 'Televisor')}
                </span>
                {isSpotifyTv && (
                  <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-semibold">
                    Spotify{sesion?.televisor?.spotify_device_name ? ` · ${sesion.televisor.spotify_device_name}` : ''}
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {mostrarTotalCuenta && (
              <button
                type="button"
                onClick={handleOpenCuentaDetalle}
                title="Ver detalle de productos solicitados y obsequios en tu cuenta"
                className="bg-[#1a1c1c] hover:bg-[#232626] border border-[#444748]/80 hover:border-[#e9c176]/75 rounded-xl px-2.5 sm:px-3 py-1.5 text-center min-w-[78px] whitespace-nowrap transition cursor-pointer"
              >
                <div className="text-[9px] sm:text-[10px] uppercase tracking-wider text-[#c4c7c7] leading-none mb-0.5 flex items-center justify-center gap-1">
                  <span>Tu cuenta</span>
                  <span className="text-[#e9c176] font-bold">›</span>
                </div>
                <div className="text-xs sm:text-sm font-bold leading-tight text-[#ffdea5]">
                  {formatCOP(sesion.cuenta.total_acumulado)}
                </div>
              </button>
            )}

            {permitirCompraCreditos ? (
              <button
                type="button"
                onClick={() => setActiveTab('creditos')}
                title="Comprar paquetes de créditos"
                className="bg-[#604403]/55 hover:bg-[#604403]/80 border border-[#e9c176]/60 rounded-xl px-2.5 sm:px-3 py-1.5 text-center min-w-[68px] sm:min-w-[74px] transition cursor-pointer"
              >
                <div className="text-[9px] sm:text-[10px] uppercase tracking-wider text-[#ffdea5] leading-none mb-0.5 flex items-center justify-center gap-1">
                  <span>Créditos</span>
                  <span className="text-[#e9c176] font-bold">+</span>
                </div>
                <div className="text-base sm:text-lg font-bold leading-none text-[#e9c176]">
                  {creditosDisponibles}
                </div>
              </button>
            ) : (
              <div className="bg-[#604403]/55 border border-[#e9c176]/60 rounded-xl px-2.5 sm:px-3 py-1.5 text-center min-w-[68px] sm:min-w-[74px]">
                <div className="text-[9px] sm:text-[10px] uppercase tracking-wider text-[#ffdea5] leading-none mb-0.5">
                  Créditos
                </div>
                <div className="text-base sm:text-lg font-bold leading-none text-[#e9c176]">
                  {creditosDisponibles}
                </div>
              </div>
            )}
            <Link
              to={cartaMesaUrl}
              className="hidden sm:inline-flex px-3 py-2 rounded-xl border border-[#444748] text-xs text-[#c4c7c7] hover:border-[#e9c176] hover:text-[#e9c176] transition"
            >
              Ver Carta
            </Link>
          </div>
        </div>

        {/* Barra de reglas compacta */}
        <div className="max-w-3xl mx-auto px-3 sm:px-4 pb-2 flex items-center justify-between gap-2 text-[11px] text-[#c4c7c7]">
          <span className="truncate">
            <strong className="text-[#e9c176]">
              {sesion?.reglas?.creditos_por_bloque ?? 2} créditos
            </strong>{' '}
            c/{' '}
            <strong className="text-[#e9c176]">
              {formatCOP(sesion?.reglas?.monto_por_bloque ?? 5000)}
            </strong>{' '}
            · Máx {maxMin} min
          </span>
          <div className="flex items-center justify-end flex-wrap gap-1.5 sm:gap-2.5 shrink-0">
            <button
              type="button"
              disabled={callingWaiter || waiterCooldownSec > 0}
              onClick={handleLlamarMesero}
              title="Solicitar atención de un mesero en tu mesa"
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[10px] font-semibold transition ${
                waiterCooldownSec > 0
                  ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                  : 'bg-[#3d2b07] border-[#e9c176]/70 text-[#ffdea5] hover:bg-[#604403]'
              } disabled:opacity-75`}
            >
              <span aria-hidden="true">🙋</span>
              <span>
                {callingWaiter
                  ? 'Llamando...'
                  : waiterCooldownSec > 0
                    ? `Mesero (${waiterCooldownSec}s)`
                    : 'Llamar mesero'}
              </span>
            </button>
            <button
              type="button"
              disabled={pushState.loading}
              onClick={handleTogglePushNotifications}
              title={
                !pushState.supported
                  ? liveAlertsEnabled
                    ? 'Alertas en vivo con sonido activas en iPhone'
                    : 'Activar sonido de alertas en vivo'
                  : pushState.subscribed
                    ? 'Notificaciones Push activas (toca para desactivar)'
                    : 'Activar notificaciones Push de obsequios, respuestas y reacciones'
              }
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-semibold transition ${
                (!pushState.supported ? liveAlertsEnabled : pushState.subscribed)
                  ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                  : 'bg-[#2a2210] border-[#e9c176]/50 text-[#ffdea5] hover:bg-[#604403]/70'
              }`}
            >
              <span aria-hidden="true">{!pushState.supported && !liveAlertsEnabled ? '🔕' : '🔔'}</span>
              <span>
                {pushState.loading
                  ? '...'
                  : !pushState.supported
                    ? liveAlertsEnabled
                      ? 'En vivo ON'
                      : 'Sonido OFF'
                    : pushState.subscribed
                      ? 'Alertas ON'
                      : 'Activar alertas'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setQrScannerOpen(true)}
              title="Escanear otro QR / cambiar de mesa"
              className="text-[#c4c7c7] hover:text-[#ffdea5] font-medium"
            >
              📷 QR
            </button>
            <Link to={cartaMesaUrl} className="sm:hidden text-[#c4c7c7] hover:text-[#e9c176]">
              Carta
            </Link>
            <button
              type="button"
              onClick={() => refreshAll({ silent: true })}
              className="text-[#e9c176] font-medium hover:underline"
            >
              Actualizar
            </button>
          </div>
        </div>

        {/* Tabs de escritorio/tablet (en móvil usamos barra inferior fija sin scroll horizontal) */}
        <nav aria-label="Secciones de rockola" className="hidden sm:flex max-w-3xl mx-auto px-4 border-t border-[#444748]/40">
          {navTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-current={activeTab === t.id ? 'page' : undefined}
              onClick={() => handleSelectNavTab(t.id)}
              className={`relative shrink-0 flex-1 min-h-[44px] py-2.5 px-2 text-sm font-medium border-b-2 transition text-center whitespace-nowrap ${
                activeTab === t.id
                  ? 'border-[#e9c176] text-[#e9c176]'
                  : 'border-transparent text-[#c4c7c7] hover:text-[#e3e2e2]'
              }`}
            >
              <span>{t.label}</span>
              {t.badge > 0 && (
                <span
                  className={`ml-1 inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full text-[10px] font-bold ${
                    t.alertBadge ? 'bg-rose-500 text-white' : 'bg-[#604403] text-[#ffdea5]'
                  }`}
                >
                  {t.badge}
                </span>
              )}
            </button>
          ))}
        </nav>
      </header>

      <main className="w-full max-w-3xl mx-auto px-3 sm:px-4 pt-3 sm:pt-4 space-y-3.5 sm:space-y-4 overflow-x-clip">
        {/* Tarjeta inicial para activar notificaciones al entrar (sin errores ni pasos forzados en iPhone) */}
        {showPushPromptCard && !pushState.subscribed && (
          <div className="w-full max-w-full rounded-2xl p-3 sm:p-3.5 bg-[#1b1913] border border-[#e9c176]/60 shadow-lg space-y-2">
            {pushState.supported ? (
              pushState.permission === 'denied' ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-bold text-amber-300">
                      🔕 Permiso de notificaciones bloqueado
                    </p>
                    <p className="text-[11px] text-[#c4c7c7]">
                      {pushState.isIos
                        ? 'En iPhone ve a Ajustes → Notificaciones → Lemalua y activa "Permitir notificaciones", luego recarga esta vista.'
                        : 'Activa las notificaciones para este sitio en el candado del navegador y vuelve a tocar Reintentar.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleDismissPushPrompt}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#444748] text-xs text-[#c4c7c7] hover:text-white transition"
                    >
                      Ocultar
                    </button>
                    <button
                      type="button"
                      disabled={pushState.loading}
                      onClick={handleTogglePushNotifications}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#e9c176] text-[#261900] text-xs font-bold hover:bg-[#ffdea5] disabled:opacity-50 transition"
                    >
                      Reintentar
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-bold text-[#ffdea5]">
                      🔔 Activa las notificaciones de tu mesa
                    </p>
                    <p className="text-[11px] text-[#c4c7c7]">
                      {pushState.isIos && pushState.isStandalone
                        ? 'Toca "Permitir alertas" para recibir vibración y avisos en tu iPhone incluso con pantalla bloqueada.'
                        : 'Entérate al instante cuando otra mesa l@s invite, responda o reaccione a tu canción.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleDismissPushPrompt}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#444748] text-xs text-[#c4c7c7] hover:text-white transition"
                    >
                      Ahora no
                    </button>
                    <button
                      type="button"
                      disabled={pushState.loading}
                      onClick={handleTogglePushNotifications}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#e9c176] text-[#261900] text-xs font-bold hover:bg-[#ffdea5] disabled:opacity-50 transition"
                    >
                      {pushState.loading ? 'Activando...' : 'Permitir alertas'}
                    </button>
                  </div>
                </div>
              )
            ) : (
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-bold text-[#ffdea5]">
                      {pushState.isIos
                        ? '🔔 Alertas en vivo activas en tu iPhone'
                        : '🔔 Alertas en vivo activas en tu celular'}
                    </p>
                    <p className="text-[11px] text-[#c4c7c7]">
                      {pushState.isAndroidInApp
                        ? 'Abriste este QR en un navegador interno. Para recibir notificaciones con pantalla bloqueada, ábrelo en Google Chrome.'
                        : 'Sin instalar nada: verás y escucharás al instante obsequios, respuestas y reacciones mientras mantengas esta pantalla abierta.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Cerrar aviso"
                    onClick={handleDismissPushPrompt}
                    className="text-xs text-[#8e9192] hover:text-white px-1.5 py-0.5 shrink-0"
                  >
                    ✕
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      unlockClientAudio();
                      setLiveAlertsEnabled(true);
                      triggerLiveAlertFeedback('reply');
                      handleDismissPushPrompt();
                      setFeedback({
                        type: 'ok',
                        text: '🔔 Sonido y alertas en vivo listos en tu iPhone.',
                      });
                    }}
                    className="min-h-[36px] px-3 py-1 rounded-xl bg-[#e9c176] text-[#261900] text-xs font-bold hover:bg-[#ffdea5] transition"
                  >
                    🔊 Activar sonido aquí
                  </button>
                  {pushState.isIosSafariNotStandalone && (
                    <button
                      type="button"
                      onClick={() => setIosInstallModalOpen(true)}
                      className="min-h-[36px] px-3 py-1 rounded-xl border border-[#e9c176]/60 bg-[#2a2210]/80 text-[11px] font-semibold text-[#ffdea5] hover:bg-[#604403] transition"
                    >
                      📲 Vibrar con celular cerrado (iPhone)
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
        {/* Tarjeta Sonando Ahora */}
        {colaData.sonando_ahora && (
          <div className="w-full max-w-full overflow-hidden bg-gradient-to-r from-[#231f16] to-[#1a1c1c] border border-[#e9c176]/50 rounded-2xl p-3 sm:p-3.5 flex flex-col gap-2.5 shadow-lg christmas-shimmer">
            <div className="flex items-center gap-3 min-w-0">
              <div className="relative w-20 sm:w-24 aspect-video rounded-lg overflow-hidden shrink-0 bg-[#0d0e0f]">
                <img
                  src={colaData.sonando_ahora.thumbnail_url}
                  alt={colaData.sonando_ahora.titulo}
                  className="w-full h-full object-cover"
                />
                <span className="absolute bottom-1 right-1 bg-black/80 text-[10px] font-medium px-1.5 py-0.5 rounded text-white">
                  {formatDuration(colaData.sonando_ahora.duracion_seg)}
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-[10px] uppercase tracking-widest text-emerald-300 font-semibold mb-0.5">
                  <AudioSpectrum />
                  <span className="truncate">
                    Sonando en {sesion?.televisor?.nombre || 'TV'}
                  </span>
                </div>
                <p className="text-sm font-semibold text-[#e3e2e2] line-clamp-2 leading-snug">
                  {colaData.sonando_ahora.titulo}
                </p>
                <p className="text-[11px] text-[#c4c7c7] truncate mt-0.5">
                  Pedido por{' '}
                  <strong className="text-[#ffdea5]">
                    {colaData.sonando_ahora.es_mi_mesa
                      ? 'Tu mesa'
                      : colaData.sonando_ahora.referencia_mesa}
                  </strong>
                </p>
              </div>
            </div>

            {esMiCancionSonando && (
              <div className="flex items-center justify-between gap-2 pt-1">
                {haySiguienteEnCola && enVentanaSiguiente ? (
                  <button
                    type="button"
                    disabled={skippingSong}
                    onClick={() => setConfirmSkipOpen(true)}
                    className="w-full inline-flex items-center justify-between gap-2 min-h-[40px] px-3.5 py-2 rounded-xl bg-[#e9c176] text-[#261900] text-xs sm:text-sm font-bold hover:bg-[#ffdea5] disabled:opacity-50 transition shadow-sm"
                  >
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <span aria-hidden="true">⏭</span>
                      <span className="truncate">
                        Siguiente: {colaData.cola_tv?.[0]?.titulo}
                      </span>
                    </span>
                    <span className="shrink-0 px-2 py-0.5 rounded-full bg-[#261900]/15 text-[11px] font-bold tabular-nums">
                      {formatDuration(skipSecondsLeft)}
                    </span>
                  </button>
                ) : haySiguienteEnCola ? (
                  <button
                    type="button"
                    disabled
                    className="w-full inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl bg-[#121414]/70 border border-[#444748]/60 text-[11px] sm:text-xs font-medium text-[#8e9192] cursor-not-allowed"
                  >
                    <span aria-hidden="true">⏭</span>
                    <span>Siguiente bloqueado (últimos {SKIP_END_BUFFER_SEC}s de la canción)</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled
                    className="w-full inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl bg-[#121414]/70 border border-[#444748]/60 text-[11px] sm:text-xs font-medium text-[#8e9192] cursor-not-allowed"
                  >
                    <span aria-hidden="true">⏭</span>
                    <span>Siguiente canción (agrega una canción en cola para habilitar)</span>
                  </button>
                )}
              </div>
            )}

            <div className="border-t border-[#e9c176]/15 pt-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {REACTION_OPTIONS.map((opt) => {
                  const count = Number(reactionStats.counts?.[opt.emoji]) || 0;
                  const isPulsing = pulsingEmoji === opt.emoji;
                  return (
                    <button
                      key={opt.emoji}
                      type="button"
                      onClick={() => handleSendReaction(opt.emoji)}
                      aria-label={`Reaccionar con ${opt.label}`}
                      title={opt.label}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-xs sm:text-sm touch-manipulation select-none transition-transform duration-150 ${
                        isPulsing
                          ? 'scale-125 bg-[#e9c176]/25 border-[#e9c176] text-[#ffdea5]'
                          : count > 0
                            ? 'bg-[#2a2418]/90 border-[#e9c176]/45 text-[#ffdea5] hover:border-[#e9c176]'
                            : 'bg-[#121414]/80 border-[#444748]/60 text-[#e3e2e2] hover:border-[#e9c176]/60 active:scale-110'
                      }`}
                    >
                      <span className="leading-none">{opt.emoji}</span>
                      {count > 0 && (
                        <span className="text-[11px] font-semibold tabular-nums">
                          {count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              {reactionStats.total > 0 && (
                <span className="text-[11px] text-[#e9c176]/90 font-medium">
                  {reactionStats.total} {reactionStats.total === 1 ? 'reacción' : 'reacciones'}
                </span>
              )}
            </div>

            {recentReactions.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px] text-[#c4c7c7]">
                <span className="text-[#8e9192]">Últimas:</span>
                {recentReactions.map((r) => (
                  <span
                    key={r.id}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#121414]/85 border border-[#444748]/60 text-[11px]"
                  >
                    <span>{r.emoji}</span>
                    <strong className={r.es_mi_mesa ? 'text-[#e9c176]' : 'text-[#e3e2e2]'}>
                      {r.mesa}
                    </strong>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Notificación en vivo dirigida a tu mesa (reacción a tu canción o respuesta cordial) */}
        {liveAlertBanner && (
          <div className="w-full max-w-full rounded-2xl px-4 py-3 bg-gradient-to-r from-[#2e2412] to-[#1a1c1c] border border-[#e9c176]/70 shadow-lg flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold text-[#ffdea5]">{liveAlertBanner.title}</p>
              <p className="text-xs text-[#e3e2e2]/90 mt-0.5">{liveAlertBanner.text}</p>
            </div>
            <button
              type="button"
              onClick={() => setLiveAlertBanner(null)}
              className="text-xs text-[#c4c7c7] hover:text-white shrink-0"
            >
              ✕
            </button>
          </div>
        )}

        {/* Alertas */}
        {feedback && (
          <div
            className={`w-full max-w-full break-words rounded-xl px-3.5 py-3 text-xs sm:text-sm border leading-snug ${
              feedback.type === 'ok'
                ? 'bg-[#1a291d] border-emerald-500/40 text-emerald-200'
                : 'bg-[#2a1a1a] border-red-400/40 text-red-200'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* TAB 1: BUSCAR */}
        {activeTab === 'buscar' && (
          <section className="w-full max-w-full space-y-3.5 overflow-x-clip">
            <form onSubmit={handleSearch} className="w-full max-w-full min-w-0 flex flex-col sm:flex-row gap-2">
              <input
                ref={searchInputRef}
                type="text"
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                placeholder={
                  isSpotifyTv
                    ? 'Busca canción, artista o pega link de Spotify...'
                    : 'Busca canción, artista o pega link de YouTube...'
                }
                className="w-full max-w-full min-w-0 flex-1 bg-[#1e2020] border border-[#444748] focus:border-[#e9c176] rounded-xl px-3.5 py-3 text-[16px] sm:text-sm text-[#e3e2e2] placeholder-[#8e9192] outline-none"
              />
              <button
                type="submit"
                disabled={searching}
                className="w-full sm:w-auto min-h-[44px] px-5 py-3 rounded-xl bg-[#e9c176] text-[#261900] font-semibold text-sm hover:bg-[#ffdea5] disabled:opacity-50 transition shrink-0"
              >
                {searching ? 'Buscando...' : 'Buscar'}
              </button>
            </form>

            {/* Accesos rápidos de Diciembre */}
            <div className="w-full max-w-full flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] uppercase tracking-wider text-[#e9c176]/85 font-semibold mr-1">
                🎄 Especial Diciembre:
              </span>
              {DECEMBER_MUSIC_PRESETS.map((preset) => {
                const isSelected = lastSearchQuery === preset.query;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={searching}
                    onClick={() => runSearchQuery(preset.query)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border text-xs font-medium transition disabled:opacity-50 ${
                      isSelected
                        ? 'bg-[#e9c176] text-[#261900] border-[#ffdea5] font-semibold shadow-sm'
                        : 'bg-[#1a1c1c]/90 text-[#ffdea5] border-[#e9c176]/35 hover:border-[#e9c176] hover:bg-[#2a2418]'
                    }`}
                  >
                    <span aria-hidden="true">{preset.emoji}</span>
                    <span>{preset.label}</span>
                  </button>
                );
              })}
            </div>

            {hasSearched && lastSearchQuery && !searching && (
              <div className="flex items-center justify-between gap-2 text-xs text-[#c4c7c7] px-1">
                <span className="truncate">
                  Resultados para <strong className="text-[#ffdea5]">&ldquo;{lastSearchQuery}&rdquo;</strong>
                </span>
                <span className="shrink-0 text-[11px] text-[#8e9192]">
                  {searchResults.length} {searchResults.length === 1 ? 'resultado' : 'resultados'}
                </span>
              </div>
            )}

            {creditosDisponibles <= 0 && (
              <div className="bg-[#1a1c1c] border border-[#e9c176]/30 rounded-xl p-3.5 text-xs text-[#ffdea5] leading-relaxed flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                <span>
                  {permitirCompraCreditos
                    ? 'Actualmente tienes 0 créditos. Pide nuevos productos en tu mesa o compra un paquete desde aquí para cargarlo a tu cuenta.'
                    : 'Actualmente tienes 0 créditos. Pide nuevos productos en tu mesa o solicita créditos al mesero.'}
                </span>
                {permitirCompraCreditos && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('creditos')}
                    className="px-3.5 py-2 rounded-lg bg-[#e9c176] text-[#261900] font-semibold text-xs hover:bg-[#ffdea5] transition shrink-0"
                  >
                    Comprar paquetes de créditos
                  </button>
                )}
              </div>
            )}

            {hasSearched && searchResults.length === 0 && !searching && (
              <div className="text-center py-10 text-sm text-[#c4c7c7]">
                No encontramos canciones con esa búsqueda. Intenta con el artista y el nombre del tema.
              </div>
            )}

            <div className="space-y-3">
              {searchResults.map((video) => {
                const enEsperaCola =
                  Boolean(video.en_espera_cola) || waitingInQueueIds.has(video.youtube_video_id);
                const sonandoAhora =
                  Boolean(video.sonando_ahora) ||
                  colaData.sonando_ahora?.youtube_video_id === video.youtube_video_id;

                const disabled =
                  video.excede_duracion ||
                  enEsperaCola ||
                  creditosDisponibles < 1 ||
                  submittingId === video.youtube_video_id;

                let buttonLabel = 'Pedir · 1 crédito';
                if (submittingId === video.youtube_video_id) buttonLabel = 'Agregando...';
                else if (enEsperaCola) buttonLabel = 'En espera en cola';
                else if (video.es_en_vivo) buttonLabel = 'En vivo no permitido';
                else if (video.excede_duracion) buttonLabel = `Supera ${maxMin} min`;
                else if (creditosDisponibles < 1) buttonLabel = 'Sin créditos';
                else if (sonandoAhora) buttonLabel = 'Volver a pedir · 1 crédito';

                return (
                  <div
                    key={video.youtube_video_id}
                    className="w-full max-w-full overflow-hidden bg-[#1a1c1c] border border-[#444748]/60 rounded-2xl p-3 flex flex-col sm:flex-row sm:items-center gap-3"
                  >
                    <div className="flex items-start gap-3 flex-1 min-w-0">
                      <div className="relative w-28 sm:w-28 aspect-video rounded-xl overflow-hidden shrink-0 bg-[#0d0e0f]">
                        <img
                          src={video.thumbnail_url}
                          alt={video.titulo}
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute bottom-1 right-1 bg-black/80 text-[10px] font-medium px-1.5 py-0.5 rounded text-white">
                          {formatDuration(video.duracion_seg)}
                        </span>
                      </div>

                      <div className="min-w-0 flex-1">
                        <h3 className="text-sm font-semibold text-[#e3e2e2] line-clamp-2 break-words leading-snug">
                          {video.titulo}
                        </h3>
                        <p className="text-xs text-[#c4c7c7] truncate mt-1">{video.canal}</p>
                        {enEsperaCola && (
                          <span className="inline-flex items-center mt-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#604403]/60 text-[#ffdea5] border border-[#e9c176]/40">
                            Ya está en espera en la cola
                          </span>
                        )}
                        {!enEsperaCola && sonandoAhora && (
                          <span className="inline-flex items-center gap-1.5 mt-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/40">
                            <AudioSpectrum /> Sonando ahora
                          </span>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => handlePedirCancion(video)}
                      className={`w-full sm:w-auto min-h-[42px] px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition shrink-0 ${
                        disabled
                          ? 'bg-[#292a2a] text-[#8e9192] cursor-not-allowed'
                          : sonandoAhora
                            ? 'bg-[#2a2210] text-[#ffdea5] border border-[#e9c176]/60 hover:bg-[#604403]/70'
                            : 'bg-[#e9c176] text-[#261900] hover:bg-[#ffdea5]'
                      }`}
                    >
                      {buttonLabel}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* TAB 2: COLA ACTIVA DEL TV (sonando ahora + canciones pendientes por sonar) */}
        {activeTab === 'cola' && (
          <section className="space-y-3">
            {prioridadActiva && (
              <div className="bg-[#2a2210] border border-[#e9c176]/50 rounded-2xl px-3.5 py-2.5 text-xs text-[#ffdea5] leading-snug">
                <strong>⚡ Prioridad activa en la fila:</strong> &ldquo;{prioridadActiva.titulo}&rdquo; sonará de siguiente. Hasta que no empiece a reproducirse no se puede priorizar otra canción.
              </div>
            )}

            {colaData.sonando_ahora && (
              <div className="rounded-2xl p-3 flex items-start gap-3 border border-emerald-500/50 bg-emerald-950/20">
                <div className="w-7 h-7 rounded-full bg-emerald-500/20 border border-emerald-400/50 flex items-center justify-center shrink-0 mt-0.5">
                  <AudioSpectrum />
                </div>

                <div className="relative w-24 aspect-video rounded-xl overflow-hidden shrink-0 bg-[#0d0e0f]">
                  <img
                    src={colaData.sonando_ahora.thumbnail_url}
                    alt={colaData.sonando_ahora.titulo}
                    className="w-full h-full object-cover"
                  />
                  <span className="absolute bottom-1 right-1 bg-black/80 text-[10px] font-medium px-1.5 py-0.5 rounded text-white">
                    {formatDuration(colaData.sonando_ahora.duracion_seg)}
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                      Sonando ahora
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-[#e3e2e2] line-clamp-2 leading-snug">
                    {colaData.sonando_ahora.titulo}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 mt-1">
                    <p className="text-[11px] font-medium text-[#e9c176]">
                      {colaData.sonando_ahora.es_mi_mesa
                        ? 'Tu mesa'
                        : colaData.sonando_ahora.referencia_mesa}
                    </p>
                    {esMiCancionSonando && (
                      haySiguienteEnCola && enVentanaSiguiente ? (
                        <button
                          type="button"
                          disabled={skippingSong}
                          onClick={() => setConfirmSkipOpen(true)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#e9c176] text-[#261900] text-[11px] font-bold hover:bg-[#ffdea5] disabled:opacity-50 transition"
                        >
                          <span aria-hidden="true">⏭</span>
                          <span>Siguiente ({formatDuration(skipSecondsLeft)})</span>
                        </button>
                      ) : haySiguienteEnCola ? (
                        <button
                          type="button"
                          disabled
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-[#121414]/70 border border-[#444748]/60 text-[11px] font-medium text-[#8e9192] cursor-not-allowed"
                        >
                          <span aria-hidden="true">⏭</span>
                          <span>Bloqueado (últimos {SKIP_END_BUFFER_SEC}s)</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-[#121414]/70 border border-[#444748]/60 text-[11px] font-medium text-[#8e9192] cursor-not-allowed"
                        >
                          <span aria-hidden="true">⏭</span>
                          <span>Sin canciones en cola</span>
                        </button>
                      )
                    )}
                  </div>
                </div>
              </div>
            )}

            {(colaData.cola_tv || []).length === 0 && !colaData.sonando_ahora ? (
              <div className="bg-[#1a1c1c] border border-[#444748]/50 rounded-2xl p-8 text-center text-sm text-[#c4c7c7]">
                No hay canciones en espera en el televisor. ¡Sé el primero en pedir una!
              </div>
            ) : (colaData.cola_tv || []).length === 0 ? (
              <div className="bg-[#1a1c1c] border border-[#444748]/50 rounded-2xl p-5 text-center text-xs sm:text-sm text-[#c4c7c7]">
                No hay más canciones en espera después de la actual. ¡Pide la siguiente!
              </div>
            ) : (
              (colaData.cola_tv || []).map((item, idx) => {
                const puedeIntentarPrioridad = idx >= 1;
                const bloqueadoPorOtraPrioridad = Boolean(prioridadActiva);
                const sinCreditosPrioridad = creditosDisponibles < costoPrioridad;

                return (
                <div
                  key={item.id}
                  className={`w-full max-w-full overflow-hidden rounded-2xl p-3 flex flex-col gap-2.5 border ${
                    item.prioritaria
                      ? 'bg-[#2a210d] border-[#e9c176] shadow-md'
                      : item.es_mi_mesa
                        ? 'bg-[#242016] border-[#e9c176]/60'
                        : 'bg-[#1a1c1c] border-[#444748]/50'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className="w-7 h-7 rounded-full bg-[#121414] border border-[#444748] flex items-center justify-center text-[11px] font-bold text-[#e9c176] shrink-0 mt-0.5">
                      {idx + 1}
                    </div>

                    <div className="relative w-24 aspect-video rounded-xl overflow-hidden shrink-0 bg-[#0d0e0f]">
                      <img
                        src={item.thumbnail_url}
                        alt={item.titulo}
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute bottom-1 right-1 bg-black/80 text-[10px] font-medium px-1.5 py-0.5 rounded text-white">
                        {formatDuration(item.duracion_seg)}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-[#e3e2e2] line-clamp-2 break-words leading-snug">
                        {item.titulo}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        <span
                          className={`text-[11px] font-medium ${
                            item.es_mi_mesa ? 'text-[#e9c176]' : 'text-[#c4c7c7]'
                          }`}
                        >
                          {item.es_mi_mesa ? 'Tu mesa' : item.referencia_mesa}
                        </span>
                        {item.prioritaria && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#e9c176] text-[#261900]">
                            ⚡ Siguiente con prioridad
                          </span>
                        )}
                        {item.va_a_volver_a_sonar && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-200 border border-amber-400/40">
                            Volverá a sonar
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {puedeIntentarPrioridad && (
                    <div className="flex justify-end pt-1.5 border-t border-[#444748]/30">
                      <button
                        type="button"
                        disabled={Boolean(prioritizingId)}
                        onClick={() => {
                          if (bloqueadoPorOtraPrioridad) {
                            setFeedback({
                              type: 'err',
                              text: `Ya hay una canción con prioridad en espera ("${prioridadActiva.titulo}"). Hasta que no empiece a reproducirse no se puede priorizar otra.`,
                            });
                            return;
                          }
                          if (sinCreditosPrioridad) {
                            setFeedback({
                              type: 'err',
                              text: `Necesitas ${costoPrioridad} créditos disponibles para pasar esta canción de siguiente.`,
                            });
                            return;
                          }
                          setItemToPrioritize(item);
                        }}
                        className={`w-full sm:w-auto min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                          bloqueadoPorOtraPrioridad || sinCreditosPrioridad
                            ? 'bg-[#292a2a] text-[#c4c7c7] border border-[#444748]/70 hover:border-[#e9c176]/50'
                            : 'bg-[#e9c176] text-[#261900] hover:bg-[#ffdea5]'
                        }`}
                      >
                        {bloqueadoPorOtraPrioridad
                          ? 'Prioridad en uso (esperando turno)'
                          : sinCreditosPrioridad
                            ? `⚡ Pasar de siguiente · requiere ${costoPrioridad} créd.`
                            : `⚡ Pasar de siguiente · ${costoPrioridad} créditos`}
                      </button>
                    </div>
                  )}
                </div>
                );
              })
            )}
          </section>
        )}

        {/* TAB 3: MIS PEDIDOS (incluye canciones que ya sonaron, cuántas veces sonaron y botón repetir) */}
        {activeTab === 'mias' && (
          <section className="space-y-3">
            {(colaData.mis_canciones || []).length === 0 ? (
              <div className="bg-[#1a1c1c] border border-[#444748]/50 rounded-2xl p-8 text-center text-sm text-[#c4c7c7]">
                Aún no has pedido canciones desde esta mesa.
              </div>
            ) : (
              (colaData.mis_canciones || []).map((item) => {
                const vecesSonada = Number(item.veces_sonada) || 0;
                let badgeClass = 'bg-[#604403]/60 text-[#ffdea5] border-[#e9c176]/50';
                let badgeLabel = 'En cola';

                if (item.estado === 'reproduciendo') {
                  badgeClass = 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
                  badgeLabel = 'Sonando ahora';
                } else if (item.estado === 'en_cola' && item.va_a_volver_a_sonar) {
                  badgeClass = 'bg-amber-500/20 text-amber-200 border-amber-400/50';
                  badgeLabel = 'Volverá a sonar';
                } else if (item.estado === 'reproducida') {
                  badgeClass = 'bg-[#292a2a] text-[#e3e2e2] border-[#444748]';
                  badgeLabel = 'Ya sonó';
                } else if (item.estado === 'eliminada') {
                  badgeClass = 'bg-red-500/15 text-red-300 border-red-400/40';
                  badgeLabel = item.credito_devuelto ? 'Retirada (+1 crédito)' : 'Retirada';
                }

                const isWaitingInQueue =
                  item.estado === 'en_cola' || waitingInQueueIds.has(item.youtube_video_id);
                const queueIdx = (colaData.cola_tv || []).findIndex(
                  (c) => Number(c.id) === Number(item.id)
                );
                const puedePriorizarDesdePedidos = item.estado === 'en_cola' && queueIdx >= 1;
                const canRepeat =
                  !isWaitingInQueue &&
                  creditosDisponibles >= 1 &&
                  submittingId !== item.youtube_video_id;

                return (
                  <div
                    key={item.id}
                    className={`bg-[#1a1c1c] border rounded-2xl p-3 flex flex-col gap-2.5 ${
                      item.estado === 'reproduciendo'
                        ? 'border-emerald-500/50 bg-emerald-950/15'
                        : 'border-[#444748]/50'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div className="relative w-24 aspect-video rounded-xl overflow-hidden shrink-0 bg-[#0d0e0f]">
                        <img
                          src={item.thumbnail_url}
                          alt={item.titulo}
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute bottom-1 right-1 bg-black/80 text-[10px] font-medium px-1.5 py-0.5 rounded text-white">
                          {formatDuration(item.duracion_seg)}
                        </span>
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-[#e3e2e2] line-clamp-2 leading-snug">
                          {item.titulo}
                        </p>
                        <p className="text-xs text-[#c4c7c7] truncate mt-0.5">{item.canal}</p>

                        <div className="flex flex-wrap items-center gap-1.5 mt-2">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${badgeClass}`}
                          >
                            {item.estado === 'reproduciendo' && <AudioSpectrum />}
                            {badgeLabel}
                          </span>

                          {item.prioritaria && item.estado === 'en_cola' && (
                            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#e9c176] text-[#261900]">
                              ⚡ Siguiente con prioridad
                            </span>
                          )}

                          {vecesSonada > 0 && (
                            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#121414] text-[#e9c176] border border-[#e9c176]/35">
                              Sonó {vecesSonada} {vecesSonada === 1 ? 'vez' : 'veces'}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {item.estado !== 'eliminada' && (
                      <div className="flex flex-col sm:flex-row justify-end gap-2 pt-1 border-t border-[#444748]/30">
                        {puedePriorizarDesdePedidos && (
                          <button
                            type="button"
                            disabled={Boolean(prioritizingId)}
                            onClick={() => {
                              if (prioridadActiva) {
                                setFeedback({
                                  type: 'err',
                                  text: `Ya hay una canción con prioridad en espera ("${prioridadActiva.titulo}"). Hasta que no empiece a reproducirse no se puede priorizar otra.`,
                                });
                                return;
                              }
                              if (creditosDisponibles < costoPrioridad) {
                                setFeedback({
                                  type: 'err',
                                  text: `Necesitas ${costoPrioridad} créditos disponibles para pasar esta canción de siguiente.`,
                                });
                                return;
                              }
                              setItemToPrioritize(item);
                            }}
                            className={`w-full sm:w-auto min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold transition ${
                              prioridadActiva || creditosDisponibles < costoPrioridad
                                ? 'bg-[#292a2a] text-[#c4c7c7] border border-[#444748]/70'
                                : 'bg-[#e9c176] text-[#261900] hover:bg-[#ffdea5]'
                            }`}
                          >
                            {prioridadActiva
                              ? 'Prioridad en uso'
                              : `⚡ Pasar de siguiente · ${costoPrioridad} créditos`}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={!canRepeat}
                          onClick={() => handlePedirCancion(item)}
                          className={`w-full sm:w-auto min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold transition ${
                            canRepeat
                              ? 'bg-[#2a2210] text-[#ffdea5] border border-[#e9c176]/50 hover:bg-[#604403]/70'
                              : 'bg-[#292a2a] text-[#8e9192] cursor-not-allowed'
                          }`}
                        >
                          {submittingId === item.youtube_video_id
                            ? 'Agregando...'
                            : isWaitingInQueue
                              ? 'En espera en cola'
                              : creditosDisponibles < 1
                                ? 'Sin créditos para repetir'
                                : 'Volver a pedir · 1 crédito'}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </section>
        )}

        {/* TAB 4: PEDIR A MI MESA DESDE QR */}
        {permitirPedidosQr && activeTab === 'carta' && (() => {
          const orderSelectedEntries = Object.entries(orderCart).filter(([, q]) => Number(q) > 0);
          const prodMap = new Map(catalogoMesa.productos.map((p) => [Number(p.id), p]));
          const orderTotal = orderSelectedEntries.reduce(
            (sum, [pid, qty]) => sum + (Number(prodMap.get(Number(pid))?.precio_mesa) || 0) * Number(qty),
            0
          );
          const orderCount = orderSelectedEntries.reduce((sum, [, qty]) => sum + Number(qty), 0);
          const filteredProducts = catalogoMesa.productos.filter((p) => {
            if (catalogCatId && Number(p.categoria_id) !== Number(catalogCatId)) return false;
            if (catalogSearch.trim()) {
              const q = catalogSearch.trim().toLowerCase();
              return (
                String(p.nombre || '').toLowerCase().includes(q) ||
                String(p.marca || '').toLowerCase().includes(q)
              );
            }
            return true;
          });
          return (
            <section
              className={`space-y-3.5 w-full max-w-full overflow-x-clip ${
                orderCount > 0 ? 'pb-20 sm:pb-6' : ''
              }`}
            >
              <div className="bg-[#1a1c1c] border border-[#e9c176]/40 rounded-2xl p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-headline-sm text-base sm:text-lg text-[#ffdea5]">
                      🍽️ Pedir a {sesion?.cuenta?.referencia_mesa || 'tu mesa'}
                    </h2>
                    <p className="text-[11px] text-[#c4c7c7]">
                      Tu pedido llega directo a barra y meseros con alerta inmediata en caja.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={loadCatalogoMesaData}
                    className="text-xs text-[#e9c176] font-medium hover:underline shrink-0"
                  >
                    Recargar
                  </button>
                </div>

                <input
                  type="text"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder="Buscar cerveza, licor, comida..."
                  className="w-full bg-[#121414] border border-[#444748] focus:border-[#e9c176] rounded-xl px-3 py-2 text-[16px] sm:text-sm text-[#e3e2e2] placeholder-[#8e9192] outline-none"
                />

                {catalogoMesa.categorias.length > 0 && (
                  <div className="flex gap-1.5 overflow-x-auto pb-1">
                    <button
                      type="button"
                      onClick={() => setCatalogCatId('')}
                      className={`shrink-0 px-3 py-1 rounded-full text-xs border transition ${
                        !catalogCatId
                          ? 'bg-[#e9c176] text-[#261900] border-[#e9c176] font-semibold'
                          : 'bg-[#121414] text-[#c4c7c7] border-[#444748]'
                      }`}
                    >
                      Todas
                    </button>
                    {catalogoMesa.categorias.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setCatalogCatId(String(c.id))}
                        className={`shrink-0 px-3 py-1 rounded-full text-xs border transition ${
                          String(catalogCatId) === String(c.id)
                            ? 'bg-[#e9c176] text-[#261900] border-[#e9c176] font-semibold'
                            : 'bg-[#121414] text-[#c4c7c7] border-[#444748]'
                        }`}
                      >
                        {c.nombre}
                      </button>
                    ))}
                  </div>
                )}
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#8e9192]">
                    <span>
                      {filteredProducts.length} {filteredProducts.length === 1 ? 'producto' : 'productos'}
                      {catalogoMesa.total > catalogoMesa.productos.length
                        ? ` (cargando ${catalogoMesa.productos.length}/${catalogoMesa.total}...)`
                        : ''}
                    </span>
                    {catalogoMesa.loadingMore && (
                      <span className="text-[#e9c176]">Cargando más productos...</span>
                    )}
                  </div>
              </div>

              {loadingCatalogo ? (
                <div className="bg-[#1a1c1c] border border-[#444748]/60 rounded-2xl p-6 text-center text-sm text-[#c4c7c7]">
                  Cargando productos de la carta...
                </div>
              ) : filteredProducts.length === 0 ? (
                <div className="bg-[#1a1c1c] border border-[#444748]/60 rounded-2xl p-6 text-center text-sm text-[#c4c7c7]">
                  No hay productos que coincidan con tu búsqueda.
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {filteredProducts.slice(0, orderVisibleCount).map((p) => {
                      const qty = Number(orderCart[p.id]) || 0;
                      return (
                        <div
                          key={p.id}
                          className="bg-[#1a1c1c] border border-[#444748]/70 rounded-xl p-3 flex items-center gap-3"
                        >
                          {p.foto_url && (
                            <img
                              src={p.foto_url}
                              alt={p.nombre}
                              className="w-14 h-14 rounded-lg object-cover shrink-0 bg-[#121414]"
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-[#e3e2e2] truncate">{p.nombre}</p>
                            <p className="text-xs font-bold text-[#e9c176]">{formatCOP(p.precio_mesa)}</p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {qty > 0 && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setOrderCart((prev) => ({
                                      ...prev,
                                      [p.id]: Math.max(0, (Number(prev[p.id]) || 0) - 1),
                                    }))
                                  }
                                  className="w-8 h-8 rounded-lg bg-[#292a2a] text-[#e3e2e2] font-bold"
                                >
                                  -
                                </button>
                                <span className="min-w-[20px] text-center text-sm font-bold text-[#ffdea5]">
                                  {qty}
                                </span>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setOrderCart((prev) => ({
                                  ...prev,
                                  [p.id]: Math.min(20, (Number(prev[p.id]) || 0) + 1),
                                }))
                              }
                              className="w-8 h-8 rounded-lg bg-[#e9c176] text-[#261900] font-bold"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {filteredProducts.length > orderVisibleCount && (
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setOrderVisibleCount((c) => c + 40)}
                        className="min-h-[40px] px-4 py-2 rounded-xl border border-[#e9c176]/60 bg-[#2a2210]/70 text-xs font-semibold text-[#ffdea5] hover:bg-[#604403]/70 transition"
                      >
                        Ver más productos (+{Math.min(40, filteredProducts.length - orderVisibleCount)})
                      </button>
                      <button
                        type="button"
                        onClick={() => setOrderVisibleCount(filteredProducts.length)}
                        className="min-h-[40px] px-3 py-2 rounded-xl border border-[#444748] text-xs text-[#c4c7c7] hover:text-white transition"
                      >
                        Ver todos ({filteredProducts.length})
                      </button>
                    </div>
                  )}
                </div>
              )}

              {orderCount > 0 && (
                <div className="bg-[#231f16] border border-[#e9c176]/70 rounded-2xl p-4 space-y-3 shadow-xl">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-[#c4c7c7]">
                      Resumen ({orderCount} {orderCount === 1 ? 'producto' : 'productos'})
                    </span>
                    <strong className="text-lg text-[#ffdea5]">{formatCOP(orderTotal)}</strong>
                  </div>
                  <input
                    type="text"
                    maxLength={120}
                    value={orderNota}
                    onChange={(e) => setOrderNota(e.target.value)}
                    placeholder="Nota opcional para barra/mesero (ej. bien frías, sin hielo)"
                    className="w-full bg-[#121414] border border-[#444748] rounded-xl px-3 py-2 text-[16px] sm:text-xs text-[#e3e2e2] placeholder-[#8e9192] outline-none"
                  />
                  <button
                    type="button"
                    disabled={sendingOrder}
                    onClick={handleConfirmarPedidoQr}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#e9c176] text-[#261900] font-bold text-sm hover:bg-[#ffdea5] disabled:opacity-50 transition"
                  >
                    {sendingOrder ? 'Enviando pedido...' : `Enviar pedido a mi mesa · ${formatCOP(orderTotal)}`}
                  </button>
                </div>
              )}
            </section>
          );
        })()}

        {/* TAB 5: OBSEQUIOS E INTERACCIONES ENTRE MESAS */}
        {permitirObsequiosMesas && activeTab === 'obsequios' && (() => {
          const giftSelectedEntries = Object.entries(giftCart).filter(([, q]) => Number(q) > 0);
          const prodMap = new Map(catalogoMesa.productos.map((p) => [Number(p.id), p]));
          const giftTotal = giftSelectedEntries.reduce(
            (sum, [pid, qty]) => sum + (Number(prodMap.get(Number(pid))?.precio_mesa) || 0) * Number(qty),
            0
          );
          const giftCount = giftSelectedEntries.reduce((sum, [, qty]) => sum + Number(qty), 0);
          const filteredGiftProducts = catalogoMesa.productos.filter((p) => {
            if (catalogCatId && Number(p.categoria_id) !== Number(catalogCatId)) return false;
            if (!catalogSearch.trim()) return true;
            const q = catalogSearch.trim().toLowerCase();
            return (
              String(p.nombre || '').toLowerCase().includes(q) ||
              String(p.marca || '').toLowerCase().includes(q)
            );
          });
          const respondedGifts = (interacciones.obsequios_recibidos || []).filter(
            (obs) => Boolean(obs.respuesta_codigo)
          );
          return (
            <section className="space-y-4 w-full max-w-full overflow-x-clip">
              {/* Historial breve de obsequios ya agradecidos (los pendientes aparecen en el banner superior de la cabecera) */}
              {respondedGifts.length > 0 && (
                <div className="space-y-2">
                  <h2 className="font-headline-sm text-sm text-[#c4c7c7]">
                    🥂 Obsequios agradecidos ({respondedGifts.length})
                  </h2>
                  {respondedGifts.map((obs) => (
                    <div
                      key={obs.id}
                      className="bg-[#181818] border border-[#444748]/60 rounded-2xl p-3.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold text-[#e9c176]">
                          🎁 De {obs.referencia_origen}: {obs.resumen_productos}
                        </p>
                        <span className="shrink-0 text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                          Respondido
                        </span>
                      </div>
                      <p className="text-[11px] text-[#e3e2e2]/80 italic">
                        &quot;{obs.mensaje_envio_texto}&quot;
                      </p>
                      <p className="text-[11px] text-emerald-300">
                        ✓ Tu respuesta: &quot;{obs.respuesta_texto}&quot;
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {/* Formulario enviar obsequio */}
              <div className="bg-[#1a1c1c] border border-[#e9c176]/40 rounded-2xl p-4 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-headline-sm text-base sm:text-lg text-[#ffdea5]">
                      🥂 Enviar un obsequio a otra mesa
                    </h2>
                    <p className="text-[11px] text-[#c4c7c7]">
                      Se carga directo a tu cuenta y el mesero lo lleva a la mesa que elijas.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => loadInteraccionesData()}
                    className="text-xs text-[#e9c176] font-medium hover:underline shrink-0"
                  >
                    Actualizar mesas
                  </button>
                </div>

                {loadingInteracciones ? (
                  <p className="text-xs text-[#c4c7c7]">Consultando mesas activas...</p>
                ) : interacciones.mesas_activas.length === 0 ? (
                  <div className="rounded-xl bg-[#121414] border border-[#444748]/60 p-3 text-xs text-[#c4c7c7]">
                    No hay otras mesas abiertas en este momento.
                  </div>
                ) : (
                  <>
                    <div>
                      <p className="text-xs font-semibold text-[#e3e2e2] mb-1.5">
                        1. ¿A qué mesa deseas obsequiar?
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {interacciones.mesas_activas.map((m) => {
                          const selected = String(giftDestCuentaId) === String(m.id);
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => setGiftDestCuentaId(String(m.id))}
                              className={`px-3 py-1.5 rounded-xl border text-xs font-semibold transition ${
                                selected
                                  ? 'bg-[#e9c176] text-[#261900] border-[#e9c176]'
                                  : 'bg-[#121414] text-[#e3e2e2] border-[#444748] hover:border-[#e9c176]/60'
                              }`}
                            >
                              {m.referencia_mesa} {m.tiene_qr_activo ? '🔔' : ''}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <p className="text-xs font-semibold text-[#e3e2e2]">
                          2. Elige qué producto obsequiar
                        </p>
                        <span className="text-[11px] text-[#8e9192]">
                          {filteredGiftProducts.length} disp.
                          {catalogoMesa.loadingMore ? ` (${catalogoMesa.productos.length}/${catalogoMesa.total}...)` : ''}
                        </span>
                      </div>
                      <input
                        type="text"
                        value={catalogSearch}
                        onChange={(e) => setCatalogSearch(e.target.value)}
                        placeholder="Filtrar producto de la carta..."
                        className="w-full mb-2 bg-[#121414] border border-[#444748] focus:border-[#e9c176] rounded-xl px-3 py-2 text-[16px] sm:text-xs text-[#e3e2e2] placeholder-[#8e9192] outline-none"
                      />
                      {catalogoMesa.categorias.length > 0 && (
                        <div className="flex gap-1.5 overflow-x-auto pb-2">
                          <button
                            type="button"
                            onClick={() => setCatalogCatId('')}
                            className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] border transition ${
                              !catalogCatId
                                ? 'bg-[#e9c176] text-[#261900] border-[#e9c176] font-semibold'
                                : 'bg-[#121414] text-[#c4c7c7] border-[#444748]'
                            }`}
                          >
                            Todas
                          </button>
                          {catalogoMesa.categorias.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => setCatalogCatId(String(c.id))}
                              className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] border transition ${
                                String(catalogCatId) === String(c.id)
                                  ? 'bg-[#e9c176] text-[#261900] border-[#e9c176] font-semibold'
                                  : 'bg-[#121414] text-[#c4c7c7] border-[#444748]'
                              }`}
                            >
                              {c.nombre}
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
                        {filteredGiftProducts.slice(0, giftVisibleCount).map((p) => {
                          const qty = Number(giftCart[p.id]) || 0;
                          return (
                            <div
                              key={p.id}
                              className="bg-[#121414] border border-[#444748]/70 rounded-xl p-2.5 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-[#e3e2e2] truncate">{p.nombre}</p>
                                <p className="text-[11px] font-bold text-[#e9c176]">{formatCOP(p.precio_mesa)}</p>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {qty > 0 && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setGiftCart((prev) => ({
                                          ...prev,
                                          [p.id]: Math.max(0, (Number(prev[p.id]) || 0) - 1),
                                        }))
                                      }
                                      className="w-7 h-7 rounded-lg bg-[#292a2a] text-[#e3e2e2] font-bold text-xs"
                                    >
                                      -
                                    </button>
                                    <span className="min-w-[18px] text-center text-xs font-bold text-[#ffdea5]">
                                      {qty}
                                    </span>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setGiftCart((prev) => ({
                                      ...prev,
                                      [p.id]: Math.min(20, (Number(prev[p.id]) || 0) + 1),
                                    }))
                                  }
                                  className="w-7 h-7 rounded-lg bg-[#e9c176] text-[#261900] font-bold text-xs"
                                >
                                  +
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      {filteredGiftProducts.length > giftVisibleCount && (
                        <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                          <button
                            type="button"
                            onClick={() => setGiftVisibleCount((c) => c + 40)}
                            className="px-3 py-1.5 rounded-xl border border-[#e9c176]/60 bg-[#2a2210]/70 text-[11px] font-semibold text-[#ffdea5] hover:bg-[#604403]/70 transition"
                          >
                            Ver más (+{Math.min(40, filteredGiftProducts.length - giftVisibleCount)})
                          </button>
                          <button
                            type="button"
                            onClick={() => setGiftVisibleCount(filteredGiftProducts.length)}
                            className="px-3 py-1.5 rounded-xl border border-[#444748] text-[11px] text-[#c4c7c7] hover:text-white transition"
                          >
                            Ver todos ({filteredGiftProducts.length})
                          </button>
                        </div>
                      )}
                    </div>

                    <div>
                      <p className="text-xs font-semibold text-[#e3e2e2] mb-1.5">
                        3. Elige un mensaje cordial
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {mensajesEnvio.map((msg) => (
                          <button
                            key={msg.codigo}
                            type="button"
                            onClick={() => setGiftMensajeCodigo(msg.codigo)}
                            className={`px-2.5 py-1.5 rounded-xl border text-xs transition ${
                              giftMensajeCodigo === msg.codigo
                                ? 'bg-[#e9c176] text-[#261900] border-[#e9c176] font-semibold'
                                : 'bg-[#121414] text-[#c4c7c7] border-[#444748]'
                            }`}
                          >
                            {msg.texto}
                          </button>
                        ))}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={sendingGift || !giftDestCuentaId || giftCount === 0}
                      onClick={handleEnviarObsequio}
                      className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#e9c176] text-[#261900] font-bold text-sm hover:bg-[#ffdea5] disabled:opacity-50 transition"
                    >
                      {sendingGift
                        ? 'Enviando obsequio...'
                        : giftCount > 0 && giftDestCuentaId
                          ? `Enviar obsequio (${formatCOP(giftTotal)} a tu mesa)`
                          : 'Selecciona mesa y producto para obsequiar'}
                    </button>
                  </>
                )}
              </div>

              {/* Obsequios enviados */}
              {interacciones.obsequios_enviados.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs uppercase tracking-wider text-[#c4c7c7] font-semibold">
                    Obsequios que has enviado
                  </h3>
                  {interacciones.obsequios_enviados.map((obs) => (
                    <div
                      key={obs.id}
                      className="bg-[#1a1c1c] border border-[#444748]/70 rounded-xl p-3 space-y-1 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-[#ffdea5]">Para {obs.referencia_destino}</strong>
                        <span className="text-[#e9c176] font-semibold">{formatCOP(obs.total)}</span>
                      </div>
                      <p className="text-[#e3e2e2]">{obs.resumen_productos}</p>
                      {obs.respuesta_texto ? (
                        <p className="text-emerald-300 font-medium pt-1">
                          🥂 {obs.referencia_destino} respondió: &quot;{obs.respuesta_texto}&quot;
                        </p>
                      ) : (
                        <p className="text-[#8e9192]">Enviado · esperando respuesta de su mesa</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          );
        })()}

        {/* TAB 6: PAQUETES DE CRÉDITOS CON CARGO A MESA */}
        {permitirCompraCreditos && activeTab === 'creditos' && (
          <section className="space-y-4">
            <div className="bg-[#1a1c1c] border border-[#e9c176]/40 rounded-2xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-[#c4c7c7]">
                    Saldo actual en tu mesa
                  </p>
                  <p className="text-2xl font-bold text-[#e9c176]">
                    {creditosDisponibles} {creditosDisponibles === 1 ? 'crédito' : 'créditos'} disponibles
                  </p>
                </div>
                {mostrarTotalCuenta && (
                  <button
                    type="button"
                    onClick={handleOpenCuentaDetalle}
                    className="text-right rounded-xl px-2.5 py-1.5 bg-[#121414]/70 hover:bg-[#232626] border border-[#444748]/60 hover:border-[#e9c176]/70 transition cursor-pointer"
                  >
                    <p className="text-[11px] uppercase tracking-wider text-[#c4c7c7]">
                      Cuenta {sesion?.cuenta?.referencia_mesa || 'Mesa'}
                    </p>
                    <p className="text-base font-semibold text-[#ffdea5]">
                      {formatCOP(sesion?.cuenta?.total_acumulado || 0)}
                    </p>
                    <p className="text-[10px] text-[#e9c176] font-semibold">
                      Ver detalle ›
                    </p>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-2 text-[11px] text-[#c4c7c7] pt-2 border-t border-[#444748]/40">
                <span className="px-2.5 py-1 rounded-full bg-[#121414] border border-[#444748]/60">
                  Por consumo: <strong className="text-[#e3e2e2]">{sesion?.creditos?.auto_ganados ?? 0}</strong>
                </span>
                <span className="px-2.5 py-1 rounded-full bg-[#121414] border border-[#444748]/60">
                  Comprados: <strong className="text-[#e9c176]">{sesion?.creditos?.comprados ?? 0}</strong>
                </span>
                <span className="px-2.5 py-1 rounded-full bg-[#121414] border border-[#444748]/60">
                  Cortesía / mesero: <strong className="text-[#e3e2e2]">{sesion?.creditos?.manuales ?? 0}</strong>
                </span>
              </div>

              <div className="bg-[#121414] border border-[#444748]/60 rounded-xl p-3 text-xs text-[#c4c7c7] leading-relaxed">
                También ganas{' '}
                <strong className="text-[#e9c176]">
                  {sesion?.reglas?.creditos_por_bloque ?? 2} créditos gratis por cada{' '}
                  {formatCOP(sesion?.reglas?.monto_por_bloque ?? 5000)}
                </strong>{' '}
                en pedidos de comida y bebida a tu mesa. Si quieres más créditos al instante, elige un paquete (se cargará a la cuenta de tu mesa como{' '}
                <strong className="text-[#ffdea5]">Créditos Rockola</strong>).
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {paquetesCreditos.map((pkg) => (
                <div
                  key={pkg.id}
                  className={`rounded-2xl p-4 flex flex-col justify-between gap-3 border transition ${
                    pkg.destacado
                      ? 'bg-gradient-to-b from-[#2a2210] to-[#1a1c1c] border-[#e9c176]/70 shadow-lg'
                      : 'bg-[#1a1c1c] border-[#444748]/70'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-[#e9c176]">
                        {pkg.creditos} {pkg.creditos === 1 ? 'crédito' : 'créditos'}
                      </span>
                      {pkg.destacado && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#e9c176] text-[#261900]">
                          Más pedido
                        </span>
                      )}
                      {pkg.maximo && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                          Máximo
                        </span>
                      )}
                    </div>

                    <h3 className="text-base font-bold text-[#ffdea5]">{pkg.nombre}</h3>
                    <p className="text-2xl font-extrabold text-[#e3e2e2]">
                      {formatCOP(pkg.precio)}
                    </p>
                    <p className="text-xs text-[#c4c7c7] leading-snug">{pkg.descripcion}</p>
                  </div>

                  <button
                    type="button"
                    disabled={buyingPackage}
                    onClick={() => setPackageToConfirm(pkg)}
                    className={`w-full min-h-[42px] px-4 py-2.5 rounded-xl text-sm font-semibold transition ${
                      pkg.destacado
                        ? 'bg-[#e9c176] text-[#261900] hover:bg-[#ffdea5]'
                        : 'bg-[#2a2210] text-[#ffdea5] border border-[#e9c176]/60 hover:bg-[#604403]/70'
                    } disabled:opacity-50`}
                  >
                    Pedir paquete
                  </button>
                </div>
              ))}
            </div>

            {feedback?.type === 'ok' && (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={() => setActiveTab('buscar')}
                  className="px-5 py-2.5 rounded-xl bg-[#e9c176] text-[#261900] font-semibold text-sm hover:bg-[#ffdea5] transition"
                >
                  Ir a buscar canciones
                </button>
              </div>
            )}
          </section>
        )}
      </main>

      {/* Modal de confirmación para cargar paquete a la cuenta */}
      {packageToConfirm && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-4 safe-area-modal">
          <div className="w-full max-w-md bg-[#1a1c1c] border border-[#e9c176]/60 rounded-2xl p-5 space-y-4 shadow-2xl">
            <div>
              <p className="text-[11px] uppercase tracking-widest text-[#e9c176] font-semibold">
                Confirmar pedido de créditos
              </p>
              <h2 className="font-headline-sm text-xl text-[#ffdea5] mt-1">
                {packageToConfirm.nombre}
              </h2>
            </div>

            <div className="bg-[#121414] border border-[#444748]/70 rounded-xl p-3.5 space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-[#c4c7c7]">Recibes al instante</span>
                <strong className="text-[#e9c176]">
                  +{packageToConfirm.creditos}{' '}
                  {packageToConfirm.creditos === 1 ? 'crédito' : 'créditos'}
                </strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#c4c7c7]">Se cargará a {sesion?.cuenta?.referencia_mesa || 'tu mesa'}</span>
                <strong className="text-[#ffdea5]">{formatCOP(packageToConfirm.precio)}</strong>
              </div>
              {mostrarTotalCuenta && (
                <div className="flex items-center justify-between">
                  <span className="text-[#c4c7c7]">Nuevo total estimado de la mesa</span>
                  <strong className="text-[#e3e2e2]">
                    {formatCOP((Number(sesion?.cuenta?.total_acumulado) || 0) + Number(packageToConfirm.precio || 0))}
                  </strong>
                </div>
              )}
              <p className="text-[11px] text-[#8e9192] pt-1 border-t border-[#444748]/40">
                Aparecerá en la cuenta de tu mesa bajo el ítem <strong>Créditos Rockola</strong>.
              </p>
            </div>

            <div className="flex flex-col-reverse sm:flex-row gap-2.5">
              <button
                type="button"
                disabled={buyingPackage}
                onClick={() => setPackageToConfirm(null)}
                className="w-full sm:w-auto flex-1 min-h-[44px] px-4 py-2.5 rounded-xl border border-[#444748] text-sm font-medium text-[#c4c7c7] hover:text-white transition"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={buyingPackage}
                onClick={handleConfirmarCompraPaquete}
                className="w-full sm:w-auto flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#e9c176] text-[#261900] text-sm font-bold hover:bg-[#ffdea5] disabled:opacity-50 transition"
              >
                {buyingPackage ? 'Cargando a tu mesa...' : 'Confirmar y cargar a mi mesa'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de confirmación para priorizar canción en la cola */}
      {itemToPrioritize && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-4 safe-area-modal">
          <div className="w-full max-w-md bg-[#1a1c1c] border border-[#e9c176]/60 rounded-2xl p-5 space-y-4 shadow-2xl">
            <div>
              <p className="text-[11px] uppercase tracking-widest text-[#e9c176] font-semibold">
                ⚡ Pasar canción de siguiente
              </p>
              <h2 className="font-headline-sm text-lg text-[#ffdea5] mt-1 break-words">
                {itemToPrioritize.titulo}
              </h2>
            </div>

            <div className="bg-[#121414] border border-[#444748]/70 rounded-xl p-3.5 space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-[#c4c7c7]">Costo adicional por prioridad</span>
                <strong className="text-[#e9c176]">{costoPrioridad} créditos</strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#c4c7c7]">Créditos restantes después</span>
                <strong className="text-[#ffdea5]">
                  {Math.max(0, creditosDisponibles - costoPrioridad)} créditos
                </strong>
              </div>
              <p className="text-[11px] text-[#8e9192] pt-1 border-t border-[#444748]/40 leading-relaxed">
                Esta canción pasará al puesto <strong>#1 de la fila</strong> sin interrumpir la canción actual. Las demás canciones conservarán exactamente el mismo orden detrás de ella.
              </p>
            </div>

            <div className="flex flex-col-reverse sm:flex-row gap-2.5">
              <button
                type="button"
                disabled={Boolean(prioritizingId)}
                onClick={() => setItemToPrioritize(null)}
                className="w-full sm:w-auto flex-1 min-h-[44px] px-4 py-2.5 rounded-xl border border-[#444748] text-sm font-medium text-[#c4c7c7] hover:text-white transition"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={Boolean(prioritizingId)}
                onClick={handleConfirmarPrioridad}
                className="w-full sm:w-auto flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#e9c176] text-[#261900] text-sm font-bold hover:bg-[#ffdea5] disabled:opacity-50 transition"
              >
                {prioritizingId ? 'Priorizando...' : `Confirmar (-${costoPrioridad} créditos)`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de confirmación para pasar a la siguiente canción (solo mesa dueña de la actual) */}
      {confirmSkipOpen && puedePasarSiguiente && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-4 safe-area-modal">
          <div className="w-full max-w-md bg-[#1a1c1c] border border-[#e9c176]/60 rounded-2xl p-5 space-y-4 shadow-2xl">
            <div>
              <p className="text-[11px] uppercase tracking-widest text-[#e9c176] font-semibold">
                ⏭ Pasar a la siguiente canción
              </p>
              <h2 className="font-headline-sm text-lg text-[#ffdea5] mt-1 break-words">
                {colaData.cola_tv?.[0]?.titulo || 'Siguiente canción en cola'}
              </h2>
            </div>

            <div className="bg-[#121414] border border-[#444748]/70 rounded-xl p-3.5 space-y-2 text-xs text-[#c4c7c7] leading-relaxed">
              <p>
                Tu mesa solicitó la canción que está sonando ({colaData.sonando_ahora?.titulo}). Al confirmar, se adelantará inmediatamente a{' '}
                <strong className="text-[#ffdea5]">{colaData.cola_tv?.[0]?.titulo}</strong> y la cola continuará en su orden normal.
              </p>
            </div>

            <div className="flex flex-col-reverse sm:flex-row gap-2.5">
              <button
                type="button"
                disabled={skippingSong}
                onClick={() => setConfirmSkipOpen(false)}
                className="w-full sm:w-auto flex-1 min-h-[44px] px-4 py-2.5 rounded-xl border border-[#444748] text-sm font-medium text-[#c4c7c7] hover:text-white transition"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={skippingSong}
                onClick={handleConfirmarSiguiente}
                className="w-full sm:w-auto flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#e9c176] text-[#261900] text-sm font-bold hover:bg-[#ffdea5] disabled:opacity-50 transition"
              >
                {skippingSong ? 'Cambiando canción...' : 'Pasar a la siguiente'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de obsequio recibido en tiempo real */}
      {incomingGiftModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-4 safe-area-modal">
          <div className="w-full max-w-md bg-[#1a1c1c] border border-[#e9c176]/80 rounded-2xl p-5 space-y-4 shadow-2xl">
            <div>
              <p className="text-[11px] uppercase tracking-widest text-[#e9c176] font-bold">
                🎁 ¡Nuevo obsequio para su mesa!
              </p>
              <h2 className="font-headline-sm text-xl text-[#ffdea5] mt-1">
                {incomingGiftModal.referencia_origen} l@s invitó
              </h2>
            </div>

            <div className="bg-[#121414] border border-[#444748]/70 rounded-xl p-3.5 space-y-2 text-sm">
              <p className="font-semibold text-[#e3e2e2]">{incomingGiftModal.resumen_productos}</p>
              <p className="text-xs italic text-[#ffdea5]">
                &quot;{incomingGiftModal.mensaje_envio_texto}&quot;
              </p>
              <p className="text-[11px] text-[#8e9192] pt-1 border-t border-[#444748]/40">
                El mesero o barra ya fue notificado para llevarlo a su mesa.
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#c4c7c7]">
                Envíen un saludo cordial para tod@s:
              </p>
              <div className="flex flex-col gap-1.5">
                {mensajesRespuesta.map((msg) => (
                  <button
                    key={msg.codigo}
                    type="button"
                    disabled={replyingGiftId === incomingGiftModal.id}
                    onClick={() => handleResponderObsequio(incomingGiftModal.id, msg.codigo)}
                    className="w-full text-left px-3.5 py-2.5 rounded-xl bg-[#2a2210] hover:bg-[#e9c176] hover:text-[#261900] border border-[#e9c176]/60 text-xs sm:text-sm text-[#ffdea5] font-semibold transition disabled:opacity-50"
                  >
                    {msg.texto}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIncomingGiftModal(null)}
              className="w-full min-h-[40px] px-4 py-2 rounded-xl border border-[#444748] text-xs font-medium text-[#c4c7c7] hover:text-white transition"
            >
              Responder después
            </button>
          </div>
        </div>
      )}

      {/* Guía visual iPhone: el botón Compartir propio del navegador (no el de apps sociales) */}
      {iosInstallModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-4 safe-area-modal">
          <div className="w-full max-w-md bg-[#1a1c1c] border border-[#e9c176]/75 rounded-2xl p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] uppercase tracking-widest text-[#e9c176] font-bold">
                  📲 Activar alertas con pantalla cerrada
                </p>
                <h2 className="font-headline-sm text-lg text-[#ffdea5] mt-1">
                  Cómo agregar a tu pantalla en iPhone
                </h2>
              </div>
              <button
                type="button"
                aria-label="Cerrar guía"
                onClick={() => setIosInstallModalOpen(false)}
                className="text-sm text-[#c4c7c7] hover:text-white px-2 py-1"
              >
                ✕
              </button>
            </div>

            <div className="bg-[#121414] border border-[#444748]/70 rounded-xl p-3.5 space-y-3 text-xs text-[#e3e2e2]">
              <p className="text-[11px] text-[#c4c7c7] leading-relaxed">
                Apple solo muestra <strong className="text-[#ffdea5]">&quot;Agregar a pantalla de inicio&quot;</strong> desde el ícono propio del navegador (no desde botones dentro de la página).
              </p>

              {pushState.iosBrowser === 'in_app' ? (
                <ol className="space-y-2 text-[#c4c7c7]">
                  <li>
                    <strong className="text-[#ffdea5]">1.</strong> Estás dentro de un navegador interno (WhatsApp/Instagram). Copia este enlace y ábrelo en <strong className="text-white">Safari</strong>.
                  </li>
                  <li>
                    <strong className="text-[#ffdea5]">2.</strong> En Safari toca el ícono <strong className="text-white">Compartir</strong> abajo y elige <strong className="text-white">&quot;Agregar a pantalla de inicio&quot;</strong>.
                  </li>
                </ol>
              ) : (
                <ol className="space-y-2.5 text-[#c4c7c7]">
                  <li className="flex items-start gap-2.5">
                    <span className="shrink-0 w-6 h-6 rounded-lg bg-[#2a2210] border border-[#e9c176]/60 inline-flex items-center justify-center text-[#ffdea5]">
                      <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
                        <polyline points="16 6 12 2 8 6" />
                        <line x1="12" y1="2" x2="12" y2="15" />
                      </svg>
                    </span>
                    <span>
                      <strong className="text-[#ffdea5]">1.</strong>{' '}
                      {pushState.iosBrowser === 'chrome'
                        ? 'Toca este ícono Compartir arriba a la derecha (junto a la barra de dirección de Chrome).'
                        : 'Toca este ícono Compartir en la barra inferior de Safari (abajo en el centro de tu pantalla).'}
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="shrink-0 w-6 h-6 rounded-lg bg-[#2a2210] border border-[#e9c176]/60 inline-flex items-center justify-center text-[#ffdea5] font-bold">
                      +
                    </span>
                    <span>
                      <strong className="text-[#ffdea5]">2.</strong> Desliza el menú hacia abajo y selecciona{' '}
                      <strong className="text-white">&quot;Agregar a pantalla de inicio&quot;</strong> →{' '}
                      <strong className="text-white">&quot;Agregar&quot;</strong>.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="shrink-0 w-6 h-6 rounded-lg bg-emerald-500/20 border border-emerald-400/50 inline-flex items-center justify-center text-xs">
                      🔔
                    </span>
                    <span>
                      <strong className="text-[#ffdea5]">3.</strong> Abre el ícono de <strong className="text-white">Lemalua</strong> en tu pantalla y acepta{' '}
                      <strong className="text-white">Permitir alertas</strong>. Solo haces esto 1 única vez: en próximas visitas abres la app directo y escaneas el QR de tu mesa ahí mismo.
                    </span>
                  </li>
                </ol>
              )}
            </div>

            <div className="space-y-2">
              {pushState.iosBrowser === 'in_app' && (
                <button
                  type="button"
                  onClick={handleCopyMesaLink}
                  className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-[#e9c176] text-[#261900] font-bold text-xs sm:text-sm hover:bg-[#ffdea5] transition"
                >
                  {copiedMesaLink ? '✓ Enlace copiado — pégalo en Safari' : '📋 Copiar enlace para abrir en Safari'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setIosInstallModalOpen(false)}
                className="w-full min-h-[42px] px-4 py-2 rounded-xl border border-[#e9c176]/50 bg-[#2a2210]/70 text-xs sm:text-sm font-semibold text-[#ffdea5] hover:bg-[#604403] transition"
              >
                Entendido · Seguir con alertas en vivo aquí
              </button>
            </div>

            {pushState.iosBrowser === 'safari' && (
              <div className="sm:hidden text-center text-[11px] text-[#ffdea5] pt-1 animate-bounce">
                ↓ Pulsa el ícono Compartir abajo en Safari ↓
              </div>
            )}
          </div>
        </div>
      )}

      <CuentaDetalleModal
        open={cuentaDetalleOpen}
        onClose={() => setCuentaDetalleOpen(false)}
        loading={cuentaDetalleLoading}
        error={cuentaDetalleError}
        data={cuentaDetalleData}
        onRefresh={() => loadCuentaDetalle()}
        formatCOP={formatCOP}
      />

      <QrScannerModal
        open={qrScannerOpen}
        onClose={() => setQrScannerOpen(false)}
        onDetected={handleQrDetected}
      />

      {/* Overlay flotante de reacciones en vivo estilo stream */}
      {(floatingParticles.length > 0 || recentReactionToast) && (
        <div
          aria-hidden="true"
          className="fixed right-2 sm:right-6 bottom-24 sm:bottom-16 z-40 pointer-events-none w-36 sm:w-44 h-[52vh] overflow-visible select-none"
        >
          {floatingParticles.map((p) => (
            <span
              key={p.id}
              style={{
                left: `${p.leftPct}%`,
                bottom: '12px',
                fontSize: `${(26 * p.scale).toFixed(1)}px`,
                '--drift-x': `${p.driftX}px`,
                '--sway-x': `${p.swayX}px`,
                '--rot': `${p.rot}deg`,
                '--dur': `${p.durationMs}ms`,
              }}
              className="absolute stream-emoji-particle inline-flex flex-col items-center drop-shadow-[0_4px_10px_rgba(0,0,0,0.65)]"
            >
              <span>{p.emoji}</span>
              {p.mesa && (
                <span className="mt-0.5 px-1.5 py-0.5 rounded-full bg-black/80 border border-[#e9c176]/50 text-[9px] font-bold text-[#ffdea5] whitespace-nowrap leading-none">
                  {p.mesa}
                </span>
              )}
            </span>
          ))}

          {recentReactionToast && (
            <div
              key={recentReactionToast.id}
              className="absolute right-0 bottom-0 stream-toast-pop px-2.5 py-1 rounded-full bg-[#1a1c1c]/90 border border-[#e9c176]/50 text-[11px] font-medium text-[#ffdea5] shadow-lg backdrop-blur-sm whitespace-nowrap"
            >
              {recentReactionToast.text}
            </div>
          )}
        </div>
      )}

      {/* Burbuja flotante de pedido (evita hacer scroll para enviar el pedido) */}
      {permitirPedidosQr && orderCartCount > 0 && (() => {
        const bubbleEntries = Object.entries(orderCart).filter(([, q]) => Number(q) > 0);
        const bubbleProdMap = new Map(catalogoMesa.productos.map((p) => [Number(p.id), p]));
        const bubbleTotal = bubbleEntries.reduce(
          (sum, [pid, qty]) => sum + (Number(bubbleProdMap.get(Number(pid))?.precio_mesa) || 0) * Number(qty),
          0
        );
        return (
          <>
            <div
              className="fixed inset-x-0 z-40 px-3 sm:px-4 pointer-events-none flex justify-center bottom-[calc(4.4rem+env(safe-area-inset-bottom,0px))] sm:bottom-6"
            >
              <button
                type="button"
                onClick={() => setOrderSummaryOpen(true)}
                className="pointer-events-auto w-full max-w-md min-h-[50px] px-4 py-2.5 rounded-full bg-gradient-to-r from-[#e9c176] via-[#ffdea5] to-[#e9c176] text-[#261900] shadow-[0_10px_28px_rgba(233,193,118,0.4)] border border-[#fff2d6]/80 flex items-center justify-between gap-3 active:scale-[0.98] transition"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="inline-flex items-center justify-center min-w-[26px] h-[26px] px-1.5 rounded-full bg-[#261900] text-[#ffdea5] text-xs font-extrabold">
                    {orderCartCount}
                  </span>
                  <span className="text-xs sm:text-sm font-extrabold truncate">
                    Solicitar pedido ({orderCartCount})
                  </span>
                </div>
                <span className="text-xs sm:text-sm font-extrabold whitespace-nowrap shrink-0">
                  {formatCOP(bubbleTotal)} ›
                </span>
              </button>
            </div>

            {orderSummaryOpen && (
              <div
                className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-2.5 sm:p-4 safe-area-modal"
                onClick={() => setOrderSummaryOpen(false)}
              >
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-label="Confirmar pedido a mi mesa"
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-md max-h-[82dvh] bg-[#1a1c1c] border border-[#e9c176]/75 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
                >
                  <div className="p-4 border-b border-[#444748]/60 flex items-center justify-between gap-2 bg-[#151717]">
                    <div className="min-w-0">
                      <p className="text-[11px] uppercase tracking-widest text-[#e9c176] font-bold">
                        🛎️ Confirmar pedido
                      </p>
                      <h2 className="font-headline-sm text-lg text-[#ffdea5] truncate">
                        {sesion?.cuenta?.referencia_mesa || 'Tu mesa'} · {orderCartCount}{' '}
                        {orderCartCount === 1 ? 'producto' : 'productos'}
                      </h2>
                    </div>
                    <button
                      type="button"
                      aria-label="Cerrar resumen de pedido"
                      onClick={() => setOrderSummaryOpen(false)}
                      className="text-sm text-[#c4c7c7] hover:text-white px-2 py-1"
                    >
                      ✕
                    </button>
                  </div>

                  <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
                    {bubbleEntries.map(([pid, rawQty]) => {
                      const qty = Number(rawQty) || 0;
                      const prod = bubbleProdMap.get(Number(pid));
                      const unitPrice = Number(prod?.precio_mesa) || 0;
                      return (
                        <div
                          key={`bubble-item-${pid}`}
                          className="bg-[#121414] border border-[#444748]/60 rounded-xl p-2.5 flex items-center justify-between gap-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-xs sm:text-sm font-semibold text-[#e3e2e2] truncate">
                              {prod?.nombre || `Producto #${pid}`}
                            </p>
                            <p className="text-[11px] text-[#e9c176] font-bold">
                              {formatCOP(unitPrice * qty)}
                              {qty > 1 ? (
                                <span className="text-[#8e9192] font-normal">
                                  {' '}
                                  ({formatCOP(unitPrice)} c/u)
                                </span>
                              ) : null}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setOrderCart((prev) => ({
                                  ...prev,
                                  [pid]: Math.max(0, (Number(prev[pid]) || 0) - 1),
                                }))
                              }
                              className="w-8 h-8 rounded-lg bg-[#292a2a] text-[#e3e2e2] font-bold"
                            >
                              -
                            </button>
                            <span className="min-w-[20px] text-center text-sm font-bold text-[#ffdea5]">
                              {qty}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setOrderCart((prev) => ({
                                  ...prev,
                                  [pid]: Math.min(20, (Number(prev[pid]) || 0) + 1),
                                }))
                              }
                              className="w-8 h-8 rounded-lg bg-[#e9c176] text-[#261900] font-bold"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      );
                    })}

                    <div className="pt-1">
                      <label className="block text-[11px] text-[#c4c7c7] mb-1">
                        Nota opcional para barra / mesero
                      </label>
                      <input
                        type="text"
                        maxLength={120}
                        value={orderNota}
                        onChange={(e) => setOrderNota(e.target.value)}
                        placeholder="Ej. bien frías, sin hielo, vaso con limón"
                        className="w-full bg-[#121414] border border-[#444748] focus:border-[#e9c176] rounded-xl px-3 py-2 text-[16px] sm:text-xs text-[#e3e2e2] placeholder-[#8e9192] outline-none"
                      />
                    </div>
                  </div>

                  <div className="p-4 border-t border-[#444748]/60 bg-[#151717] space-y-2.5">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-[#c4c7c7]">Total estimado</span>
                      <strong className="text-lg text-[#ffdea5]">{formatCOP(bubbleTotal)}</strong>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={sendingOrder}
                        onClick={() => {
                          setOrderCart({});
                          setOrderNota('');
                          setOrderSummaryOpen(false);
                        }}
                        className="px-3.5 min-h-[44px] rounded-xl border border-[#444748] text-xs font-semibold text-[#c4c7c7] hover:text-white disabled:opacity-50 transition"
                      >
                        Vaciar
                      </button>
                      <button
                        type="button"
                        disabled={sendingOrder}
                        onClick={handleConfirmarPedidoQr}
                        className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#e9c176] text-[#261900] font-extrabold text-sm hover:bg-[#ffdea5] disabled:opacity-50 transition"
                      >
                        {sendingOrder
                          ? 'Enviando pedido...'
                          : `Enviar pedido · ${formatCOP(bubbleTotal)}`}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </>
        );
      })()}

      {/* Barra inferior fija de acceso rápido en celular (Buscar, Cola, Pedidos, Pedir, Obsequiar, Créditos) */}
      <nav
        aria-label="Navegación rápida móvil"
        style={{
          gridTemplateColumns: `repeat(${navTabs.length}, minmax(0, 1fr))`,
          paddingBottom: 'max(0.45rem, env(safe-area-inset-bottom, 0px))',
        }}
        className="sm:hidden fixed bottom-0 inset-x-0 z-40 grid bg-[#121414]/95 backdrop-blur-md border-t border-[#444748]/80 shadow-[0_-8px_24px_rgba(0,0,0,0.55)]"
      >
        {navTabs.map((t) => {
          const isActive = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => handleSelectNavTab(t.id)}
              className={`relative flex flex-col items-center justify-center min-h-[54px] px-0.5 pt-1.5 pb-1 transition border-t-2 ${
                isActive
                  ? 'border-[#e9c176] bg-[#2a2210]/70 text-[#ffdea5]'
                  : 'border-transparent text-[#c4c7c7] hover:text-[#e3e2e2]'
              }`}
            >
              <span className="text-base leading-none" aria-hidden="true">
                {t.icon}
              </span>
              <span className="mt-1 text-[10px] font-semibold leading-none tracking-tight truncate max-w-full">
                {t.shortLabel}
              </span>
              {t.badge > 0 && (
                <span
                  className={`absolute top-1 right-1 inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full text-[9px] font-bold leading-none ${
                    t.alertBadge ? 'bg-rose-500 text-white' : 'bg-[#604403] text-[#ffdea5] border border-[#e9c176]/50'
                  }`}
                >
                  {t.badge > 99 ? '99+' : t.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
