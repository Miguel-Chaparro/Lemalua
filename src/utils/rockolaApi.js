const BILLING_BASE = (import.meta.env.VITE_BILLING_API_URL || 'https://billing.dommatos.com').replace(/\/+$/, '');

function isLocalDevHost() {
  if (typeof window === 'undefined') return false;
  const hostname = window.location.hostname.toLowerCase();
  return hostname === 'localhost' || hostname === '127.0.0.1';
}

function appendLocalEmpresaParam(path) {
  if (!isLocalDevHost()) return path;
  const sep = path.includes('?') ? '&' : '?';
  return `${path}${sep}empresa_host=lemalua.com`;
}

async function rockolaFetch(path, { token, method = 'GET', body } = {}) {
  const headers = {};
  if (body) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const finalPath = appendLocalEmpresaParam(path);
  const res = await fetch(`${BILLING_BASE}/api/public/rockola${finalPath}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok || !payload.success) {
    const err = new Error(payload?.error?.message || 'No fue posible conectar con la rockola');
    err.status = res.status;
    err.code = payload?.error?.code || 'ROCKOLA_ERROR';
    err.branding = payload?.branding || null;
    throw err;
  }

  return payload.data;
}

function getLocalEmpresaHost() {
  return isLocalDevHost() ? 'lemalua.com' : undefined;
}

export function getBillingWsUrl() {
  const wsBase = BILLING_BASE.replace(/^http/i, 'ws');
  return `${wsBase}/ws/realtime`;
}

export { getLocalEmpresaHost };

export function getRockolaSesion(token) {
  return rockolaFetch('/sesion', { token });
}

export function buscarYoutube(token, query) {
  return rockolaFetch(`/buscar?q=${encodeURIComponent(query)}`, { token });
}

export function getRockolaCola(token) {
  return rockolaFetch('/cola', { token });
}

export async function getRockolaEstado(token) {
  try {
    return await rockolaFetch('/estado', { token });
  } catch (err) {
    if (err?.status === 404) {
      const [sesion, cola] = await Promise.all([
        getRockolaSesion(token),
        getRockolaCola(token),
      ]);
      return { sesion, cola };
    }
    throw err;
  }
}

export function agregarCancionACola(token, youtubeVideoId) {
  return rockolaFetch('/cola', {
    token,
    method: 'POST',
    body: { youtube_video_id: youtubeVideoId },
  });
}

export function priorizarCancionEnCola(token, itemId) {
  return rockolaFetch(`/cola/${encodeURIComponent(itemId)}/priorizar`, {
    token,
    method: 'POST',
  });
}

export function siguienteCancionEnCola(token) {
  return rockolaFetch('/cola/siguiente', {
    token,
    method: 'POST',
  });
}

export function comprarPaqueteCreditos(token, paqueteId) {
  return rockolaFetch('/creditos/comprar', {
    token,
    method: 'POST',
    body: { paquete_id: paqueteId },
  });
}
