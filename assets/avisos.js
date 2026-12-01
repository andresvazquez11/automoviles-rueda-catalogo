// Avisos push internos (solo asesor): coche nuevo, reservado, vendido/retirado y cambios de precio. Cada móvil se suscribe aquí; el servicio de avisos (Worker rueda-historial) los envía.
// En iPhone solo funciona con la web INSTALADA como app (Compartir → Añadir a pantalla de inicio) y abierta desde el icono.
(function () {
  var ALM = 'https://rueda-historial.andrescovidelpi.workers.dev', PUB = 'BDfruThGP-7IJNvv84niUclVASK3IxwPwLSTxAGmAYMCGv4U9U5w09rjGEcpT4Ik6AkCwlEnO0Noz1hBxB88US0', KEY = 'vn_clave';
  var hex = function (b) { return Array.prototype.map.call(new Uint8Array(b), function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); };
  var u8 = function (s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); };
  var clave = function () { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } };
  async function token(pwd) {
    var base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pwd), 'PBKDF2', false, ['deriveBits']);
    return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode('rueda-acceso'), iterations: 100000, hash: 'SHA-256' }, base, 256));
  }
  async function guardarClave() {   // el service worker la necesita para pedir el texto de los avisos internos
    try { var tk = await token(clave()); await new Promise(function (ok, ko) { var q = indexedDB.open('rueda-sw', 1); q.onupgradeneeded = function () { q.result.createObjectStore('k'); };
      q.onsuccess = function () { var x = q.result.transaction('k', 'readwrite'); x.objectStore('k').put(tk, 'acceso'); x.oncomplete = ok; x.onerror = ko; }; q.onerror = ko; }); } catch (e) {}
  }
  async function api(metodo, ruta, cuerpo) {
    var r = await fetch(ALM + ruta, { method: metodo, headers: { 'X-Acceso': await token(clave()), 'Content-Type': 'application/json' }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
    if (r.status === 401) throw new Error('El servicio no acepta la contraseña de este dispositivo. Entra en /nuevos/ y márcala como «Recordar».');
    if (!r.ok) throw new Error('Error ' + r.status);
    return r.json();
  }
  function soporte() {
    var ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    var app = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
    return { ok: 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window, ios: ios, app: app };
  }
  async function suscripcion() { try { var reg = await navigator.serviceWorker.ready; return await reg.pushManager.getSubscription(); } catch (e) { return null; } }
  async function activar() {
    if (!clave()) throw new Error('Falta la contraseña: entra en /nuevos/ en este dispositivo y marca «Recordar».');
    var p = await Notification.requestPermission();
    if (p !== 'granted') throw new Error('No has permitido los avisos (se pueden permitir en los ajustes del móvil).');
    var reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: u8(PUB) });
    await guardarClave();
    return api('PUT', '/push/sub', sub.toJSON());
  }
  async function desactivar() { var s = await suscripcion(); if (s) { try { await api('DELETE', '/push/sub', { endpoint: s.endpoint }); } catch (e) {} await s.unsubscribe(); } }
  async function probar() { return api('POST', '/push/prueba'); }
  async function historial() { return api('GET', '/push/log'); }   // últimos avisos (campanita del modo asesor)
  // Pinta el estado y los botones dentro de «el»
  async function pintar(el) {
    if (!el) return;
    var S = soporte(), esc = function (t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;'); };
    var linea = function (h) { el.innerHTML = '🔔 <b>Avisos de coches nuevos y vendidos:</b> ' + h; };
    if (!S.ok || (S.ios && !S.app)) { linea(S.ios && !S.app ? 'para recibirlos en iPhone, <b>instala la app</b>: botón Compartir → «Añadir a pantalla de inicio» y ábrela desde el icono.' : 'este navegador no admite avisos.'); return; }
    if (!clave()) { linea('en esta app falta la contraseña: entra en <a href="/nuevos/" style="color:inherit">/nuevos/</a> y marca «Recordar».'); return; }
    if (Notification.permission === 'denied') { linea('están bloqueados en los ajustes del móvil (Ajustes → Notificaciones).'); return; }
    var sub = await suscripcion();
    if (sub) guardarClave();
    if (sub && Notification.permission === 'granted') {
      linea('<b>activados</b> en este dispositivo. <button type="button" id="rd-av-probar">Probar aviso</button> <button type="button" id="rd-av-off">Desactivar</button> <span id="rd-av-msg"></span>');
    } else {
      linea('<button type="button" id="rd-av-on">🔔 Activar avisos en este móvil</button> <span id="rd-av-msg"></span>');
    }
    var msg = function (t, ok) { var m = el.querySelector('#rd-av-msg'); if (m) { m.textContent = t; m.style.color = ok ? '#1c7a4a' : '#c8232b'; } };
    var on = el.querySelector('#rd-av-on'), off = el.querySelector('#rd-av-off'), pr = el.querySelector('#rd-av-probar');
    if (on) on.onclick = async function () { try { msg('Activando…', true); await activar(); await pintar(el); } catch (e) { msg(e.message, false); } };
    if (off) off.onclick = async function () { await desactivar(); pintar(el); };
    if (pr) pr.onclick = async function () { try { var r = await probar(); msg(r.ok > 0 ? '✓ Aviso enviado: te llegará en unos segundos.' : 'No hay ningún móvil suscrito.', r.ok > 0); } catch (e) { msg(e.message, false); } };
  }
  window.RD_AVISOS = { pintar: pintar, soporte: soporte, activar: activar, desactivar: desactivar, probar: probar, historial: historial };
})();
