// Service Worker for Acadet CBT MASTER Mobile Suite PWA & Web Push
const CACHE_NAME = 'acadet-cbt-suite-v2.1';
const STATIC_ASSETS = [
  '/manifest.json',
  '/favicon.ico',
  '/favicon.png',
  '/favicon-16x16.png',
  '/favicon-32x32.png',
  '/favicon-48x48.png',
  '/favicon-96x96.png',
  '/favicon-192x192.png',
  '/apple-touch-icon.png',
  '/acadet-logo.png',
  '/robots.txt'
];

// Install Event: Pre-cache static brand icons & manifest
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS).catch((err) => {
        console.warn('[PWA SW] Pre-caching warning:', err);
      });
    }).then(() => self.skipWaiting())
  );
});

// Activate Event: Clean up all outdated caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((name) => {
          if (name !== CACHE_NAME) {
            return caches.delete(name);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Fetch Event: Network-First for HTML/navigation (prevents stale JS chunk hashes), cached fallback offline
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  if (
    event.request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/')
  ) {
    return;
  }

  const isHtmlRequest =
    event.request.mode === 'navigate' ||
    url.pathname === '/' ||
    url.pathname === '/index.html' ||
    (event.request.headers.get('accept') || '').includes('text/html');

  if (isHtmlRequest) {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() => caches.match(event.request).then((m) => m || caches.match('/') || caches.match('/index.html')))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse;
      }
      return fetch(event.request)
        .then((response) => {
          if (!response || response.status !== 200 || response.type !== 'basic') {
            return response;
          }
          const ct = response.headers.get('content-type') || '';
          if (url.pathname.startsWith('/assets/') && ct.includes('text/html')) {
            return response;
          }
          const responseToCache = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseToCache);
          });
          return response;
        })
        .catch(() => {
          return new Response('Offline', {
            status: 503,
            statusText: 'Service Unavailable (Offline)',
            headers: new Headers({ 'Content-Type': 'text/plain' })
          });
        });
    })
  );
});

function parsePushPayload(event) {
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
  const priority = data.priority || 'normal';
  const requireInteraction = alarmEnabled || priority === 'urgent';

  return {
    title,
    data,
    options: {
      body,
      icon: notif.icon || '/favicon-192x192.png',
      badge: '/favicon-96x96.png',
      tag: data.notificationId ? `acadet-${data.notificationId}` : `acadet-${data.category || 'general'}`,
      renotify: true,
      requireInteraction,
      vibrate: requireInteraction ? [250, 120, 250, 120, 400] : [180, 80, 180],
      data: {
        ...data,
        url: data.actionUrl || '/notifications',
      },
      actions: [
        { action: 'open', title: data.actionLabel || 'Open' },
        { action: 'dismiss', title: 'Dismiss' },
      ],
    },
  };
}

// Background Web Push Event (FCM / Web Push API)
self.addEventListener('push', (event) => {
  const parsed = parsePushPayload(event);

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(parsed.title, parsed.options),
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
        for (const client of clients) {
          client.postMessage({
            type: 'ACADET_PUSH_RECEIVED',
            payload: {
              title: parsed.title,
              body: parsed.options.body,
              data: parsed.data,
            },
          });
        }
      }),
    ])
  );
});

self.addEventListener('notificationclick', (event) => {
  const notif = event.notification;
  const data = (notif && notif.data) || {};
  notif.close();

  if (event.action === 'dismiss') {
    return;
  }

  let targetUrl = '/notifications';
  if (typeof data.url === 'string' && data.url.trim()) {
    const candidate = data.url.trim();
    if (candidate === '#reward-challenge') {
      targetUrl = '/?tab=reward-challenge';
    } else if (
      (candidate.startsWith('/') && !candidate.startsWith('//')) ||
      candidate.startsWith('http://') ||
      candidate.startsWith('https://')
    ) {
      targetUrl = candidate;
    }
  }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      const targetIsExternal =
        targetUrl.startsWith('http://') || targetUrl.startsWith('https://');
      const targetOrigin = targetIsExternal ? new URL(targetUrl).origin : self.location.origin;

      if (!targetIsExternal || targetOrigin === self.location.origin) {
        for (const client of windowClients) {
          if ('focus' in client) {
            client.focus();
            client.postMessage({
              type: 'ACADET_NOTIFICATION_OPEN',
              payload: {
                url: targetUrl,
                notificationId: data.notificationId || null,
                actionUrl: data.actionUrl || null,
              },
            });
            return;
          }
        }
      }

      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});

