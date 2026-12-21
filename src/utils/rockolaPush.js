import { getPushPublicKey, subscribePush, unsubscribePush } from './rockolaApi';

let sharedClientAudioCtx = null;

function base64UrlToUint8Array(base64Url) {
  const padding = '='.repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function getPushSupportState() {
  if (typeof window === 'undefined') {
    return {
      supported: false,
      permission: 'default',
      isIos: false,
      isAndroid: false,
      isAndroidInApp: false,
      isStandalone: false,
      isIosSafariNotStandalone: false,
      iosBrowser: 'safari',
      mode: 'in_app',
    };
  }
  const hasPush =
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window;
  const ua = window.navigator.userAgent || '';
  const isIos = /iPad|iPhone|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const isAndroidInApp =
    isAndroid && (/; wv\)|WebView|FBAN|FBAV|Instagram|WhatsApp|Snapchat|Line|MicroMessenger/i.test(ua) || !hasPush);
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    window.navigator.standalone === true;
  let iosBrowser = 'safari';
  if (isIos) {
    if (/CriOS/i.test(ua)) {
      iosBrowser = 'chrome';
    } else if (/FBAN|FBAV|Instagram|WhatsApp|Snapchat|Line/i.test(ua)) {
      iosBrowser = 'in_app';
    }
  }
  return {
    supported: hasPush,
    permission: 'Notification' in window ? Notification.permission : 'unsupported',
    isIos,
    isAndroid,
    isAndroidInApp,
    isStandalone,
    isIosSafariNotStandalone: isIos && !isStandalone,
    iosBrowser,
    mode: hasPush ? 'push' : 'in_app',
  };
}

function uint8ArraysEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export async function getExistingPushSubscription() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const reg =
      (await navigator.serviceWorker.getRegistration('/')) ||
      (await navigator.serviceWorker.getRegistration());
    if (!reg?.pushManager) return null;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

async function ensureSwAndSubscribeWithServer(token) {
  const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;

  const keyRes = await getPushPublicKey(token);
  const publicKey = keyRes?.public_key;
  if (!publicKey) {
    throw new Error('No se recibió llave pública VAPID del servidor.');
  }

  const expectedKey = base64UrlToUint8Array(publicKey);
  let sub = await reg.pushManager.getSubscription();
  if (sub && sub.options?.applicationServerKey) {
    const currentKey = new Uint8Array(sub.options.applicationServerKey);
    if (!uint8ArraysEqual(currentKey, expectedKey)) {
      try {
        await sub.unsubscribe();
      } catch {
        // ignore
      }
      sub = null;
    }
  }

  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: expectedKey,
    });
  }

  const jsonSub = typeof sub.toJSON === 'function' ? sub.toJSON() : sub;
  await subscribePush(token, jsonSub);
  return { ...(jsonSub || {}), subscribed: true, fallbackInApp: false };
}

export async function syncExistingPushIfGranted(token) {
  const state = getPushSupportState();
  if (!state.supported || state.permission !== 'granted' || !token) {
    return { subscribed: false, reason: state.permission };
  }
  try {
    return await ensureSwAndSubscribeWithServer(token);
  } catch (err) {
    console.warn('[Rockola Push] No se pudo sincronizar suscripción existente:', err?.message || err);
    return { subscribed: false, reason: 'sync_error' };
  }
}

export async function showLocalSystemNotification({ title, body, tag, data = {} }) {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;
  const options = {
    body: body || 'Revisa tu mesa en Lemalua.',
    icon: '/favicon.png',
    badge: '/favicon.png',
    tag: tag || 'lemalua-rockola',
    renotify: true,
    silent: false,
    requireInteraction: true,
    vibrate: [220, 100, 220, 100, 280],
    data,
  };
  try {
    if ('serviceWorker' in navigator) {
      const reg =
        (await navigator.serviceWorker.getRegistration('/')) ||
        (await navigator.serviceWorker.getRegistration());
      if (reg?.showNotification) {
        await reg.showNotification(title || 'Lemalua Rockola', options);
        return true;
      }
    }
    // Respaldo si el SW aún no está registrado
    // eslint-disable-next-line no-new
    new Notification(title || 'Lemalua Rockola', options);
    return true;
  } catch {
    return false;
  }
}

export async function registerAndSubscribePush(token) {
  const state = getPushSupportState();
  if (!state.supported) {
    if (state.isIosSafariNotStandalone) {
      return { subscribed: false, fallbackInApp: true, reason: 'ios_safari_no_push' };
    }
    return { subscribed: false, fallbackInApp: true, reason: 'unsupported_browser' };
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }
  if (permission === 'denied') {
    throw new Error(
      state.isIos
        ? 'Permiso bloqueado en iPhone. Actívalo en Ajustes → Notificaciones → Lemalua y recarga.'
        : 'Permiso de notificaciones bloqueado en este navegador. Habilítalo en el ícono del candado.'
    );
  }
  if (permission !== 'granted') {
    throw new Error('Debes aceptar el permiso de notificaciones para recibir alertas.');
  }

  return ensureSwAndSubscribeWithServer(token);
}

export async function unsubscribePushSession(token) {
  const sub = await getExistingPushSubscription();
  const endpoint = sub?.endpoint || null;
  if (sub) {
    try {
      await sub.unsubscribe();
    } catch {
      // ignore
    }
  }
  if (token) {
    await unsubscribePush(token, endpoint).catch(() => {});
  }
}

export function unlockClientAudio() {
  if (typeof window === 'undefined') return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!sharedClientAudioCtx) sharedClientAudioCtx = new Ctx();
    if (sharedClientAudioCtx.state === 'suspended') {
      sharedClientAudioCtx.resume().catch(() => {});
    }
  } catch {
    // ignore
  }
}

export function playClientChime(kind = 'gift') {
  if (typeof window === 'undefined') return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!sharedClientAudioCtx) sharedClientAudioCtx = new Ctx();
    const ctx = sharedClientAudioCtx;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime + 0.01;
    const notes =
      kind === 'reaction'
        ? [659.25, 880]
        : kind === 'reply'
          ? [587.33, 783.99, 1046.5]
          : [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.09);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.11, now + idx * 0.09 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.09 + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.27);
    });
  } catch {
    // Silenciar si el navegador bloquea AudioContext sin gesto previo
  }
}

export function triggerLiveAlertFeedback(kind = 'gift') {
  playClientChime(kind);
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    const pattern =
      kind === 'reaction' ? 70 : kind === 'reply' ? [90, 50, 90] : [120, 60, 120];
    try {
      navigator.vibrate(pattern);
    } catch {
      // ignore
    }
  }
}
