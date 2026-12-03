/* SGC: service worker exclusivo de Web Push.
 * No almacena en caché datos académicos ni controla llamadas a la API.
 * Los avisos pueden recibirse cuando la aplicación no está abierta.
 */
self.addEventListener('push', function (evento) {
  let datos = {};
  try { datos = evento.data ? evento.data.json() : {}; }
  catch { datos = {}; }
  const titulo = typeof datos.title === 'string' ? datos.title : 'Recordatorio del SGC';
  const mensaje = typeof datos.body === 'string' ? datos.body : 'Tienes una clase próxima.';
  const url = typeof datos.url === 'string' && datos.url.startsWith('/') &&
    !datos.url.startsWith('//') ? datos.url : '/';
  const etiqueta = typeof datos.tag === 'string' ? datos.tag : 'sgc-recordatorio';

  evento.waitUntil(self.registration.showNotification(titulo, {
    body: mensaje,
    icon: '/icons/sgc-192.png',
    badge: '/icons/sgc-192.png',
    tag: etiqueta,
    data: { url },
    renotify: false,
  }));
});

self.addEventListener('notificationclick', function (evento) {
  evento.notification.close();
  const ruta = evento.notification.data && evento.notification.data.url || '/';
  const destino = new URL(ruta, self.location.origin).href;
  evento.waitUntil((async function () {
    const ventanas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existente = ventanas.find(function (ventana) {
      try { return new URL(ventana.url).origin === self.location.origin; }
      catch { return false; }
    });
    if (existente) {
      // No navegar una pestaña abierta: una recarga perdería la sesión
      // que el SGC mantiene en memoria.
      await existente.focus();
      existente.postMessage({ tipo: 'sgc-ir-asistencia' });
    } else {
      // Si el SGC estaba cerrado, se abre el login y el docente inicia sesión.
      await self.clients.openWindow(destino);
    }
  })());
});
