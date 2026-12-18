import { getBillingWsUrl, getLocalEmpresaHost } from './rockolaApi';

const PING_INTERVAL_MS = 25000;
const BASE_RECONNECT_MS = 1500;
const MAX_RECONNECT_MS = 25000;
const FALLBACK_RETRY_MS = 60000;

/**
 * Cliente WebSocket autenticado por token QR para Lemalua.
 * Maneja snapshot inicial, actualizaciones en vivo, reconexión consciente de visibilidad
 * y modo fallback HTTP automático si el proxy aún no soporta WebSocket Upgrade.
 */
export function createRockolaRealtimeClient({
  token,
  onSnapshot,
  onTvQueueUpdated,
  onCuentaUpdated,
  onRevoked,
  onStatusChange,
  onReaction,
  onReactionNotice,
  onGiftReceived,
  onGiftReplyReceived,
  onOrderAccepted,
  onOrderRejected,
  onWaiterOnTheWay,
}) {
  let ws = null;
  let status = 'connecting'; // 'connecting' | 'connected' | 'fallback' | 'closed'
  let manuallyClosed = false;
  let permanentlyBlocked = false;
  let reconnectTimer = null;
  let pingTimer = null;
  let attempt = 0;
  let preAuthCloseCount = 0;
  let authedThisSocket = false;

  const setStatus = (next) => {
    if (status === next) return;
    status = next;
    onStatusChange?.(next);
  };

  const clearTimers = () => {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (pingTimer) {
      clearInterval(pingTimer);
      pingTimer = null;
    }
  };

  const startPing = () => {
    if (pingTimer) clearInterval(pingTimer);
    pingTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({ type: 'ping' }));
        } catch {
          // Ignorar errores transitorios
        }
      }
    }, PING_INTERVAL_MS);
  };

  const scheduleReconnect = (delayOverride = null) => {
    if (manuallyClosed || permanentlyBlocked) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (reconnectTimer) return;

    const delay =
      delayOverride !== null
        ? delayOverride
        : preAuthCloseCount >= 2
          ? FALLBACK_RETRY_MS
          : Math.min(MAX_RECONNECT_MS, BASE_RECONNECT_MS * 2 ** Math.min(attempt, 4));

    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, delay);
  };

  const connect = () => {
    if (manuallyClosed || permanentlyBlocked || !token) return;
    if (typeof WebSocket === 'undefined') {
      setStatus('fallback');
      return;
    }
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    authedThisSocket = false;
    attempt += 1;
    if (preAuthCloseCount < 2) {
      setStatus('connecting');
    }

    try {
      ws = new WebSocket(getBillingWsUrl());
    } catch {
      preAuthCloseCount += 1;
      setStatus('fallback');
      scheduleReconnect();
      return;
    }

    ws.onopen = () => {
      try {
        ws.send(
          JSON.stringify({
            type: 'auth',
            scope: 'rockola',
            token,
            empresa_host: getLocalEmpresaHost(),
          })
        );
      } catch {
        // onclose manejará reconexión
      }
    };

    ws.onmessage = (event) => {
      let msg;
      try {
        msg = JSON.parse(String(event.data || ''));
      } catch {
        return;
      }

      if (msg.type === 'auth_ok') {
        authedThisSocket = true;
        attempt = 0;
        preAuthCloseCount = 0;
        setStatus('connected');
        startPing();
        return;
      }

      if (msg.type === 'auth_error' || msg.type === 'sesion_revocada') {
        permanentlyBlocked = true;
        clearTimers();
        onRevoked?.(msg);
        return;
      }

      if (msg.type === 'snapshot' && msg.data) {
        onSnapshot?.(msg.data);
        return;
      }

      if (msg.type === 'tv_queue_updated' && msg.data) {
        onTvQueueUpdated?.(msg.data);
        return;
      }

      if (msg.type === 'cuenta_updated' && msg.data) {
        onCuentaUpdated?.(msg.data);
        return;
      }

      if (msg.type === 'reaction' && msg.data) {
        onReaction?.(msg.data);
        return;
      }

      if (msg.type === 'reaction_notice' && msg.data) {
        onReactionNotice?.(msg.data);
        return;
      }

      if (msg.type === 'gift_received' && msg.data) {
        onGiftReceived?.(msg.data);
        return;
      }

      if (msg.type === 'gift_reply_received' && msg.data) {
        onGiftReplyReceived?.(msg.data);
        return;
      }

      if (msg.type === 'order_accepted' && msg.data) {
        onOrderAccepted?.(msg.data);
        return;
      }

      if (msg.type === 'order_rejected' && msg.data) {
        onOrderRejected?.(msg.data);
        return;
      }

      if (msg.type === 'waiter_on_the_way' && msg.data) {
        onWaiterOnTheWay?.(msg.data);
      }
    };

    ws.onerror = () => {
      // Delegar cierre/reconexión a onclose
    };

    ws.onclose = (event) => {
      clearTimers();
      ws = null;
      if (manuallyClosed || permanentlyBlocked) return;

      if (event?.code === 4401 || event?.code === 4403) {
        permanentlyBlocked = true;
        onRevoked?.({ code: 'MESA_INACTIVA', reason: event?.reason || 'closed' });
        return;
      }

      if (!authedThisSocket) {
        preAuthCloseCount += 1;
      }
      setStatus('fallback');
      scheduleReconnect();
    };
  };

  const handleVisibilityChange = () => {
    if (typeof document === 'undefined' || manuallyClosed || permanentlyBlocked) return;
    if (document.visibilityState === 'hidden') {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      return;
    }

    if (!ws || ws.readyState === WebSocket.CLOSED) {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      connect();
    }
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }

  connect();

  return {
    send(payload) {
      if (!ws || ws.readyState !== WebSocket.OPEN) return false;
      try {
        ws.send(JSON.stringify(payload));
        return true;
      } catch {
        return false;
      }
    },
    getStatus() {
      return status;
    },
    close() {
      manuallyClosed = true;
      setStatus('closed');
      clearTimers();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (ws) {
        try {
          ws.close(1000, 'client_unmount');
        } catch {
          // Ignorar
        }
        ws = null;
      }
    },
  };
}
