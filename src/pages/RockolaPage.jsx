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

  // Actualización periódica para reflejar nuevos créditos cargados y avance de la cola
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
      setFeedback({ type: 'err', text: 'Escribe el nombre de una canción, artista o pega un enlace de YouTube.' });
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
      setFeedback({
        type: 'ok',
        text: `"${video.titulo}" fue agregada a la cola del ${sesion?.televisor?.nombre || 'televisor'}.`,
      });
      setSearchResults((prev) =>
        prev.map((item) =>
          item.youtube_video_id === video.youtube_video_id
            ? { ...item, ya_en_cola: true }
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

  // Vista cuando la mesa cerró, fue cancelada o el QR no es válido
  if (blockedInfo) {
    return (
      <div className="min-h-screen bg-[#121414] text-[#e3e2e2] flex items-center justify-center px-5 py-12">
        <div className="max-w-md w-full bg-[#1a1c1c] border border-[#e9c176]/30 rounded-xl p-7 text-center shadow-2xl">
          <img
            src="/lemalua.jpg"
            alt="Lemalua"
            className="w-20 h-20 rounded-full object-cover mx-auto mb-5 border border-[#e9c176]/50"
          />
          <span className="inline-block text-[11px] uppercase tracking-[0.2em] text-[#e9c176] mb-2">
            {blockedInfo.empresaNombre || 'Lemalua'} · Experiencia Musical
          </span>
          <h1 className="font-headline-md text-2xl sm:text-3xl text-[#ffdea5] mb-4">
            Acceso Musical No Disponible
          </h1>
          <p className="text-sm sm:text-base text-[#c4c7c7] leading-relaxed mb-6">
            {blockedInfo.message}
          </p>

          <div className="bg-[#121414] border border-[#444748]/60 rounded-lg p-4 mb-6 text-left text-xs text-[#c4c7c7] space-y-1.5">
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
              className="px-5 py-3 rounded-lg bg-[#e9c176] text-[#261900] font-semibold text-sm hover:bg-[#ffdea5] transition"
            >
              Ver Carta y Licores
            </Link>
            <a
              href="https://wa.me/573044606679?text=Hola%20Lemalua%2C%20quiero%20reservar%20una%20mesa%20para%20vivir%20la%20experiencia"
              target="_blank"
              rel="noreferrer"
              className="px-5 py-3 rounded-lg border border-[#e9c176]/50 text-[#e9c176] font-semibold text-sm hover:bg-[#e9c176]/10 transition"
            >
              Reservar Mesa
            </a>
          </div>
        </div>
      </div>
    );
  }

  const activeQueueIds = new Set(
    [
      colaData.sonando_ahora?.youtube_video_id,
      ...(colaData.cola_tv || []).map((c) => c.youtube_video_id),
    ].filter(Boolean)
  );

  return (
    <div className="min-h-screen bg-[#121414] text-[#e3e2e2] pb-20">
      {/* Cabecera fija de la mesa */}
      <header className="sticky top-0 z-30 bg-[#121414]/95 backdrop-blur border-b border-[#444748]/60">
        <div className="max-w-3xl mx-auto px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/lemalua.jpg"
              alt="Lemalua"
              className="w-10 h-10 rounded-full object-cover border border-[#e9c176]/60 shrink-0"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="font-headline-sm text-lg text-[#ffdea5] truncate">
                  {sesion?.empresa?.empresa_nombre || 'Lemalua'} Rockola
                </h1>
              </div>
              <p className="text-xs text-[#c4c7c7] truncate">
                {sesion?.cuenta?.referencia_mesa || 'Mesa'} ·{' '}
                <span className="text-[#e9c176] font-medium">
                  {sesion?.televisor?.nombre || 'Televisor'}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="bg-[#604403]/50 border border-[#e9c176]/60 rounded-lg px-3 py-1.5 text-right">
              <div className="text-[10px] uppercase tracking-wider text-[#ffdea5]">Créditos</div>
              <div className="text-lg font-bold leading-none text-[#e9c176]">
                {creditosDisponibles}
              </div>
            </div>
            <Link
              to="/catalogo"
              className="hidden sm:inline-flex px-3 py-2 rounded-lg border border-[#444748] text-xs text-[#c4c7c7] hover:border-[#e9c176] hover:text-[#e9c176] transition"
            >
              Ver Carta
            </Link>
          </div>
        </div>

        {/* Barra informativa de créditos */}
        <div className="max-w-3xl mx-auto px-4 pb-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#c4c7c7]">
          <span>
            Ganas{' '}
            <strong className="text-[#e9c176]">
              {sesion?.reglas?.creditos_por_bloque ?? 2} créditos
            </strong>{' '}
            por cada{' '}
            <strong className="text-[#e9c176]">
              {formatCOP(sesion?.reglas?.monto_por_bloque ?? 5000)}
            </strong>{' '}
            de consumo · Máx. {maxMin} min/canción
          </span>
          <button
            type="button"
            onClick={() => refreshAll({ silent: true })}
            className="text-[#e9c176] hover:underline"
          >
            Actualizar
          </button>
        </div>

        {/* Tabs */}
        <div className="max-w-3xl mx-auto px-4 flex border-t border-[#444748]/40">
          {[
            { id: 'buscar', label: 'Buscar Canción' },
            { id: 'cola', label: `En Cola (${(colaData.cola_tv || []).length})` },
            { id: 'mias', label: `Mis Pedidos (${(colaData.mis_canciones || []).length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`flex-1 py-2.5 text-xs sm:text-sm font-medium border-b-2 transition ${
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

      <main className="max-w-3xl mx-auto px-4 pt-5 space-y-5">
        {/* Banner sonando ahora */}
        {colaData.sonando_ahora && (
          <div className="bg-[#1e2020] border border-[#e9c176]/40 rounded-xl p-3.5 flex items-center gap-3">
            <img
              src={colaData.sonando_ahora.thumbnail_url}
              alt={colaData.sonando_ahora.titulo}
              className="w-16 h-12 rounded object-cover shrink-0"
            />
            <div className="min-w-0 flex-1">
              <div className="text-[10px] uppercase tracking-widest text-[#e9c176] font-semibold">
                Sonando Ahora en {sesion?.televisor?.nombre || 'TV'}
              </div>
              <p className="text-sm font-semibold text-[#e3e2e2] truncate">
                {colaData.sonando_ahora.titulo}
              </p>
              <p className="text-xs text-[#c4c7c7] truncate">
                Pedido por {colaData.sonando_ahora.referencia_mesa} ·{' '}
                {formatDuration(colaData.sonando_ahora.duracion_seg)}
              </p>
            </div>
          </div>
        )}

        {/* Alertas de estado */}
        {feedback && (
          <div
            className={`rounded-lg px-4 py-3 text-sm border ${
              feedback.type === 'ok'
                ? 'bg-[#1e2a1e] border-emerald-500/40 text-emerald-200'
                : 'bg-[#2a1a1a] border-red-400/40 text-red-200'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* TAB BUSCAR */}
        {activeTab === 'buscar' && (
          <section className="space-y-4">
            <form onSubmit={handleSearch} className="flex gap-2">
              <input
                type="text"
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                placeholder="Busca canción, artista o pega link de YouTube..."
                className="flex-1 bg-[#1e2020] border border-[#444748] focus:border-[#e9c176] rounded-lg px-4 py-3 text-sm text-[#e3e2e2] placeholder-[#8e9192] outline-none"
              />
              <button
                type="submit"
                disabled={searching}
                className="px-5 py-3 rounded-lg bg-[#e9c176] text-[#261900] font-semibold text-sm hover:bg-[#ffdea5] disabled:opacity-50 transition shrink-0"
              >
                {searching ? 'Buscando...' : 'Buscar'}
              </button>
            </form>

            {creditosDisponibles <= 0 && (
              <div className="bg-[#1a1c1c] border border-[#e9c176]/30 rounded-lg p-3.5 text-xs text-[#ffdea5]">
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
                const enCola = video.ya_en_cola || activeQueueIds.has(video.youtube_video_id);
                const disabled =
                  video.excede_duracion ||
                  enCola ||
                  creditosDisponibles < 1 ||
                  submittingId === video.youtube_video_id;

                let buttonLabel = 'Pedir (1 crédito)';
                if (submittingId === video.youtube_video_id) buttonLabel = 'Agregando...';
                else if (enCola) buttonLabel = 'Ya en cola';
                else if (video.es_en_vivo) buttonLabel = 'En vivo no permitido';
                else if (video.excede_duracion) buttonLabel = `Máx ${maxMin} min`;
                else if (creditosDisponibles < 1) buttonLabel = 'Sin créditos';

                return (
                  <div
                    key={video.youtube_video_id}
                    className="bg-[#1a1c1c] border border-[#444748]/60 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center gap-3"
                  >
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      <img
                        src={video.thumbnail_url}
                        alt={video.titulo}
                        className="w-24 h-16 rounded-lg object-cover shrink-0 bg-[#0d0e0f]"
                      />
                      <div className="min-w-0 flex-1">
                        <h3 className="text-sm font-semibold text-[#e3e2e2] line-clamp-2">
                          {video.titulo}
                        </h3>
                        <p className="text-xs text-[#c4c7c7] truncate mt-0.5">
                          {video.canal} · {formatDuration(video.duracion_seg)}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => handlePedirCancion(video)}
                      className={`px-4 py-2.5 rounded-lg text-xs font-semibold transition shrink-0 ${
                        disabled
                          ? 'bg-[#292a2a] text-[#8e9192] cursor-not-allowed'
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

        {/* TAB COLA DEL TV */}
        {activeTab === 'cola' && (
          <section className="space-y-3">
            {(colaData.cola_tv || []).length === 0 ? (
              <div className="bg-[#1a1c1c] border border-[#444748]/50 rounded-xl p-8 text-center text-sm text-[#c4c7c7]">
                No hay canciones en espera en el televisor. ¡Sé el primero en pedir una!
              </div>
            ) : (
              (colaData.cola_tv || []).map((item, idx) => (
                <div
                  key={item.id}
                  className={`rounded-xl p-3 flex items-center gap-3 border ${
                    item.es_mi_mesa
                      ? 'bg-[#242016] border-[#e9c176]/60'
                      : 'bg-[#1a1c1c] border-[#444748]/50'
                  }`}
                >
                  <span className="text-xs font-bold text-[#e9c176] w-6 text-center shrink-0">
                    #{idx + 1}
                  </span>
                  <img
                    src={item.thumbnail_url}
                    alt={item.titulo}
                    className="w-16 h-12 rounded object-cover shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-[#e3e2e2] truncate">{item.titulo}</p>
                    <p className="text-xs text-[#c4c7c7] truncate">
                      {item.es_mi_mesa ? (
                        <span className="text-[#e9c176] font-semibold">Tu mesa</span>
                      ) : (
                        item.referencia_mesa
                      )}{' '}
                      · {formatDuration(item.duracion_seg)}
                    </p>
                  </div>
                </div>
              ))
            )}
          </section>
        )}

        {/* TAB MIS CANCIONES */}
        {activeTab === 'mias' && (
          <section className="space-y-3">
            {(colaData.mis_canciones || []).length === 0 ? (
              <div className="bg-[#1a1c1c] border border-[#444748]/50 rounded-xl p-8 text-center text-sm text-[#c4c7c7]">
                Aún no has pedido canciones desde esta mesa.
              </div>
            ) : (
              (colaData.mis_canciones || []).map((item) => {
                const badgeMap = {
                  reproduciendo: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
                  en_cola: 'bg-[#604403]/60 text-[#ffdea5] border-[#e9c176]/50',
                  reproducida: 'bg-[#292a2a] text-[#c4c7c7] border-[#444748]',
                  eliminada: 'bg-red-500/15 text-red-300 border-red-400/40',
                };
                const labelMap = {
                  reproduciendo: 'Sonando',
                  en_cola: 'En cola',
                  reproducida: 'Reproducida',
                  eliminada: item.credito_devuelto ? 'Retirada (+1 crédito)' : 'Retirada',
                };

                return (
                  <div
                    key={item.id}
                    className="bg-[#1a1c1c] border border-[#444748]/50 rounded-xl p-3 flex items-center gap-3"
                  >
                    <img
                      src={item.thumbnail_url}
                      alt={item.titulo}
                      className="w-16 h-12 rounded object-cover shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-[#e3e2e2] truncate">{item.titulo}</p>
                      <p className="text-xs text-[#c4c7c7] truncate">
                        {item.canal} · {formatDuration(item.duracion_seg)}
                      </p>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full text-[11px] border shrink-0 ${
                        badgeMap[item.estado] || badgeMap.en_cola
                      }`}
                    >
                      {labelMap[item.estado] || item.estado}
                    </span>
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
