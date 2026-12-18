self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {
      title: 'Lemalua Rockola',
      body: event.data ? event.data.text() : 'Tienes una nueva notificación en tu mesa.',
    };
  }

  const pushType = payload?.data?.type || '';
  const highAlert =
    pushType === 'gift_received' ||
    pushType === 'order_accepted' ||
    pushType === 'waiter_on_the_way';

  const title = payload.title || 'Lemalua Rockola';
  const options = {
    body: payload.body || 'Revisa tu mesa en Lemalua.',
    icon: '/favicon.png',
    badge: '/favicon.png',
    tag: payload.tag || 'lemalua-rockola',
    renotify: true,
    silent: false,
    requireInteraction: highAlert,
    vibrate: highAlert ? [220, 100, 220, 100, 280] : [180, 80, 180],
    data: payload.data || {},
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsList) => {
      for (const client of clientsList) {
        if ('focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow('/musica');
      }
      return undefined;
    })
  );
});
