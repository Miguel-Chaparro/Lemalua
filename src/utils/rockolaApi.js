const BILLING_BASE = (import.meta.env.VITE_BILLING_API_URL || 'https://billing.dommatos.com').replace(/\/+$/, '');

function resolveEmpresaHostHeader() {
  if (typeof window === 'undefined') return 'lemalua.com';
  const hostname = window.location.hostname.toLowerCase();
  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    return 'lemalua.com';
  }
  return hostname;
}

async function rockolaFetch(path, { token, method = 'GET', body } = {}) {
  const headers = {
    'Content-Type': 'application/json',
    'X-Empresa-Host': resolveEmpresaHostHeader(),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${BILLING_BASE}/api/public/rockola${path}`, {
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

export function getRockolaSesion(token) {
  return rockolaFetch('/sesion', { token });
}

export function buscarYoutube(token, query) {
  return rockolaFetch(`/buscar?q=${encodeURIComponent(query)}`, { token });
}

export function getRockolaCola(token) {
  return rockolaFetch('/cola', { token });
}

export function agregarCancionACola(token, youtubeVideoId) {
  return rockolaFetch('/cola', {
    token,
    method: 'POST',
    body: { youtube_video_id: youtubeVideoId },
  });
}
