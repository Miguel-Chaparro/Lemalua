import React, { useState, useEffect, useCallback } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  getRockolaCola,
  buscarYoutube,
  getRockolaSesion,
  agregarCancionACola,
} from '../utils/rockolaApi';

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
  const qrToken = (paramToken || searchParams.get('token') || '').trim();

  const [loading, setLoading] = useState(true);
  const [blockedInfo, setBlockedInfo] = useState(null);
  const [sesion, setSesion] = useState(null);
  const [colaData, setColaData] = useState({
    sonando_ahora: null,
    cola_tv: [],
    mis_canciones: [],
    creditos_disponibles: 0,
  });

  const [activeTab, setActiveTab] = useState('buscar'); // 'buscar' | 'cola' | 'mias'
  const [queryInput, setQueryInput] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [submittingId, setSubmittingId] = useState(null);
  const [feedback, setFeedback] = useState(null); // { type: 'ok' | 'err', text: string }

  const handleBlockedError = useCallback((err) => {
    const blockedCodes = new Set([
      'QR_TOKEN_REQUIRED',
      'QR_INVALIDO',
      'MESA_INACTIVA',
      'DOMINIO_NO_AUTORIZADO',
      'ROCKOLA_DESACTIVADA',
    ]);
    if (blockedCodes.has(err?.code) || err?.status === 401 || err?.status === 403) {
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

  const refreshAll = useCallback(
    async ({ silent = false } = {}) => {
      if (!qrToken) {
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
        const [sesRes, colaRes] = await Promise.all([
          getRockolaSesion(qrToken),
          getRockolaCola(qrToken),
        ]);
        setSesion(sesRes);
        setColaData(colaRes);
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
    refreshAll();
  }, [refreshAll]);

  // Actualización periódica para reflejar créditos cargados y avance real de canciones
  useEffect(() => {
    if (!qrToken || blockedInfo) return undefined;
    const timer = setInterval(() => {
      refreshAll({ silent: true });
    }, 8000);
    return () => clearInterval(timer);
  }, [qrToken, blockedInfo, refreshAll]);

  const handleSearch = async (e) => {
    e.preventDefault();
    const q = queryInput.trim();
    if (q.length < 2) {
      setFeedback({
        type: 'err',
        text: 'Escribe el nombre de una canción, artista o pega un enlace de YouTube.',
      });
      return;
    }

    setSearching(true);
    setFeedback(null);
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

  const handlePedirCancion = async (video) => {
    if (!video || submittingId) return;
    setSubmittingId(video.youtube_video_id);
    setFeedback(null);
    try {
      const res = await agregarCancionACola(qrToken, video.youtube_video_id);
      const tvName = sesion?.televisor?.nombre || 'televisor';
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

  const creditosDisponibles =
    sesion?.creditos?.disponibles ?? colaData?.creditos_disponibles ?? 0;
  const maxMin = Math.max(1, Math.round((sesion?.reglas?.max_duracion_seg || 420) / 60));

  if (loading) {
    return (
      <div className="min-h-screen bg-[#121414] text-[#e3e2e2] flex flex-col items-center justify-center px-6">
        <div className="w-12 h-12 rounded-full border-2 border-[#e9c176]/30 border-t-[#e9c176] animate-spin mb-4" />
        <p className="font-headline-sm text-xl text-[#e9c176]">Conectando con tu mesa...</p>
      </div>
    );
  }

  if (blockedInfo) {
    return (
      <div className="min-h-screen bg-[#121414] text-[#e3e2e2] flex items-center justify-center px-4 py-10">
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

          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link
              to="/catalogo"
              className="px-5 py-3 rounded-xl bg-[#e9c176] text-[#261900] font-semibold text-sm hover:bg-[#ffdea5] transition"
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
      </div>
    );
  }

  const waitingInQueueIds = new Set((colaData.cola_tv || []).map((c) => c.youtube_video_id));
  const totalColaActiva = (colaData.cola_tv || []).length + (colaData.sonando_ahora ? 1 : 0);

  return (
    <div className="min-h-screen bg-[#121414] text-[#e3e2e2] pb-24 overflow-x-hidden">
      {/* Cabecera compacta optimizada para móvil */}
      <header className="sticky top-0 z-30 bg-[#121414]/95 backdrop-blur border-b border-[#444748]/60">
        <div className="max-w-3xl mx-auto px-3 sm:px-4 py-3 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/lemalua.jpg"
              alt="Lemalua"
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-full object-cover border border-[#e9c176]/60 shrink-0"
            />
            <div className="min-w-0">
              <h1 className="font-headline-sm text-base sm:text-lg text-[#ffdea5] truncate leading-tight">
                {sesion?.empresa?.empresa_nombre || 'Lemalua'} Rockola
              </h1>
              <p className="text-[11px] sm:text-xs text-[#c4c7c7] truncate">
                {sesion?.cuenta?.referencia_mesa || 'Mesa'} ·{' '}
                <span className="text-[#e9c176] font-medium">
                  {sesion?.televisor?.nombre || 'Televisor'}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="bg-[#604403]/55 border border-[#e9c176]/60 rounded-xl px-2.5 sm:px-3 py-1.5 text-center min-w-[68px]">
              <div className="text-[9px] sm:text-[10px] uppercase tracking-wider text-[#ffdea5] leading-none mb-0.5">
                Créditos
              </div>
              <div className="text-base sm:text-lg font-bold leading-none text-[#e9c176]">
                {creditosDisponibles}
              </div>
            </div>
            <Link
              to="/catalogo"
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
          <div className="flex items-center gap-3 shrink-0">
            <Link to="/catalogo" className="sm:hidden text-[#c4c7c7] hover:text-[#e9c176]">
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

        {/* Tabs táctiles cómodas en celular */}
        <div className="max-w-3xl mx-auto px-2 sm:px-4 grid grid-cols-3 border-t border-[#444748]/40">
          {[
            { id: 'buscar', label: 'Buscar' },
            { id: 'cola', label: `Cola (${totalColaActiva})` },
            { id: 'mias', label: `Mis Pedidos (${(colaData.mis_canciones || []).length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`min-h-[44px] py-2.5 px-1 text-xs sm:text-sm font-medium border-b-2 transition text-center truncate ${
                activeTab === t.id
                  ? 'border-[#e9c176] text-[#e9c176]'
                  : 'border-transparent text-[#c4c7c7] hover:text-[#e3e2e2]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-3 sm:px-4 pt-4 space-y-4">
        {/* Tarjeta Sonando Ahora */}
        {colaData.sonando_ahora && (
          <div className="bg-gradient-to-r from-[#231f16] to-[#1a1c1c] border border-[#e9c176]/50 rounded-2xl p-3 sm:p-3.5 flex items-center gap-3 shadow-lg">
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
        )}

        {/* Alertas */}
        {feedback && (
          <div
            className={`rounded-xl px-3.5 py-3 text-xs sm:text-sm border leading-snug ${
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
          <section className="space-y-3.5">
            <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                placeholder="Busca canción, artista o pega link de YouTube..."
                className="w-full flex-1 bg-[#1e2020] border border-[#444748] focus:border-[#e9c176] rounded-xl px-3.5 py-3 text-sm text-[#e3e2e2] placeholder-[#8e9192] outline-none"
              />
              <button
                type="submit"
                disabled={searching}
                className="w-full sm:w-auto min-h-[44px] px-5 py-3 rounded-xl bg-[#e9c176] text-[#261900] font-semibold text-sm hover:bg-[#ffdea5] disabled:opacity-50 transition shrink-0"
              >
                {searching ? 'Buscando...' : 'Buscar'}
              </button>
            </form>

            {creditosDisponibles <= 0 && (
              <div className="bg-[#1a1c1c] border border-[#e9c176]/30 rounded-xl p-3.5 text-xs text-[#ffdea5] leading-relaxed">
                Actualmente tienes <strong>0 créditos</strong>. Pide nuevos productos en tu mesa o solicita créditos al mesero para seguir agregando canciones.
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
                    className="bg-[#1a1c1c] border border-[#444748]/60 rounded-2xl p-3 flex flex-col sm:flex-row sm:items-center gap-3"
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
                        <h3 className="text-sm font-semibold text-[#e3e2e2] line-clamp-2 leading-snug">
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
                  <p className="text-[11px] font-medium mt-1 text-[#e9c176]">
                    {colaData.sonando_ahora.es_mi_mesa
                      ? 'Tu mesa'
                      : colaData.sonando_ahora.referencia_mesa}
                  </p>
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
              (colaData.cola_tv || []).map((item, idx) => (
                <div
                  key={item.id}
                  className={`rounded-2xl p-3 flex items-start gap-3 border ${
                    item.es_mi_mesa
                      ? 'bg-[#242016] border-[#e9c176]/60'
                      : 'bg-[#1a1c1c] border-[#444748]/50'
                  }`}
                >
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
                    <p className="text-sm font-semibold text-[#e3e2e2] line-clamp-2 leading-snug">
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
                      {item.va_a_volver_a_sonar && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-200 border border-amber-400/40">
                          Volverá a sonar
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ))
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

                          {vecesSonada > 0 && (
                            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#121414] text-[#e9c176] border border-[#e9c176]/35">
                              Sonó {vecesSonada} {vecesSonada === 1 ? 'vez' : 'veces'}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {item.estado !== 'eliminada' && (
                      <div className="flex justify-end pt-1 border-t border-[#444748]/30">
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
      </main>
    </div>
  );
}
