/* SGC: receptor de notificaciones. No almacena datos ni habilita marcado sin conexión. */
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (event) => { event.waitUntil(self.clients.claim()); });

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  const title = typeof data.title === 'string' ? data.title : 'Recordatorio de asistencia SGC';
  const body = typeof data.body === 'string' ? data.body : 'Consulta tu horario de clases.';
  const tag = typeof data.tag === 'string' ? data.tag : 'sgc-asistencia';
  const candidate = typeof data.url === 'string' ? data.url : '/';
  const target = new URL(candidate, self.location.origin);
  const url = target.origin === self.location.origin ? target.pathname + target.search + target.hash : '/';
  event.waitUntil(self.registration.showNotification(title, {
    body, tag, icon: '/icon-192.svg', badge: '/icon-192.svg',
    data: {url}, renotify: false
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    for (const client of windows) {
      if (new URL(client.url).origin === self.location.origin) {
        if ('navigate' in client) await client.navigate(url);
        return client.focus();
      }
    }
    return self.clients.openWindow(url);
  })());
});
