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
  // Tarjeta «📍 Vélez-Málaga» (o la ubicación que sea) en cada coche, según lo que el asesor tenga marcado
  function ubicCards(d) {
    if (!d || !window.RDUBIC) return;
    tarjetas().forEach(function (t) {
      var m = t.el.querySelector('.rd-card-media'); if (!m) return;
      var x = m.querySelector('.rd-ubic-card'); if (x) x.remove();
      var rec = A.buscar(d, { url: t.href, n: t.n, km: t.km, precio: t.precio }), u = rec && rec.bastidor ? RDUBIC.get(rec.bastidor) : '';
      if (u) m.insertAdjacentHTML('beforeend', '<span class="rd-ubic rd-ubic-card rd-ubic-' + u + '">📍 ' + RDUBIC.etiqueta(u) + '</span>');
    });
  }
  // Búsqueda por matrícula (solo asesor): la matrícula no está en la web pública; se añade al texto de búsqueda de cada tarjeta en este dispositivo
  function matrCards(d) {
    if (!d) return;
    var n = 0;
    tarjetas().forEach(function (t) {
      var rec = A.buscar(d, { url: t.href, n: t.n, km: t.km, precio: t.precio }), m = rec && rec.matricula ? String(rec.matricula).replace(/\s+/g, '').toLowerCase() : '';
      if (t.el.dataset.buscar0 == null) t.el.dataset.buscar0 = t.el.dataset.buscar || '';
      t.el.dataset.buscar = t.el.dataset.buscar0 + (m ? ' ' + m : ''); if (m) n++;
    });
    var inp = document.getElementById('rd-search');
    if (inp && n) {
      inp.placeholder = 'Buscar modelo o matrícula...'; inp.dataset.esPlaceholder = inp.placeholder;
      if (inp.value) inp.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }
  async function pintar() {
    var d = await A.obtener();
    matrCards(d);
    if (d && window.RDUBIC) RDUBIC.cargar().then(function () { ubicCards(d); });
    var estado = d ? 'Datos de ' + esc(d.fuente) + ' del ' + d.generado.split('-').reverse().join('/') + ' · ' + d.stock.length + ' coches' : 'Sin datos de stock: carga el Excel o desbloquea los publicados';
    var ab = abierto();
    barra.innerHTML = '<div class="rd-ab-cab" id="rd-ab-cab"><b>🧰 Herramientas del asesor</b><span class="rd-ab-insignia" id="rd-ab-insignia">' + esc(badge) + '</span>' + (d && d.alertas_n ? '<a class="rd-ab-alerta" href="/stock/" target="_blank" rel="noopener" onclick="event.stopPropagation()">🚨 ' + d.alertas_n + ' alerta(s) de publicación ↗</a>' : '') + '<span class="rd-ab-flecha" id="rd-ab-flecha">' + (ab ? '▾' : '▸') + '</span></div>' +
      '<div class="rd-ab-cuerpo" id="rd-ab-cuerpo"' + (ab ? '' : ' hidden') + '>' + '<a href="/nuevos/" target="_blank" rel="noopener">Vehículos nuevos ↗</a><a href="/stock/" target="_blank" rel="noopener">Stock completo ↗</a><a href="/comparativa/" target="_blank" rel="noopener">Comparativa ocasión/nuevo ↗</a><a href="/historial/" target="_blank" rel="noopener">Seguimiento ↗</a><a href="/estadisticas/" target="_blank" rel="noopener">📊 Estadísticas ↗</a>' +
      '<button type="button" id="rd-ab-excel">📥 Cargar Excel (stock, entregas y cartera)</button><input type="file" id="rd-ab-file" accept=".xlsx" multiple hidden>' +
      '<button type="button" id="rd-ab-pdfbtn">📄 Cargar PDF de campañas</button><input type="file" id="rd-ab-pdf" accept=".pdf,application/pdf" multiple hidden>' +
      (d ? '' : '<button type="button" id="rd-ab-unlock">🔓 Desbloquear publicados</button>') + (A.local() ? '<button type="button" id="rd-ab-borrar">Borrar datos de este dispositivo</button>' : '') +
      '<span class="rd-ab-estado" id="rd-ab-estado">' + estado + '</span><div class="rd-ab-estado" id="rd-ab-pdfest">📄 Campañas (PDF): comprobando…</div><div class="rd-ab-estado"><button type="button" id="rd-ab-lead" style="display:inline-block;background:#14110f;color:#fff;text-decoration:none;font-weight:600;padding:7px 14px;border-radius:999px;border:0;font:inherit;font-weight:600;cursor:pointer">➕ Nuevo lead</button> <a href="/clientes/#leads" style="display:inline-block;background:#14110f;color:#fff;text-decoration:none;font-weight:600;padding:7px 14px;border-radius:999px;border:0;font:inherit;font-weight:600;cursor:pointer">📋 Mis leads</a> <a href="/clientes/" style="display:inline-block;background:#14110f;color:#fff;text-decoration:none;font-weight:600;padding:7px 14px;border-radius:999px;border:0;font:inherit;font-weight:600;cursor:pointer">👥 Mis clientes</a> <span style="opacity:.8">leads, ventas, teléfonos y WhatsApp</span></div><div class="rd-ab-estado" id="rd-ab-avisos"></div><div class="rd-ab-resumen" id="rd-ab-resumen">' + cuerpoResumen() + '</div></div>';
    var inp = document.getElementById('rd-ab-file'), st = document.getElementById('rd-ab-estado'), res = document.getElementById('rd-ab-resumen');
    document.getElementById('rd-ab-cab').onclick = function () { var c = document.getElementById('rd-ab-cuerpo'), ab2 = c.hidden; c.hidden = !ab2; forzarAbierto = false;
      document.getElementById('rd-ab-flecha').textContent = ab2 ? '▾' : '▸'; try { localStorage.setItem(LSA, ab2 ? '1' : '0'); } catch (e) {} };
    document.getElementById('rd-ab-excel').onclick = function () { inp.click(); };
    var cer = document.getElementById('rd-ab-cerrar'); if (cer) cer.onclick = function () { resumenHTML = ''; res.innerHTML = ''; clearTimeout(resumenTimer); };
    var pdfEst = document.getElementById('rd-ab-pdfest'), pdfInp = document.getElementById('rd-ab-pdf');
    var pintaPdf = function () { A.estadoCampanas().then(function (c) {
      if (!c) { pdfEst.textContent = '📄 Campañas (PDF): entra en /nuevos/ y marca «Recordar» para poder subirlas.'; return; }
      var f = function (x) { return String(x || '').slice(0, 10).split('-').reverse().join('/'); };
      pdfEst.innerHTML = !c.pdfs.length ? '📄 Campañas (PDF): todavía no se ha subido ninguno.' : c.pendientes.length ?
        '⏳ <b>Campañas (PDF): ' + c.pendientes.length + ' pendiente(s) de leer</b> (avisa a Claude en el chat): ' + c.pendientes.map(function (x) { return esc(x.nombre) + ' (subido ' + f(x.subido) + ')'; }).join(' · ') :
        '✅ <b>Campañas (PDF): ' + c.pdfs.length + ' subido(s), todos leídos y actualizados</b> (' + f(c.fechaLectura) + ')' + (c.nota ? ' · ' + esc(c.nota) : '');
    }).catch(function (e) { pdfEst.textContent = '📄 Campañas (PDF): ' + e.message; }); };
    pintaPdf();
    if (window.RD_AVISOS) RD_AVISOS.pintar(document.getElementById('rd-ab-avisos'));
    var bl = document.getElementById('rd-ab-lead'); if (bl) bl.onclick = function () { if (window.RD_LEADS) RD_LEADS.abrirNuevo(); };
    document.getElementById('rd-ab-pdfbtn').onclick = function () { pdfInp.click(); };
    pdfInp.onchange = async function () {
      if (!pdfInp.files.length) return; pdfEst.textContent = '📄 Cifrando y subiendo los PDF…'; forzarAbierto = true;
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
        var ok = r.informe.filter(function (i) { return i.ok; }).length, mal = r.informe.length - ok;
        resumenHTML = '<div class="rd-ab-ok ' + (mal ? 'mal' : '') + '"><b>' + (mal ? '⚠ Cargados ' + ok + ' de ' + r.informe.length + ' archivos' : '✓ Cargados correctamente ' + ok + ' archivo(s)') + '</b> · guardados cifrados en el almacén común</div><ul>' +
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
