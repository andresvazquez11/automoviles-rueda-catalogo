/* Efectos de navegación entre páginas (estilo Aurora). Se carga en el <head> SIN defer, junto a movimiento.js.
   1) Zoom: al tocar un enlace o botón de la web, la página nueva sale desde ese punto (View Transitions entre páginas).
      Las tarjetas de coche siguen con su propio efecto (la foto vuela a la ficha, movimiento.js).
   2) Volver: arrastrar hacia la derecha mueve la página con el dedo; al soltar pasado un tercio (o rápido) vuelve a la página anterior.
   3) Dock del asesor: reúne los botones flotantes del modo asesor (escanear, folleto, visitas) en una sola barra.
   Con «reducir movimiento» activado no hay animaciones. Sin View Transitions (navegadores antiguos) la web funciona igual. */
(function () {
  var reducir = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var TAP = 'rd_au_tap', raiz = document.documentElement;

  /* ── 1) Zoom desde el toque ── */
  if (!reducir) {
    document.addEventListener('click', function (e) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var a = e.target.closest && e.target.closest('a[href]');
      if (!a || a.target === '_blank' || a.hasAttribute('download') || a.closest('.rd-card')) return;
      var u; try { u = new URL(a.href, location.href); } catch (_) { return; }
      if (u.origin !== location.origin || (u.pathname === location.pathname && u.search === location.search)) return;
      try { sessionStorage.setItem(TAP, JSON.stringify({ x: e.clientX, y: e.clientY, t: Date.now() })); } catch (_) {}
    }, true);
    window.addEventListener('pagereveal', function (e) {
      if (!e.viewTransition) return;
      var volviendo = false;
      try { volviendo = window.navigation && navigation.activation && navigation.activation.navigationType === 'traverse'; } catch (_) {}
      var limpiar = function () { raiz.classList.remove('au-zoom', 'au-atras'); raiz.style.removeProperty('--au-x'); raiz.style.removeProperty('--au-y'); };
      if (volviendo) { raiz.classList.add('au-atras'); }
      else {
        var t = null; try { t = JSON.parse(sessionStorage.getItem(TAP) || 'null'); sessionStorage.removeItem(TAP); } catch (_) {}
        if (!t || Date.now() - t.t > 2500) return;
        raiz.style.setProperty('--au-x', Math.round(t.x) + 'px'); raiz.style.setProperty('--au-y', Math.round(t.y) + 'px');
        raiz.classList.add('au-zoom');
      }
      e.viewTransition.finished.then(limpiar, limpiar);
    });
  }

  /* ── 2) Arrastrar para volver ── */
  function mismoSitio() { try { return !!document.referrer && new URL(document.referrer).origin === location.origin; } catch (_) { return false; } }
  function hayCapa() {
    return !!(document.querySelector('#rd-esc,#rd-live,#rd-ns,#rd-vis-p,.rde-fondo,.rdv,.rd-cx-overlay:not([hidden]),.rd-overlay.abierto,#rd-filtros-panel:not([hidden])') ||
      document.body.classList.contains('rd-cx-abierto'));
  }
  function ajeno(el) {
    for (var n = el; n && n !== document.body; n = n.parentElement) {
      if (/^(INPUT|TEXTAREA|SELECT|SVG|CANVAS|VIDEO|IFRAME)$/i.test(n.tagName) || n.isContentEditable) return true;
      var o = getComputedStyle(n).overflowX; if ((o === 'auto' || o === 'scroll') && n.scrollWidth > n.clientWidth + 2) return true;
      if (n.classList && (n.classList.contains('rd-card-photos') || n.classList.contains('rd-gallery-frame'))) return true;   // las galerías de fotos ya usan el gesto horizontal
    }
    return false;
  }
  function piezas() {   // lo que se mueve con el dedo: todo menos lo fijo (botones flotantes, barra inferior)
    return Array.prototype.filter.call(document.body.children, function (el) {
      if (/^(SCRIPT|STYLE|LINK|NOSCRIPT)$/.test(el.tagName)) return false;
      var p = getComputedStyle(el).position; return p !== 'fixed' || el.classList.contains('rd-header');
    });
  }
  var st = null;
  function poner(dx) {
    var sombra = '-14px 0 32px rgba(0,0,0,' + Math.max(0, .34 - dx / innerWidth * .3).toFixed(2) + ')';
    piezas().forEach(function (el) { el.style.transform = 'translateX(' + dx + 'px)'; el.style.willChange = 'transform'; });
    document.body.style.overflowX = 'hidden';
    raiz.style.setProperty('--au-sombra', sombra);
  }
  function limpiar() {
    Array.prototype.forEach.call(document.body.children, function (el) { if (el.style) { el.style.transform = ''; el.style.willChange = ''; } });
    document.body.style.overflowX = ''; raiz.style.removeProperty('--au-sombra');
  }
  if (!reducir) {
    document.addEventListener('touchstart', function (e) {
      st = null; if (e.touches.length !== 1) return;
      var t = e.touches[0]; if (t.clientX < 24) return;   // el borde es del navegador (gesto de atrás de Safari)
      if (!mismoSitio() || history.length < 2 || hayCapa() || ajeno(e.target)) return;
      st = { x: t.clientX, y: t.clientY, t: Date.now(), drag: false, dx: 0, dx0: 0 };
    }, { passive: true });
    document.addEventListener('touchmove', function (e) {
      if (!st) return; var t = e.touches[0], dx = t.clientX - st.x, dy = Math.abs(t.clientY - st.y);
      if (!st.drag) {
        if (dy > 12 && dy > dx) { st = null; return; }
        if (dx > 14 && dx > dy * 1.5) { st.drag = true; st.dx0 = dx; } else return;
      }
      e.preventDefault(); st.dx = Math.max(0, dx - st.dx0); poner(st.dx);
    }, { passive: false });
    var fin = function (e) {
      var s = st; st = null; if (!s || !s.drag) return;
      var w = innerWidth, vel = s.dx / Math.max(1, Date.now() - s.t);
      if (e.type !== 'touchcancel' && (s.dx > w * .33 || (vel > .6 && s.dx > 60))) {
        var t0 = performance.now(), d0 = s.dx;
        (function paso(ahora) {   // sale hacia la derecha y, al terminar, vuelve a la página anterior
          var k = Math.min(1, (ahora - t0) / 170); poner(d0 + (w - d0) * k * k);
          if (k < 1) requestAnimationFrame(paso); else history.back();
        })(t0);
      } else {
        var t1 = performance.now(), d1 = s.dx;
        (function paso(ahora) {   // regresa a su sitio
          var k = Math.min(1, (ahora - t1) / 220), v = d1 * (1 - (1 - Math.pow(1 - k, 3)));
          poner(v); if (k < 1) requestAnimationFrame(paso); else limpiar();
        })(t1);
      }
    };
    document.addEventListener('touchend', fin, { passive: true });
    document.addEventListener('touchcancel', fin, { passive: true });
    window.addEventListener('pageshow', function (e) { if (e.persisted) limpiar(); });   // al volver desde la caché, la página queda en su sitio
  }

  /* ── 3) Dock del asesor: escanear · folleto · visitas ── */
  var SELECT = ['#rd-scan', '.rd-folleto-btn', '#rd-vis'];   // el orden del dock: escanear · folleto · visitas
  function montarDock() {
    var els = SELECT.map(function (s) { return document.querySelector(s); }).filter(Boolean);
    if (!els.length) return;
    var d = document.getElementById('rd-dock');
    if (!d) { d = document.createElement('div'); d.id = 'rd-dock'; document.body.appendChild(d); }
    SELECT.forEach(function (s) { var el = document.querySelector(s); if (el && el.parentNode !== d) d.appendChild(el); });
    SELECT.forEach(function (s) { var el = document.querySelector(s); if (el) d.appendChild(el); });   // reordena
  }
  function iniciarDock() {
    montarDock();
    new MutationObserver(function (m) {
      for (var i = 0; i < m.length; i++) for (var j = 0; j < m[i].addedNodes.length; j++) { var n = m[i].addedNodes[j]; if (n.nodeType === 1 && n.parentNode === document.body && (n.id === 'rd-scan' || n.id === 'rd-vis' || (n.classList && n.classList.contains('rd-folleto-btn')))) { montarDock(); return; } }
    }).observe(document.body, { childList: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciarDock); else iniciarDock();
})();
