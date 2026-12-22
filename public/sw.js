/* wacrm service worker — Web Push display + click routing.
 *
 * Registered from the app (PwaRegister). Kept dependency-free and
 * un-versioned on purpose: no caching here, so a deploy never
 * serves stale assets through the SW. */

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// No-op fetch handler: some browsers only offer the install prompt
// (and count the SW as active for PWA installability) when the worker
// listens for fetch. We do not intercept any request.
self.addEventListener('fetch', () => {});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (_e) {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'wacrm';
  const options = {
    body: data.body || '',
    icon: '/icon',
    badge: '/icon',
    tag: data.tag || undefined,
    renotify: Boolean(data.tag),
    data: { url: data.url || '/' },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    (async () => {
      const origin = self.location.origin;
      const url = new URL(target, origin).href;
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        if (client.url.startsWith(origin)) {
          try {
            await client.focus();
            if (typeof client.navigate === 'function') {
              await client.navigate(url);
            }
            return;
          } catch (_e) {
            // fall through to openWindow
          }
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
