// Service worker de la web de coches de ocasión: hace que se pueda instalar como app y recibe los avisos push internos (coche nuevo, reservado, vendido, cambio de precio).
// No guarda páginas en caché (siempre se ve lo último). El push llega SIN contenido: aquí se pide el texto del aviso al servicio de avisos y se muestra.
var AVISOS = 'https://rueda-historial.andrescovidelpi.workers.dev/push/ultimo';
// El texto de los avisos internos (cargas de Excel) solo se entrega a quien trae la clave de acceso: la página la guarda aquí al activar los avisos.
function clave() { return new Promise(function (ok) { try { var q = indexedDB.open('rueda-sw', 1); q.onupgradeneeded = function () { q.result.createObjectStore('k'); }; q.onerror = function () { ok(''); };
  q.onsuccess = function () { try { var g = q.result.transaction('k').objectStore('k').get('acceso'); g.onsuccess = function () { ok(g.result || ''); }; g.onerror = function () { ok(''); }; } catch (e) { ok(''); } }; } catch (e) { ok(''); } }); }
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
// Lector de matrículas (assets/ocr): son varios MB y casi nunca cambian; se guardan en el móvil para que funcione rápido y sin cobertura en el parking.
self.addEventListener('fetch', function (e) {
  var u; try { u = new URL(e.request.url); } catch (x) { return; }
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.indexOf('/assets/ocr/') !== 0) return;
  e.respondWith(caches.open('rd-ocr-1').then(function (c) { return c.match(e.request).then(function (r) { return r || fetch(e.request).then(function (n) { if (n && n.ok) c.put(e.request, n.clone()); return n; }); }); }));
});
self.addEventListener('push', function (e) {
  e.waitUntil((async function () {
    var a = { titulo: 'Rueda', cuerpo: 'Hay novedades en el catálogo.', url: '/' };
    try { var k = await clave(), r = await fetch(AVISOS, { cache: 'no-store', headers: k ? { 'X-Acceso': k } : {} }); if (r.ok) a = await r.json(); } catch (err) {}
    await self.registration.showNotification(a.titulo || 'Rueda', {
      body: a.cuerpo || '', icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', tag: (a.tag || 'rueda-novedades') + '-' + (a.t || Date.now()), renotify: true, data: { url: a.url || '/' }
    });
    try { (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).forEach(function (c) { c.postMessage({ rd: 'aviso' }); }); } catch (err) {}   // si la app está abierta, avisa a la página (el sistema no enseña el banner en primer plano)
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
