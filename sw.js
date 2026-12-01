// Service worker de la web de coches de ocasión: hace que se pueda instalar como app y recibe los avisos push internos (coche nuevo, reservado, vendido, cambio de precio).
// No guarda páginas en caché (siempre se ve lo último). El push llega SIN contenido: aquí se pide el texto del aviso al servicio de avisos y se muestra.
var AVISOS = 'https://rueda-historial.andrescovidelpi.workers.dev/push/ultimo';
// El texto de los avisos internos (cargas de Excel) solo se entrega a quien trae la clave de acceso: la página la guarda aquí al activar los avisos.
function clave() { return new Promise(function (ok) { try { var q = indexedDB.open('rueda-sw', 1); q.onupgradeneeded = function () { q.result.createObjectStore('k'); }; q.onerror = function () { ok(''); };
  q.onsuccess = function () { try { var g = q.result.transaction('k').objectStore('k').get('acceso'); g.onsuccess = function () { ok(g.result || ''); }; g.onerror = function () { ok(''); }; } catch (e) { ok(''); } }; } catch (e) { ok(''); } }); }
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('push', function (e) {
  e.waitUntil((async function () {
    var a = { titulo: 'Rueda', cuerpo: 'Hay novedades en el catálogo.', url: '/' };
    try { var k = await clave(), r = await fetch(AVISOS, { cache: 'no-store', headers: k ? { 'X-Acceso': k } : {} }); if (r.ok) a = await r.json(); } catch (err) {}
    await self.registration.showNotification(a.titulo || 'Rueda', {
      body: a.cuerpo || '', icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', tag: a.tag || 'rueda-novedades', renotify: true, data: { url: a.url || '/' }
    });
  })());
});
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var u = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (l) {
    for (var i = 0; i < l.length; i++) { if ('focus' in l[i]) { if (l[i].navigate) l[i].navigate(u); return l[i].focus(); } }
    return self.clients.openWindow(u);
  }));
});
