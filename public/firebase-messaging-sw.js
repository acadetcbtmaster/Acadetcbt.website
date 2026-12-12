// Dedicated Firebase Cloud Messaging Service Worker fallback for Acadet CBT
// Primary registration uses /sw.js via navigator.serviceWorker to avoid scope conflicts.
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let raw = {};
  try {
    raw = event.data ? event.data.json() : {};
  } catch {
    const text = event.data ? event.data.text() : '';
    raw = { notification: { title: 'Acadet CBT Notification', body: text } };
  }
  const notif = raw.notification || {};
  const data = raw.data || {};
  const title = notif.title || data.title || 'Acadet CBT';
  const body = notif.body || data.body || 'You have a new update from Acadet CBT.';
  const alarmEnabled = data.alarmEnabled === 'true' || data.alarmEnabled === true;
  const requireInteraction = alarmEnabled || data.priority === 'urgent';

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: notif.icon || '/favicon-192x192.png',
      badge: '/favicon-96x96.png',
      tag: data.notificationId ? `acadet-${data.notificationId}` : 'acadet-fcm',
      renotify: true,
      requireInteraction,
      vibrate: requireInteraction ? [250, 120, 250, 120, 400] : [180, 80, 180],
      data: {
        ...data,
        url: data.actionUrl || '/notifications',
      },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  const notif = event.notification;
  const data = (notif && notif.data) || {};
  notif.close();

  const candidate = typeof data.url === 'string' ? data.url.trim() : '';
  const targetUrl =
    candidate === '#reward-challenge'
      ? '/?tab=reward-challenge'
      : (candidate.startsWith('/') && !candidate.startsWith('//')) ||
          candidate.startsWith('http://') ||
          candidate.startsWith('https://')
        ? candidate
        : '/notifications';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.focus();
          return;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
