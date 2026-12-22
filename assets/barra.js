// Barra única de la zona privada, en la portada. Los mismos botones y nombres que las páginas privadas (calculadora-vn-rueda/navegacion.py). Solo en modo asesor: el cliente no la ve.
(function () {
  var H = document.documentElement;
  var L = [['/', 'Coches de ocasión'], ['/panel/', 'Panel'], ['/stock/', 'Stock'], ['/historial/', 'Seguimiento'], ['/estadisticas/', 'Estadísticas'],
    ['/comparativa/', 'Comparativa'], ['/nuevos/', 'Vehículos nuevos'], ['/compras/', 'Compras'], ['/clientes/', 'Mis clientes']];
  function pintar() {
    var b = document.getElementById('rd-satnav');
    if (!H.classList.contains('rd-asesor')) { if (b) b.remove(); return; }
    if (b || !document.body) return;
    var s = document.createElement('style');
    s.textContent = '#rd-satnav{background:#14151a;display:flex;gap:6px;padding:9px 16px;overflow-x:auto;scrollbar-width:none;position:relative;z-index:50}#rd-satnav::-webkit-scrollbar{display:none}' +
      '#rd-satnav a{flex:none;white-space:nowrap;color:#fff;text-decoration:none;font:600 13px/1.2 -apple-system,BlinkMacSystemFont,sans-serif;padding:8px 14px;border:1px solid rgba(255,255,255,.28);border-radius:999px}' +
      '#rd-satnav a:hover,#rd-satnav a.on{background:linear-gradient(135deg,#c9323a,#e0782a);border-color:transparent}@media(min-width:1000px){#rd-satnav{justify-content:center}}';
    b = document.createElement('nav'); b.id = 'rd-satnav'; b.setAttribute('aria-label', 'Zona privada');
    b.innerHTML = L.map(function (x) { return '<a href="' + x[0] + '"' + (x[0] === '/' ? ' class="on" aria-current="page"' : '') + '>' + x[1] + '</a>'; }).join('');
    b.appendChild(s); document.body.insertBefore(b, document.body.firstChild);
  }
  new MutationObserver(pintar).observe(H, { attributes: true, attributeFilter: ['class'] });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', pintar); else pintar();
})();
