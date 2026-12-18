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
    isStandalone,
    isIosSafariNotStandalone: isIos && !isStandalone,
    iosBrowser,
    mode: hasPush ? 'push' : 'in_app',
  };
}

export async function getExistingPushSubscription() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/sw.js');
    if (!reg?.pushManager) return null;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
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
  if (permission !== 'granted') {
    throw new Error('Permiso de notificaciones denegado en este navegador.');
  }

  const reg = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;

  const keyRes = await getPushPublicKey(token);
  const publicKey = keyRes?.public_key;
  if (!publicKey) {
    throw new Error('No se recibió llave pública VAPID del servidor.');
  }

  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: base64UrlToUint8Array(publicKey),
    });
  }

  const jsonSub = typeof sub.toJSON === 'function' ? sub.toJSON() : sub;
  await subscribePush(token, jsonSub);
  return { ...(jsonSub || {}), subscribed: true, fallbackInApp: false };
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
