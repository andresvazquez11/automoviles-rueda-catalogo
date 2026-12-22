// Solo asesor, en la portada: barra de herramientas (nuevos, stock, cargar Excel). El margen de cada coche va DENTRO de la ficha (más discreto), no en la portada.
(function () {
  var barra = document.getElementById('rd-asesor-barra'), A = window.RD_ASESOR;
  if (!barra || !A) return;
  var esc = function (t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;'); };
  var tarjetas = function () { return Array.prototype.map.call(document.querySelectorAll('#rd-grid .rd-card'), function (c) {
    return { el: c, href: c.getAttribute('href') || '', n: c.dataset.n, id: ((c.getAttribute('href') || '').match(/(\d{6,})\.html/) || [])[1] || '', km: parseFloat(c.dataset.km) || 0, precio: parseFloat(c.dataset.precio) || 0 }; }); };
  var LSA = 'rd_ab_abierto', resumenHTML = '', resumenTimer = null, badge = '', forzarAbierto = false;
  var abierto = function () { if (forzarAbierto) return true; try { return localStorage.getItem(LSA) === '1'; } catch (e) { return false; } };
  var nm = { stock: 'Stock', entregas: 'Entregas VO', cartera: 'Cartera VO' }, gr = { seat: 'SEAT y resto', cupra: 'CUPRA' };
  var tabla = function (estado) {
    return '<div class="rd-ab-est">' + estado.map(function (e) { var ic = e.nivel === 'ok' ? '✅' : e.nivel === 'aviso' ? '⚠️' : '❌';
      return '<span class="rd-ab-chip ' + e.nivel + '">' + ic + ' ' + esc(e.nombre) + ' · ' + esc(e.texto) + (e.nivel === 'aviso' ? ' — toca sacarlo' : e.nivel === 'falta' ? ' — falta cargarlo' : '') + '</span>'; }).join('') + '</div>'; };
  var insignia = function (est) { var n = est.filter(function (e) { return e.nivel !== 'ok'; }).length; return n ? '⚠️ ' + n + ' carga(s) pendiente(s)' : '✅ cargas al día'; };
  function cuerpoResumen() { return resumenHTML ? '<button type="button" class="rd-ab-x" id="rd-ab-cerrar">✕ Cerrar</button>' + resumenHTML : ''; }
  // Ficha de stock de una tarjeta. Primero por Id Anuncio exacto (lo más fiable); si no, lo que ya sabe asesor.js (comprobando que el km cuadre: el nº de tarjeta
  // cambia cuando se publica o se retira un coche y podía apuntar a otro); y por último km + precio.
  function recDe(d, t) {
    var st = d.stock || [], ok = function (s) { return s && (!t.km || !s.km || Math.abs(Number(s.km) - t.km) <= 1); };
    var s = t.id && st.filter(function (x) { return String(x.id_anuncio) === t.id; })[0];
    if (ok(s)) return s;
    var r = A.buscar(d, { url: t.href, n: t.n, km: t.km, precio: t.precio });
    if (r) { var s2 = st.filter(function (x) { return x.bastidor && x.bastidor === r.bastidor; })[0]; if (!s2 || ok(s2)) return r; }
    var c = st.filter(function (x) { return x.km && t.km && Math.abs(Number(x.km) - t.km) <= 1 && x.venta && t.precio && Math.abs(x.venta - t.precio) <= 1; });
    return c.length === 1 ? c[0] : null;
  }
  // Tarjeta «📍 Vélez-Málaga» (o la ubicación que sea) en cada coche, según lo que el asesor tenga marcado
  function ubicCards(d) {
    if (!d || !window.RDUBIC) return;
    tarjetas().forEach(function (t) {
      var m = t.el.querySelector('.rd-card-media'); if (!m) return;
      var x = m.querySelector('.rd-ubic-card'); if (x) x.remove();
      var rec = recDe(d, t), u = rec && rec.bastidor ? RDUBIC.get(rec.bastidor) : '';
      t.el.dataset.ubic = u || 'sin';
      if (u) m.insertAdjacentHTML('beforeend', '<span class="rd-ubic rd-ubic-card rd-ubic-' + u + '">📍 ' + RDUBIC.etiqueta(u) + '</span>');
    });
    ubicFiltro(d);
  }
  // Filtro por ubicación (solo asesor): desplegable junto a la barra de búsqueda; el filtrado lo hace pasa() de la portada con data-ubic
  function ubicFiltro(d) {
    var cnt = {}, tot = {}, hay = false;
    ((d && d.stock) || []).forEach(function (s) { var u = s.bastidor ? window.RDUBIC.get(s.bastidor) : ''; if (u) tot[u] = (tot[u] || 0) + 1; });
    tarjetas().forEach(function (t) { var u = t.el.dataset.ubic || 'sin'; cnt[u] = (cnt[u] || 0) + 1; if (u !== 'sin') hay = true; });
    var sel = document.getElementById('rd-ubic-fil'), wrap = document.querySelector('.rd-search-wrap');
    if (!wrap || (!hay && !sel)) return;
    if (!sel) {
      sel = document.createElement('select'); sel.id = 'rd-ubic-fil'; sel.setAttribute('aria-label', 'Filtrar por ubicación');
      sel.style.cssText = 'display:block;margin:8px 0 0;padding:10px 12px;border-radius:12px;border:2px solid #e0a800;background:#fff8dc;color:#4a3600;font:600 14px/1.2 inherit;max-width:100%';
      wrap.insertAdjacentElement('afterend', sel);
      sel.onchange = function () { window.RD_UBIC_FIL = sel.value; var i = document.getElementById('rd-search'); if (i) i.dispatchEvent(new Event('input', { bubbles: true })); };
    }
    var cur = window.RD_UBIC_FIL || '';
    sel.innerHTML = '<option value="">📍 Ubicación: todas (' + tarjetas().length + ')</option>' +
      window.RDUBIC.LISTA.map(function (x) { return '<option value="' + x[0] + '">' + esc(x[1]) + ' (' + (cnt[x[0]] || 0) + ((tot[x[0]] || 0) > (cnt[x[0]] || 0) ? ' en la web · ' + tot[x[0]] + ' en stock' : '') + ')</option>'; }).join('') +
      '<option value="sin">Sin ubicación marcada (' + (cnt.sin || 0) + ')</option>';
    sel.value = cur;
  }
  // 🔔 Campanita: últimos avisos (los 6 más recientes) con marca de leído / no leído (se guarda en este dispositivo)
  var LSN = 'rd_noti_leidas', notis = [], datosAs = null;
  // Avisos antiguos con «León» sin marca: se completa con la marca del coche (se busca por matrícula en el stock)
  function conMarcaTxt(t) { return String(t || '').split('\n').map(function (l) { return l.split(/,\s+/).map(conMarcaUna).join(', '); }).join('\n'); }
  function conMarcaUna(t) {
    t = String(t || ''); if (!datosAs || !/\bLe[oó]n\b/.test(t) || /(SEAT|CUPRA)\s+Le[oó]n/i.test(t)) return t;
    var pl = (t.match(/\b\d{4}\s?[A-Z]{3}\b|\b[A-Z]\d{4}[A-Z]{2,3}\b/g) || []).map(function (x) { return x.replace(/\s/g, ''); });
    var row = (datosAs.stock || []).filter(function (x) { return pl.indexOf(String(x.matricula || '').replace(/\s/g, '').toUpperCase()) >= 0; })[0];
    var m = row && (row.marca || (/^(SEAT|CUPRA)\b/i.exec(row.coche || '') || [])[1]); if (!m) return t;
    return t.replace(/\b(Le[oó]n)\b/, String(m).toUpperCase() + ' $1');
  }
  var leidas = function () { try { return JSON.parse(localStorage.getItem(LSN) || '[]') || []; } catch (e) { return []; } };
  var guardaLeidas = function (a) { try { localStorage.setItem(LSN, JSON.stringify(a.slice(-60))); } catch (e) {} };
  var hora = function (t) { var d = new Date(t); if (isNaN(d)) return ''; var h = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }), hoy = new Date();
    return d.toDateString() === hoy.toDateString() ? 'hoy ' + h : (hoy - d < 864e5 * 1.5 && d.getDate() === new Date(hoy - 864e5).getDate()) ? 'ayer ' + h : d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' }) + ' ' + h; };
  function avisoNoEsta() {   // el coche ya no está en la web (entregado, vendido o fuera de stock): se avisa y NO se filtra (si no, queda el catálogo vacío)
      var d = document.getElementById('rd-nt-aus') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'rd-nt-aus' }));
      d.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:99999;max-width:92vw;background:#14110f;color:#fff;padding:12px 18px;border-radius:14px;font:600 14px/1.35 "Work Sans",sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.35);text-align:center';
      d.textContent = 'Este coche ya no está en la web (entregado, vendido o fuera de stock).'; d.hidden = false; clearTimeout(d._t); d._t = setTimeout(function () { d.hidden = true; }, 4500);
  }
  function avisoVivo(t) {   // banner dentro de la página: llega un aviso nuevo con la app abierta
    var d = document.getElementById('rd-nt-vivo') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'rd-nt-vivo' }));
    d.style.cssText = 'position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:99999;max-width:92vw;background:#c8232b;color:#fff;padding:12px 18px;border-radius:14px;font:600 14px/1.35 "Work Sans",sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.35);text-align:center;cursor:pointer';
    d.textContent = '🔔 ' + t + ' · toca la campanita'; d.hidden = false; d.onclick = function () { d.hidden = true; var b = document.getElementById('rd-ab-bell'); if (b) b.click(); };
    clearTimeout(d._t); d._t = setTimeout(function () { d.hidden = true; }, 9000);
  }
  // Avisos sin enlace guardado (los antiguos): se deduce el coche del texto. Matrícula → se busca; nombre → ficha si solo hay un coche así, o búsqueda
  function abrirLinea(txt) {
    var nz = function (x) { return String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(); };
    var buscar = function (q) { var i = document.getElementById('rd-search'); if (i) { i.value = q; i.dispatchEvent(new Event('input', { bubbles: true })); try { i.scrollIntoView({ block: 'center' }); } catch (e) {} } };
    if (/^\s*…/.test(txt)) return;
    var m = String(txt).match(/\b\d{4}\s?[A-Z]{3}\b/g);
    var enCat = function (q) { return tarjetas().some(function (t) { return nz(t.el.dataset.buscar).indexOf(nz(q)) >= 0; }); };
    var aviso = avisoNoEsta;
    if (m) { var pl = m[0].replace(/\s/g, ''); if (enCat(pl)) buscar(pl); else location.href = '/historial/#ent=' + encodeURIComponent(pl); return; }
    var nombre = nz(String(txt).replace(/^[^:]*:\s*/, '').split(/\s·\s|\s→\s/)[0]).replace(/\([^)]*\)/g, '').trim();
    if (!nombre) return;
    var hit = tarjetas().filter(function (t) { return nz(t.el.dataset.buscar0 != null ? t.el.dataset.buscar0 : t.el.dataset.buscar).indexOf(nombre) >= 0; });
    if (hit.length === 1) location.href = hit[0].href; else if (hit.length) buscar(nombre); else aviso();
  }
  // ⏰ Seguimientos de «Mis clientes» y leads (pendientes con fecha de hoy o vencidos, y los de mañana): se leen de los datos guardados en este dispositivo
  function seguimientos() {
    var out = [], d0 = new Date(), hoy = d0.getFullYear() + '-' + String(d0.getMonth() + 1).padStart(2, '0') + '-' + String(d0.getDate()).padStart(2, '0');
    function add(n, P) { (P || []).forEach(function (p) { if (!p || p.h || !p.f) return; var d = Math.round((new Date(p.f + 'T00:00:00') - new Date(hoy + 'T00:00:00')) / 864e5); if (d <= 1) out.push({ x: p.x, n: n, d: d, f: p.f }); }); }
    try { var M = JSON.parse(localStorage.getItem('rd_clientes') || '{}') || {}; Object.keys(M).forEach(function (k) { if (M[k]) add(M[k].n || k, M[k].p); }); } catch (e) {}
    try { var Lm = JSON.parse(localStorage.getItem('rd_leads') || '{}') || {}; Object.keys(Lm).forEach(function (k) { var l = Lm[k]; if (l && !l.borrado) add(l.n || 'lead', l.p); }); } catch (e) {}
    return out.sort(function (a, b) { return a.f < b.f ? -1 : a.f > b.f ? 1 : 0; });
  }
  function seguimientosHtml(seg) {
    if (!seg.length) return '';
    var et = function (d) { return d < 0 ? 'vencido hace ' + (-d) + (d === -1 ? ' día' : ' días') : d === 0 ? 'hoy' : 'mañana'; };
    return '<div class="rd-nt nuevo"><div class="rd-nt-t"><i class="rd-nt-punto"></i><b>⏰ Seguimientos pendientes</b><span>' + seg.filter(function (x) { return x.d <= 0; }).length + ' ahora</span></div>' +
      seg.slice(0, 8).map(function (x) { return '<a class="rd-nt-l" href="/clientes/">' + esc(et(x.d)) + ' · ' + esc(x.x) + ' — ' + esc(x.n) + '</a>'; }).join('') + (seg.length > 8 ? '<a class="rd-nt-l" href="/clientes/">… y ' + (seg.length - 8) + ' más</a>' : '') + '</div>';
  }
  function pintaCampanita() {
    var pan = document.getElementById('rd-ab-notis'), num = document.getElementById('rd-ab-bellnum'); if (!pan) return;
    var seg = seguimientos(), segYa = seg.filter(function (x) { return x.d <= 0; }).length;
    var L = leidas(), nl = notis.filter(function (n) { return L.indexOf(n.t) < 0; }).length + segYa;
    if (num) { num.hidden = !nl; num.textContent = nl > 9 ? '9+' : nl; }
    pan.innerHTML = '<div class="rd-nt-cab"><b>🔔 Últimos avisos</b>' + (nl ? '<button type="button" id="rd-nt-todas">Marcar todo como leído</button>' : '') + '<button type="button" id="rd-nt-x">✕</button></div>' + seguimientosHtml(seg) +
      (notis.length ? notis.map(function (n, i) { n = Object.assign({}, n, { cuerpo: conMarcaTxt(n.cuerpo), eventos: (n.eventos || []).map(function (e) { return Object.assign({}, e, { t: conMarcaTxt(e.t) }); }) }); var nuevo = L.indexOf(n.t) < 0, evs = n.eventos && n.eventos.length ? n.eventos : null;
        return '<div class="rd-nt' + (nuevo ? ' nuevo' : '') + '" data-i="' + i + '"><div class="rd-nt-t">' + (nuevo ? '<i class="rd-nt-punto"></i>' : '') + '<b>' + esc(n.titulo) + '</b><span>' + esc(hora(n.t)) + '</span></div>' +
          (evs || String(n.cuerpo || '').split('\n').filter(Boolean).map(function (t) { return { t: t, u: '' }; })).map(function (e) { return '<a class="rd-nt-l" href="' + esc(e.u || '#') + '" data-i="' + i + '"' + (e.u ? '' : ' data-txt="' + esc(e.t) + '"') + '>' + esc(e.t) + '</a>'; }).join('') + '</div>'; }).join('') : '<div class="rd-nt-c">Todavía no hay avisos.</div>');
    pan.onclick = function (ev) {
      var t = ev.target; if (t.id === 'rd-nt-x') { pan.hidden = true; return; }
      if (t.id === 'rd-nt-todas') { guardaLeidas(notis.map(function (n) { return n.t; }).concat(leidas())); pintaCampanita(); return; }
      var lk = t.closest && t.closest('a[data-txt]'); if (lk) { ev.preventDefault(); abrirLinea(lk.dataset.txt); }
      var c = t.closest && t.closest('.rd-nt'); if (c) { var n = notis[+c.dataset.i]; if (n && leidas().indexOf(n.t) < 0) { guardaLeidas(leidas().concat([n.t])); if (!(t.closest('a'))) pintaCampanita(); } }
    };
  }
  async function campanita() {
    var b = document.getElementById('rd-ab-bell'), pan = document.getElementById('rd-ab-notis'), AV = window.RD_AVISOS; if (!b || !pan || !AV || !AV.historial) return;
    b.onclick = function () { pan.hidden = !pan.hidden; if (!pan.hidden) cargaNotis(); };
    var cargaNotis = async function () { try { notis = (await AV.historial()).slice(0, 6); } catch (e) { notis = []; } pintaCampanita(); };
    await cargaNotis();
    // Con la app abierta el sistema no enseña el banner del push (iPhone): la campanita se actualiza sola y sale un aviso dentro de la página
    var refresca = async function () {
      if (pan.hidden === false) return;
      try { var antes = notis.map(function (n) { return n.t; }), nuevas = (await AV.historial()).slice(0, 6); notis = nuevas; pintaCampanita();
        var nu = nuevas.filter(function (n) { return antes.indexOf(n.t) < 0 && leidas().indexOf(n.t) < 0; });
        if (nu.length) avisoVivo(nu[0].titulo || 'Hay novedades'); } catch (e) {}
    };
    document.addEventListener('visibilitychange', function () { if (!document.hidden) refresca(); });
    setInterval(function () { if (!document.hidden) refresca(); }, 60000);
    try { navigator.serviceWorker.addEventListener('message', function (e) { if (e.data && e.data.rd === 'aviso') setTimeout(refresca, 800); }); } catch (e) {}
    if (/[?&]avisos=1/.test(location.search)) { pan.hidden = false; try { barra.scrollIntoView(); } catch (e) {} }
  }
  // Enlaces de los avisos: ?coche=<id> abre la ficha de ese coche; ?q=<matrícula> la busca en la portada
  function enlacesAviso() {
    var m = location.search.match(/[?&]coche=([\w-]+)/);
    if (m) { var c = tarjetas().filter(function (t) { return t.href.indexOf(m[1] + '.html') >= 0 || t.id === m[1]; })[0]; if (c) { location.replace(c.href); return true; } }
    var q = location.search.match(/[?&]q=([^&]+)/);
    var sq = q && /^S:/i.exec(decodeURIComponent(q[1]));   // «S:<bastidor>»: coche de stock (puede no estar publicado) → se abre en el stock
    var eq = q && /^E:/i.exec(decodeURIComponent(q[1]));   // «E:<matrícula>»: coche entregado → detalle de la entrega en Seguimiento (quién, cuándo, cuánto)
    if (eq) { location.replace('/historial/#ent=' + encodeURIComponent(decodeURIComponent(q[1]).slice(2))); return true; }
    if (sq) { location.replace('/stock/#f-' + decodeURIComponent(q[1]).slice(2)); return true; }
    if (q) {
      var qv = decodeURIComponent(q[1]), nzq = function (x) { return String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(); };
      // el coche del aviso ya no está en la web (entregado, vendido o fuera de stock): se avisa y NO se filtra (si no, queda el catálogo vacío)
      // el coche ya no está en la web (vendido/entregado): se abre su detalle en Seguimiento en vez de dejar el catálogo vacío
      if (datosAs && !tarjetas().some(function (t) { return nzq(t.el.dataset.buscar).indexOf(nzq(qv)) >= 0; })) { if (/^(\d{4}[A-Z]{3}|[A-Z]\d{4}[A-Z]{2,3})$/i.test(qv.replace(/\s/g, ''))) { location.replace('/historial/#ent=' + encodeURIComponent(qv.replace(/\s/g, ''))); return true; } avisoNoEsta(); return false; }
      var i = document.getElementById('rd-search'); if (i) { i.value = qv; i.dispatchEvent(new Event('input', { bubbles: true })); }
    }
    return false;
  }
  // Búsqueda por matrícula (solo asesor): la matrícula no está en la web pública; se añade al texto de búsqueda de cada tarjeta en este dispositivo
  function matrCards(d) {
    if (!d) return;
    var n = 0;
    tarjetas().forEach(function (t) {
      var rec = recDe(d, t), m = rec && rec.matricula ? String(rec.matricula).replace(/\s+/g, '').toLowerCase() : '';
      if (t.el.dataset.buscar0 == null) t.el.dataset.buscar0 = t.el.dataset.buscar || '';
      t.el.dataset.buscar = t.el.dataset.buscar0 + (m ? ' ' + m : ''); if (m) n++;
    });
    var inp = document.getElementById('rd-search');
    if (inp && n) {
      inp.placeholder = 'Buscar modelo o matrícula...'; inp.dataset.esPlaceholder = inp.placeholder;
      if (inp.value) inp.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (!enlacesHechos) { enlacesHechos = true; enlacesAviso(); }
  }
  var IC = {"llave": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M14.7 6.3a4 4 0 0 0-5.4 5.1L3.5 17.2a1.8 1.8 0 0 0 2.6 2.6l5.8-5.8a4 4 0 0 0 5.1-5.4l-2.4 2.4-2.1-.5-.5-2.1z\"/></svg>", "alerta": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M12 3.5 2.5 20h19z\"/><path d=\"M12 10v4.5M12 17.5v.1\"/></svg>", "campana": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z\"/><path d=\"M10 20.5a2 2 0 0 0 4 0\"/></svg>", "coche": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M5 16l1.4-5a2 2 0 0 1 1.9-1.5h7.4a2 2 0 0 1 1.9 1.5L19 16M4 16h16v3h-2.5v-1.5h-11V19H4z\"/><circle cx=\"7.5\" cy=\"13.5\" r=\".6\"/><circle cx=\"16.5\" cy=\"13.5\" r=\".6\"/></svg>", "stock": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M3.5 8 12 4l8.5 4v8L12 20l-8.5-4z\"/><path d=\"M3.5 8 12 12l8.5-4M12 12v8\"/></svg>", "comp": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M12 4v16M5 7h14M5 7l-2.5 6a3 3 0 0 0 5 0zM19 7l-2.5 6a3 3 0 0 0 5 0z\"/></svg>", "seg": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M4 18V9M10 18V5M16 18v-7M21 18H3\"/></svg>", "est": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M3 17l5-5 4 3 8-9\"/><path d=\"M15 6h5v5\"/></svg>", "excel": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M12 4v11M7.5 10.5 12 15l4.5-4.5M4 19h16\"/></svg>", "pdf": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M6 3h8l4 4v14H6z\"/><path d=\"M14 3v4h4M9 13h6M9 17h4\"/></svg>", "cand": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><rect x=\"5\" y=\"10.5\" width=\"14\" height=\"10\" rx=\"2\"/><path d=\"M8 10.5V8a4 4 0 0 1 7.6-1.7\"/></svg>", "mas": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M12 5v14M5 12h14\"/></svg>", "gente": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><circle cx=\"9\" cy=\"9\" r=\"3.2\"/><path d=\"M3 20a6 6 0 0 1 12 0M16 6.3a3.2 3.2 0 0 1 0 5.4M17.5 14.5A6 6 0 0 1 21 20\"/></svg>", "papelera": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13\"/></svg>"};
  var T = function (h, i, l) { return '<a class="rd-ab-t" href="' + h + '" target="_blank" rel="noopener">' + IC[i] + '<span>' + l + '</span></a>'; };
  var enlacesHechos = false;
  async function pintar() {
    var d = await A.obtener(); datosAs = d;
    matrCards(d);
    if (d && window.RDUBIC) RDUBIC.cargar().then(function () { ubicCards(d); });
    var estado = d ? 'Datos de ' + esc(d.fuente) + ' del ' + d.generado.split('-').reverse().join('/') + ' · ' + d.stock.length + ' coches' : 'Sin datos de stock: carga el Excel o desbloquea los publicados';
    var ab = abierto();
    // Nº de alertas NO LEÍDAS: las graves del dato publicado o, si has abierto /stock/ en este dispositivo, las que calculó en vivo; se descuentan las ya vistas
    var live = null, vis = []; try { live = JSON.parse(localStorage.getItem('rd_alertas_live') || 'null'); vis = JSON.parse(localStorage.getItem('rd_alertas_vistas') || '[]') || []; } catch (e) {}
    var noVistas = function (ks) { return ks.filter(function (k) { return vis.indexOf(k) < 0; }).length; };
    var fLive = live ? new Date(live.t).toISOString().slice(0, 10) : '', pubK = d && d.alertas_k;
    var nAl = (pubK && (!live || (d.generado || '') > fLive)) ? noVistas(pubK) : (live && live.k ? noVistas(live.k) : (d && d.alertas_n) || 0);
    barra.innerHTML = '<div class="rd-ab-cab" id="rd-ab-cab"><b>' + IC.llave + 'Herramientas del asesor</b><span class="rd-ab-insignia" id="rd-ab-insignia">' + esc(badge) + '</span>' + (nAl ? '<a class="rd-ab-alerta" href="/stock/" target="_blank" rel="noopener" onclick="event.stopPropagation()">' + IC.alerta + nAl + ' alerta(s) de publicación</a>' : '') + '<button type="button" class="rd-ab-bell" id="rd-ab-bell" aria-label="Avisos" onclick="event.stopPropagation()">' + IC.campana + '<span class="rd-ab-bellnum" id="rd-ab-bellnum" hidden></span></button><span class="rd-ab-flecha" id="rd-ab-flecha">' + (ab ? '▾' : '▸') + '</span></div>' +
      '<div class="rd-ab-notis" id="rd-ab-notis" hidden></div><div class="rd-ab-cuerpo" id="rd-ab-cuerpo"' + (ab ? '' : ' hidden') + '>' + '<div class="rd-ab-sec">Consultar</div><div class="rd-ab-grid">' + T('/panel/','est','Panel') + T('/stock/','stock','Stock completo') + T('/historial/','seg','Seguimiento') + T('/estadisticas/','est','Estadísticas') + T('/comparativa/','comp','Comparativa ocasión/nuevo') + T('/nuevos/','coche','Vehículos nuevos') + T('/compras/','stock','Compras') + '</div><div class="rd-ab-sec">Cargar datos</div><div class="rd-ab-grid">' +
      '<button type="button" class="rd-ab-t" id="rd-ab-excel">' + IC.excel + '<span>Cargar Excel<small>stock, entregas y cartera</small></span></button><input type="file" id="rd-ab-file" accept=".xlsx" multiple hidden>' +
      '<button type="button" class="rd-ab-t" id="rd-ab-pdfbtn">' + IC.pdf + '<span>Cargar PDF de campañas</span></button><input type="file" id="rd-ab-pdf" accept=".pdf,application/pdf" multiple hidden>' +
      (d ? '' : '<button type="button" class="rd-ab-t" id="rd-ab-unlock">' + IC.cand + '<span>Desbloquear publicados</span></button>') + (A.local() ? '<button type="button" class="rd-ab-t rd-ab-t-suave" id="rd-ab-borrar">' + IC.papelera + '<span>Borrar datos de este dispositivo</span></button>' : '') + '</div>' +
      '<span class="rd-ab-estado" id="rd-ab-estado">' + estado + '</span><div class="rd-ab-estado" id="rd-ab-pdfest">Campañas (PDF): comprobando…</div><div class="rd-ab-sec">Clientes</div><div class="rd-ab-grid"><button type="button" class="rd-ab-t" id="rd-ab-lead">' + IC.mas + '<span>Nuevo lead</span></button><a class="rd-ab-t" href="/clientes/#leads">' + IC.gente + '<span>Mis clientes y leads<small>leads, ventas, teléfonos y WhatsApp</small></span></a></div><div class="rd-ab-estado" id="rd-ab-avisos"></div><div class="rd-ab-resumen" id="rd-ab-resumen">' + cuerpoResumen() + '</div></div>';
    var inp = document.getElementById('rd-ab-file'), st = document.getElementById('rd-ab-estado'), res = document.getElementById('rd-ab-resumen');
    document.getElementById('rd-ab-cab').onclick = function () { var c = document.getElementById('rd-ab-cuerpo'), ab2 = c.hidden; c.hidden = !ab2; forzarAbierto = false;
      document.getElementById('rd-ab-flecha').textContent = ab2 ? '▾' : '▸'; try { localStorage.setItem(LSA, ab2 ? '1' : '0'); } catch (e) {} };
    campanita();
    document.getElementById('rd-ab-excel').onclick = function () { inp.click(); };
    var cer = document.getElementById('rd-ab-cerrar'); if (cer) cer.onclick = function () { resumenHTML = ''; res.innerHTML = ''; clearTimeout(resumenTimer); };
    var pdfEst = document.getElementById('rd-ab-pdfest'), pdfInp = document.getElementById('rd-ab-pdf');
    var pintaPdf = function () { A.estadoCampanas().then(function (c) {
      if (!c) { pdfEst.textContent = 'Campañas (PDF): entra en /nuevos/ y marca «Recordar» para poder subirlas.'; return; }
      var f = function (x) { return String(x || '').slice(0, 10).split('-').reverse().join('/'); };
      pdfEst.innerHTML = !c.pdfs.length ? 'Campañas (PDF): todavía no se ha subido ninguno.' : c.pendientes.length ?
        '⏳ <b>Campañas (PDF): ' + c.pendientes.length + ' pendiente(s) de leer</b> (avisa a Claude en el chat): ' + c.pendientes.map(function (x) { return esc(x.nombre) + ' (subido ' + f(x.subido) + ')'; }).join(' · ') :
        '✅ <b>Campañas (PDF): ' + c.pdfs.length + ' subido(s), todos leídos y actualizados</b> (' + f(c.fechaLectura) + ')' + (c.nota ? ' · ' + esc(c.nota) : '');
    }).catch(function (e) { pdfEst.textContent = 'Campañas (PDF): ' + e.message; }); };
    pintaPdf();
    if (window.RD_AVISOS) RD_AVISOS.pintar(document.getElementById('rd-ab-avisos'));
    var bl = document.getElementById('rd-ab-lead'); if (bl) bl.onclick = function () { if (window.RD_LEADS) RD_LEADS.abrirNuevo(); };
    document.getElementById('rd-ab-pdfbtn').onclick = function () { pdfInp.click(); };
    pdfInp.onchange = async function () {
      if (!pdfInp.files.length) return; pdfEst.textContent = 'Cifrando y subiendo los PDF…'; forzarAbierto = true;
      try {
        var r = await A.subirCampanas(Array.prototype.slice.call(pdfInp.files)), ok = r.filter(function (i) { return i.ok; }).length;
        resumenHTML = '<div class="rd-ab-ok ' + (ok < r.length ? 'mal' : '') + '"><b>' + (ok === r.length ? '✓ Subidos ' + ok + ' PDF de campañas' : '⚠ Subidos ' + ok + ' de ' + r.length) + '</b> · avisa a Claude en el chat para que los lea</div><ul>' +
          r.map(function (i) { return '<li>' + (i.ok ? '✅' : '❌') + ' «' + esc(i.nombre) + '» · ' + esc(i.texto) + '</li>'; }).join('') + '</ul>';
        await pintar();
      } catch (e) { resumenHTML = '<div class="rd-ab-ok mal"><b>⚠ ' + esc(e.message) + '</b></div>'; await pintar(); }
    };
    var ins = document.getElementById('rd-ab-insignia');
    A.estadoActual().then(function (e) { if (!e) return; badge = insignia(e); ins.textContent = badge;
      if (!resumenHTML) res.innerHTML = '<b>Estado de las cargas</b>' + tabla(e); }).catch(function () {});
    inp.onchange = async function () {
      if (!inp.files.length) return; st.textContent = 'Leyendo y guardando los archivos…'; forzarAbierto = true;
      try {
        var r = await A.cargarTodo(Array.prototype.slice.call(inp.files), tarjetas());
        var arch = r.informe.filter(function (i) { return i.nombre !== 'Avisos'; }), ok = arch.filter(function (i) { return i.ok; }).length, mal = arch.length - ok;   // el «Avisos» (notificación) no es un archivo: no cuenta
        resumenHTML = '<div class="rd-ab-ok ' + (mal ? 'mal' : '') + '"><b>' + (mal ? '⚠ Cargados ' + ok + ' de ' + arch.length + ' archivos' : '✓ Cargados correctamente ' + ok + ' archivo(s)') + '</b> · guardados cifrados en el almacén común</div><ul>' +
          r.informe.map(function (i) { if (i.nombre === 'Avisos') return '<li>' + (i.ok ? '🔔' : '❌') + ' <b>Avisos</b>: ' + esc(i.texto).replace(/\n/g, '<br>') + '</li>'; return '<li>' + (i.ok ? '✅' : '❌') + ' «' + esc(i.nombre) + '» → ' + (i.ok ? '<b>' + nm[i.tipo] + ' · ' + gr[i.grupo] + '</b>' + (i.inferido ? ' <i>(no trae coches: deduzco que es ' + gr[i.grupo] + ')</i>' : '') + ': ' + esc(i.texto) : esc(i.texto)) + '</li>'; }).join('') +
          '</ul><b>Estado de las cargas</b>' + tabla(r.estado) + '<small>Si ves «toca sacarlo», ese Excel lleva varios días sin cargarse. Las ventas nuevas aparecen en «Seguimiento ↗» y en «📊 Estadísticas ↗» (si no, espera 1 minuto y recarga). Este aviso se queda 3 minutos o hasta que lo cierres.</small>';
        badge = insignia(r.estado);
        clearTimeout(resumenTimer); resumenTimer = setTimeout(function () { resumenHTML = ''; var x = document.getElementById('rd-ab-resumen'); if (x) x.innerHTML = ''; forzarAbierto = false; }, 180000);
        await pintar();   // vuelve a dibujar la barra (con los datos nuevos) y el resumen se conserva
      } catch (e) { resumenHTML = '<div class="rd-ab-ok mal"><b>⚠ ' + esc(e.message) + '</b></div>'; await pintar(); }
    };
    var u = document.getElementById('rd-ab-unlock'); if (u) u.onclick = async function () { var pw = window.prompt('Contraseña de la zona privada'); if (!pw) return; try { await A.obtener(pw); await pintar(); } catch (e) { st.textContent = '⚠ Contraseña incorrecta'; } };
    var b = document.getElementById('rd-ab-borrar'); if (b) b.onclick = async function () { A.borrarLocal(); await pintar(); };
  }
  if (document.documentElement.classList.contains('rd-asesor')) pintar();
  // al activar el modo asesor (5 toques) se pinta sin recargar
  new MutationObserver(function () { if (document.documentElement.classList.contains('rd-asesor')) pintar(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
})();
