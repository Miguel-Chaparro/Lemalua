import React, { useState, useEffect, useCallback } from 'react';
import { useLocation } from 'react-router-dom';
import { getInteraccionesMesa, responderObsequioMesa } from '../utils/rockolaApi';
import { createRockolaRealtimeClient } from '../utils/rockolaRealtime';
import { triggerLiveAlertFeedback } from '../utils/rockolaPush';

export const ROCKOLA_TOKEN_STORAGE_KEY = 'lemalua_rockola_token';

const FALLBACK_REPLY_MESSAGES = [
  { codigo: 'mil_gracias', texto: '¡Mil gracias! ¡Salud por esa buena vibra de tod@s! 🥂✨' },
  { codigo: 'que_detallazo', texto: '¡Qué detallazo! L@s invitamos a seguir disfrutando 🙌🔥' },
  { codigo: 'pasense_brindar', texto: '¡Gracias! Pásense a brindar con nosotr@s 🍻' },
  { codigo: 'proxima_ronda', texto: '¡Se pasaron! La próxima ronda va por cuenta de nosotr@s 😉' },
  { codigo: 'muy_amables', texto: '¡Muchas gracias, muy amables! Un brindis para tod@s 🍸' },
];

export function GiftHeaderBanner({
  pendingGifts = [],
  replyMessages = [],
  replyingGiftId = null,
  onReply,
  feedbackText = '',
  compact = false,
}) {
  const [expanded, setExpanded] = useState(false);

  const activeGift = Array.isArray(pendingGifts) && pendingGifts.length > 0 ? pendingGifts[0] : null;
  const extraCount = Array.isArray(pendingGifts) && pendingGifts.length > 1 ? pendingGifts.length - 1 : 0;
  const replies =
    Array.isArray(replyMessages) && replyMessages.length > 0 ? replyMessages : FALLBACK_REPLY_MESSAGES;

  useEffect(() => {
    if (!activeGift) setExpanded(false);
  }, [activeGift?.id]);

  if (!activeGift && !feedbackText) return null;

  if (!activeGift && feedbackText) {
    return (
      <div className="w-full bg-emerald-950/90 border-b border-emerald-400/50 text-emerald-100 px-3 sm:px-4 py-1.5 text-center text-xs font-semibold">
        {feedbackText}
      </div>
    );
  }

  return (
    <div className="w-full bg-gradient-to-r from-[#3b1525] via-[#2b1f10] to-[#3b1525] border-b border-[#e9c176]/75 shadow-lg">
      <div className={`max-w-4xl mx-auto px-3 sm:px-4 ${compact ? 'py-2' : 'py-2.5'} space-y-2`}>
        <div className="flex items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="flex items-center flex-wrap gap-1.5">
              <span className="inline-flex items-center gap-1 text-xs sm:text-sm font-extrabold text-[#ffdea5]">
                🎁 ¡{activeGift.referencia_origen} l@s invitó!
              </span>
              {extraCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-bold">
                  +{extraCount} más
                </span>
              )}
              <span className="text-[11px] sm:text-xs font-semibold text-white truncate">
                · {activeGift.resumen_productos}
              </span>
            </div>
            {activeGift.mensaje_envio_texto && (
              <p className="text-[11px] text-[#e3e2e2]/90 italic truncate mt-0.5">
                &quot;{activeGift.mensaje_envio_texto}&quot;
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="shrink-0 min-h-[34px] px-3 py-1 rounded-xl bg-[#e9c176] hover:bg-[#ffdea5] text-[#261900] text-xs font-extrabold transition shadow"
          >
            {expanded ? 'Ocultar' : 'Responder 🥂'}
          </button>
        </div>

        {expanded && (
          <div className="pt-1.5 border-t border-[#e9c176]/30 flex flex-wrap gap-1.5">
            {replies.map((msg) => (
              <button
                key={msg.codigo}
                type="button"
                disabled={replyingGiftId === activeGift.id}
                onClick={async () => {
                  await onReply?.(activeGift.id, msg.codigo);
                  setExpanded(false);
                }}
                className="px-2.5 py-1.5 rounded-xl bg-[#1a150c]/95 hover:bg-[#e9c176] hover:text-[#261900] border border-[#e9c176]/60 text-[11px] sm:text-xs text-[#ffdea5] font-semibold transition disabled:opacity-50"
              >
                {replyingGiftId === activeGift.id ? 'Enviando...' : msg.texto}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function GlobalRockolaGiftHeader() {
  const location = useLocation();
  const [token, setToken] = useState(() => {
    try {
      const qsToken = new URLSearchParams(window.location.search).get('rockola')?.trim();
      if (qsToken) {
        sessionStorage.setItem(ROCKOLA_TOKEN_STORAGE_KEY, qsToken);
        return qsToken;
      }
      return sessionStorage.getItem(ROCKOLA_TOKEN_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [pendingGifts, setPendingGifts] = useState([]);
  const [replyMessages, setReplyMessages] = useState(FALLBACK_REPLY_MESSAGES);
  const [replyingGiftId, setReplyingGiftId] = useState(null);
  const [feedbackText, setFeedbackText] = useState('');

  useEffect(() => {
    const qsToken = new URLSearchParams(location.search || '').get('rockola')?.trim();
    if (qsToken) {
      try {
        sessionStorage.setItem(ROCKOLA_TOKEN_STORAGE_KEY, qsToken);
      } catch {
        // ignore
      }
      setToken(qsToken);
    } else {
      try {
        const stored = sessionStorage.getItem(ROCKOLA_TOKEN_STORAGE_KEY) || '';
        if (stored && stored !== token) setToken(stored);
      } catch {
        // ignore
      }
    }
  }, [location.search]);

  const loadPendingGifts = useCallback(async (activeToken) => {
    if (!activeToken) {
      setPendingGifts([]);
      return;
    }
    try {
      const data = await getInteraccionesMesa(activeToken);
      const received = Array.isArray(data?.obsequios_recibidos) ? data.obsequios_recibidos : [];
      setPendingGifts(received.filter((g) => !g.respuesta_codigo));
      if (Array.isArray(data?.mensajes_respuesta) && data.mensajes_respuesta.length > 0) {
        setReplyMessages(data.mensajes_respuesta);
      }
    } catch (err) {
      if (err?.status === 401 || err?.status === 403 || err?.code === 'MESA_INACTIVA' || err?.code === 'QR_INVALIDO') {
        try {
          sessionStorage.removeItem(ROCKOLA_TOKEN_STORAGE_KEY);
        } catch {
          // ignore
        }
        setToken('');
        setPendingGifts([]);
      }
    }
  }, []);

  useEffect(() => {
    if (!token) return undefined;
    void loadPendingGifts(token);

    const client = createRockolaRealtimeClient({
      token,
      onGiftReceived: (gift) => {
        if (!gift?.id || gift.respuesta_codigo) return;
        triggerLiveAlertFeedback('gift');
        setPendingGifts((prev) => [
          gift,
          ...prev.filter((g) => Number(g.id) !== Number(gift.id)),
        ]);
      },
      onRevoked: () => {
        try {
          sessionStorage.removeItem(ROCKOLA_TOKEN_STORAGE_KEY);
        } catch {
          // ignore
        }
        setToken('');
        setPendingGifts([]);
      },
    });

    return () => client.close();
  }, [token, loadPendingGifts]);

  const handleReply = async (obsequioId, respuestaCodigo) => {
    if (!token || !obsequioId || !respuestaCodigo || replyingGiftId) return;
    setReplyingGiftId(obsequioId);
    try {
      const res = await responderObsequioMesa(token, obsequioId, respuestaCodigo);
      const originRef = res?.obsequio?.referencia_origen || 'la mesa';
      setPendingGifts((prev) => prev.filter((g) => Number(g.id) !== Number(obsequioId)));
      setFeedbackText(`🥂 Respuesta enviada a ${originRef}`);
      setTimeout(() => setFeedbackText(''), 4000);
    } catch {
      void loadPendingGifts(token);
    } finally {
      setReplyingGiftId(null);
    }
  };

  if (!token) return null;

  return (
    <GiftHeaderBanner
      pendingGifts={pendingGifts}
      replyMessages={replyMessages}
      replyingGiftId={replyingGiftId}
      onReply={handleReply}
      feedbackText={feedbackText}
      compact
    />
  );
}
