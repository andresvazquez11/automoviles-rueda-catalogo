/* Escáner de matrícula y bastidor (solo modo asesor).
   Se hace una foto con la cámara del móvil; el texto se lee EN EL PROPIO MÓVIL con Tesseract.js (alojado en /assets/ocr/, la foto no sale del teléfono)
   y se compara con las matrículas y bastidores del stock. Como solo hay unas decenas de coches, no hace falta una lectura perfecta:
   se busca el coche cuya matrícula o bastidor más se parece a lo leído (las confusiones típicas 0/O, 1/I, 5/S, 8/B cuestan poco).
   Uso: RDEscaner.abrir({coches: [{matricula, bastidor, nombre}], alElegir: function (coche) {}}). */
(function (root) {
  'use strict';
  var BASE = (typeof location !== 'undefined' ? location.origin : '') + '/assets/ocr';

  /* ---------- Comparación (funciones puras, se prueban en Node) ---------- */
  var CONF = {};
  ['0OQD', '1IL', '5S', '8B', '2Z', '6G', 'UV'].forEach(function (g) { for (var i = 0; i < g.length; i++) for (var j = 0; j < g.length; j++) if (i !== j) CONF[g[i] + g[j]] = 1; });
  function limpia(s) { return String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  function sub(a, b) { return a === b ? 0 : CONF[a + b] ? 0.35 : 1; }
  // Distancia mínima de edición del patrón dentro del texto (puede aparecer en cualquier sitio del texto).
  function distancia(pat, txt) {
    var m = pat.length, n = txt.length, prev = new Array(n + 1), cur = new Array(n + 1), i, j, t;
    if (!m) return 99;
    for (j = 0; j <= n; j++) prev[j] = 0;
    for (i = 1; i <= m; i++) {
      cur[0] = i;
      for (j = 1; j <= n; j++) cur[j] = Math.min(prev[j - 1] + sub(pat.charAt(i - 1), txt.charAt(j - 1)), prev[j] + 1, cur[j - 1] + 1);
      t = prev; prev = cur; cur = t;
    }
    var best = 99; for (j = 0; j <= n; j++) if (prev[j] < best) best = prev[j];
    return best;
  }
  // En el stock todas las matrículas llevan una letra delante (E1234ABC); en la chapa solo se ve 1234 ABC, así que se compara sin esa letra.
  function nucleoMatricula(m) { var s = limpia(m); return /^[A-Z]\d{4}[A-Z]{3}$/.test(s) ? s.slice(1) : s; }
  function patrones(c) {
    var p = [], mat = nucleoMatricula(c.matricula), vin = limpia(c.bastidor);
    if (mat.length >= 6) p.push({ t: 'matrícula', p: mat, max: 1.6 });
    if (vin.length >= 12) { p.push({ t: 'bastidor', p: vin, max: 2.6 }); p.push({ t: 'bastidor', p: vin.slice(-8), max: 1.2 }); }
    return p;
  }
  // Devuelve {seguro: coche|null, candidatos: [{coche, d, tipo}]} ordenado de más a menos parecido.
  function buscar(texto, coches) {
    var t = limpia(texto), res = [];
    if (t.length >= 5) (coches || []).forEach(function (c) {
      var mejor = null;
      patrones(c).forEach(function (q) { var d = distancia(q.p, t), rel = d / q.p.length; if (!mejor || rel < mejor.rel) mejor = { rel: rel, d: d, ok: d <= q.max, tipo: q.t }; });
      if (mejor) res.push({ coche: c, d: mejor.d, rel: mejor.rel, ok: mejor.ok, tipo: mejor.tipo });
    });
    res.sort(function (a, b) { return a.rel - b.rel; });
    var ok = res.filter(function (r) { return r.ok; });
    var seguro = ok.length && (ok.length === 1 || ok[1].rel - ok[0].rel > 0.1) ? ok[0].coche : null;
    var cand = ok.length ? ok.slice(0, 4) : res.filter(function (r) { return r.rel <= 0.3; }).slice(0, 3);
    return { seguro: seguro, candidatos: cand };
  }
  // Búsqueda escrita a mano: matrícula, bastidor o sus últimos caracteres (mínimo 3).
  function buscarManual(q, coches) {
    var s = limpia(q); if (s.length < 3) return [];
    return (coches || []).filter(function (c) { return limpia(c.matricula).indexOf(s) >= 0 || limpia(c.bastidor).indexOf(s) >= 0; }).slice(0, 6);
  }
  // Lo que parece una matrícula española dentro del texto leído (solo para enseñarlo).
  function matriculasEnTexto(texto) { var m = limpia(texto).match(/\d{4}[BCDFGHJKLMNPRSTVWXYZ]{3}/g); return m ? m.filter(function (x, i) { return m.indexOf(x) === i; }) : []; }

  /* ---------- Lectura de la foto (solo navegador) ---------- */
  var worker = null, trabajador = null;
  function cargaScript(src) { return new Promise(function (ok, ko) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = function () { ko(new Error('No se pudo cargar el lector (' + src + '). Comprueba la conexión.')); }; document.head.appendChild(s); }); }
  function obtenerWorker(avisa) {
    if (worker) return Promise.resolve(worker);
    if (trabajador) return trabajador;
    trabajador = (async function () {
      if (!root.Tesseract) await cargaScript(BASE + '/tesseract.min.js');
      var w = await root.Tesseract.createWorker('eng', 1, {
        workerPath: BASE + '/worker.min.js', corePath: BASE, langPath: BASE,
        logger: function (m) { if (avisa && m && m.status) avisa(m.status, m.progress); }
      });
      await w.setParameters({ tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', tessedit_pageseg_mode: '6', preserve_interword_spaces: '0' });
      worker = w; return w;
    })();
    trabajador.catch(function () { trabajador = null; });
    return trabajador;
  }
  async function cargaImagen(file, lado) {
    var bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (e) { bmp = await new Promise(function (ok, ko) { var im = new Image(), u = URL.createObjectURL(file); im.onload = function () { ok(im); }; im.onerror = function () { ko(new Error('No se pudo abrir la foto.')); }; im.src = u; }); }
    var w0 = bmp.width, h0 = bmp.height, k = Math.min(1, lado / Math.max(w0, h0)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w0 * k)); c.height = Math.max(1, Math.round(h0 * k));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return c;
  }
  // Variantes de la imagen: gris con contraste, binarizada por zonas (reflejos, sombras) e invertida.
  function variante(cv, tipo, recorte) {
    var sx = 0, sy = 0, sw = cv.width, sh = cv.height, esc = 1;
    if (recorte) { sw = Math.round(cv.width * 0.7); sh = Math.round(cv.height * 0.5); sx = Math.round((cv.width - sw) / 2); sy = Math.round((cv.height - sh) / 2); esc = Math.min(2, 2200 / Math.max(sw, sh)); }
    var o = document.createElement('canvas'); o.width = Math.round(sw * esc); o.height = Math.round(sh * esc);
    var g = o.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(cv, sx, sy, sw, sh, 0, 0, o.width, o.height);
    var im = g.getImageData(0, 0, o.width, o.height), d = im.data, n = o.width * o.height, gris = new Uint8Array(n), h = new Array(256).fill(0), i;
    for (i = 0; i < n; i++) { var v = (d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114) | 0; gris[i] = v; h[v]++; }
    var lo = 0, hi = 255, acc = 0; for (i = 0; i < 256; i++) { acc += h[i]; if (acc >= n * 0.02) { lo = i; break; } } acc = 0; for (i = 255; i >= 0; i--) { acc += h[i]; if (acc >= n * 0.02) { hi = i; break; } }
    var rango = Math.max(1, hi - lo);
    for (i = 0; i < n; i++) gris[i] = Math.max(0, Math.min(255, ((gris[i] - lo) * 255 / rango) | 0));
    if (tipo === 'binaria') {   // umbral por zonas con imagen integral
      var W = o.width, H = o.height, I = new Float64Array((W + 1) * (H + 1)), x, y, r = Math.max(8, Math.round(Math.min(W, H) / 24));
      for (y = 1; y <= H; y++) { var fila = 0; for (x = 1; x <= W; x++) { fila += gris[(y - 1) * W + x - 1]; I[y * (W + 1) + x] = I[(y - 1) * (W + 1) + x] + fila; } }
      for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
        var x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
        var s = I[y1 * (W + 1) + x1] - I[y0 * (W + 1) + x1] - I[y1 * (W + 1) + x0] + I[y0 * (W + 1) + x0], media = s / ((x1 - x0) * (y1 - y0));
        gris[y * W + x] = gris[y * W + x] < media * 0.88 ? 0 : 255;
      }
    }
    for (i = 0; i < n; i++) { var q = tipo === 'invertida' ? 255 - gris[i] : gris[i]; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = q; d[i * 4 + 3] = 255; }
    g.putImageData(im, 0, 0);
    return o;
  }
  // Lee la foto con varias pasadas (se para en cuanto hay un coche claro). avisa(texto) va diciendo qué hace.
  async function leerArchivo(file, coches, avisa) {
    avisa = avisa || function () {};
    avisa('Preparando la foto…');
    var cv = await cargaImagen(file, 2000);
    avisa('Cargando el lector (la primera vez tarda unos segundos)…');
    var w = await obtenerWorker(function (st, p) { if (/loading|initializ/.test(st)) avisa('Cargando el lector… ' + (p != null ? Math.round(p * 100) + ' %' : '')); });
    // [variante, recortar centro, modo de lectura de Tesseract (6 = bloque de texto, 7 = una línea, 11 = texto suelto), mensaje]
    var pasadas = [['normal', 0, '6', 'Leyendo la foto…'], ['normal', 0, '11', 'Leyendo de otra forma…'], ['binaria', 0, '6', 'Probando con más contraste…'], ['normal', 1, '6', 'Ampliando el centro de la foto…'],
      ['invertida', 0, '6', 'Probando en negativo…'], ['binaria', 1, '7', 'Última prueba (centro con contraste)…']];
    var texto = '', res = { seguro: null, candidatos: [] };
    for (var i = 0; i < pasadas.length; i++) {
      avisa(pasadas[i][3]);
      await w.setParameters({ tessedit_pageseg_mode: pasadas[i][2] });
      var r = await w.recognize(variante(cv, pasadas[i][0], pasadas[i][1]));
      texto += ' ' + ((r && r.data && r.data.text) || '');
      res = buscar(texto, coches);
      if (res.seguro) break;
    }
    return { texto: texto, res: res };
  }

  /* ---------- Ventana ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  var ESTILO = '#rd-esc{position:fixed;inset:0;z-index:100000;background:rgba(20,17,15,.6);display:flex;align-items:flex-end;justify-content:center;font-family:system-ui,sans-serif}' +
    '#rd-esc .v{background:#fff;color:#14110f;width:100%;max-width:520px;border-radius:18px 18px 0 0;padding:16px 16px 22px;max-height:92vh;overflow:auto;box-shadow:0 -10px 40px rgba(0,0,0,.3)}' +
    '@media(min-width:700px){#rd-esc{align-items:center}#rd-esc .v{border-radius:18px}}' +
    '#rd-esc h3{margin:0;font:700 19px system-ui}#rd-esc .cab{display:flex;justify-content:space-between;align-items:center;gap:8px}' +
    '#rd-esc .x{border:0;background:#eee;border-radius:10px;padding:6px 12px;font:600 14px system-ui;cursor:pointer}' +
    '#rd-esc .sub{color:#6b675f;font-size:13px;margin:6px 0 12px}' +
    '#rd-esc label.gr{display:block;text-align:center;background:#c8232b;color:#fff;border-radius:14px;padding:16px;font:700 17px system-ui;cursor:pointer;margin-top:6px}' +
    '#rd-esc label.pe{display:block;text-align:center;border:1.5px solid #ccc;border-radius:12px;padding:10px;font:600 14px system-ui;cursor:pointer;margin-top:8px;color:#14110f}' +
    '#rd-esc input[type=file]{display:none}#rd-esc .est{margin-top:12px;font-size:14px;color:#55524c;min-height:20px}' +
    '#rd-esc .c{display:block;width:100%;text-align:left;border:1.5px solid #ddd;background:#fff;border-radius:12px;padding:10px 12px;margin-top:8px;cursor:pointer;font:inherit;color:inherit}' +
    '#rd-esc .c b{display:block;font-size:14px}#rd-esc .c small{color:#6b675f}#rd-esc .c.p{border-color:#1b9a4a;background:#e9f7ee}' +
    '#rd-esc .man{display:flex;gap:6px;margin-top:14px}#rd-esc .man input{flex:1;border:1.5px solid #ccc;border-radius:10px;padding:9px 10px;font:15px system-ui;text-transform:uppercase}' +
    '#rd-esc .man button{border:0;background:#14110f;color:#fff;border-radius:10px;padding:0 14px;font:600 14px system-ui;cursor:pointer}';

  function abrir(cfg) {
    var coches = (cfg && cfg.coches) || [], alElegir = (cfg && cfg.alElegir) || function () {};
    if (document.getElementById('rd-esc')) return;
    if (!document.getElementById('rd-esc-css')) { var st = document.createElement('style'); st.id = 'rd-esc-css'; st.textContent = ESTILO; document.head.appendChild(st); }
    var f = document.createElement('div'); f.id = 'rd-esc';
    f.innerHTML = '<div class="v"><div class="cab"><h3>📷 Buscar coche por foto</h3><button type="button" class="x" data-x="1">✕ Cerrar</button></div>' +
      '<p class="sub">Haz una foto de la <b>matrícula</b> o del <b>número de bastidor</b> (4 cifras + 3 letras, o las 17 letras y cifras). Se lee en tu móvil y se abre el coche en el stock. Acerca la cámara hasta que se lea bien y evita reflejos.</p>' +
      '<label class="gr">📷 Hacer foto<input type="file" accept="image/*" capture="environment" id="rd-esc-f1"></label>' +
      '<label class="pe">🖼 Elegir una foto de la galería<input type="file" accept="image/*" id="rd-esc-f2"></label>' +
      '<div class="est" id="rd-esc-est"></div><div id="rd-esc-res"></div>' +
      '<div class="man"><input id="rd-esc-t" placeholder="O escribe matrícula / bastidor (o los últimos caracteres)" autocapitalize="characters"><button type="button" id="rd-esc-b">Buscar</button></div></div>';
    document.body.appendChild(f);
    var $ = function (id) { return document.getElementById(id); }, cerrar = function () { if (f.parentNode) f.parentNode.removeChild(f); };
    var elegir = function (c) { cerrar(); alElegir(c); };
    var pintaLista = function (lista, titulo) {
      var h = titulo ? '<p class="sub" style="margin:12px 0 0">' + titulo + '</p>' : '';
      lista.forEach(function (c, i) { h += '<button type="button" class="c" data-i="' + i + '"><b>' + esc(c.nombre || c.matricula) + '</b><small>' + esc(c.matricula || '') + ' · bastidor …' + esc(limpia(c.bastidor).slice(-8)) + '</small></button>'; });
      $('rd-esc-res').innerHTML = h;
      Array.prototype.forEach.call($('rd-esc-res').querySelectorAll('.c'), function (b) { b.onclick = function () { elegir(lista[+b.dataset.i]); }; });
    };
    f.addEventListener('click', function (e) { if (e.target === f || (e.target.dataset && e.target.dataset.x)) cerrar(); });
    var procesar = async function (file) {
      if (!file) return;
      $('rd-esc-res').innerHTML = '';
      try {
        var r = await leerArchivo(file, coches, function (t) { $('rd-esc-est').textContent = '⏳ ' + t; });
        var mats = matriculasEnTexto(r.texto);
        if (r.res.seguro) { $('rd-esc-est').textContent = '✅ Encontrado'; elegir(r.res.seguro); return; }
        if (r.res.candidatos.length) { $('rd-esc-est').textContent = 'No estoy del todo seguro. ¿Es alguno de estos?'; pintaLista(r.res.candidatos.map(function (x) { return x.coche; })); }
        else $('rd-esc-est').innerHTML = '❌ No he encontrado ningún coche del stock.' + (mats.length ? ' He leído: <b>' + esc(mats.slice(0, 3).join(', ')) + '</b>.' : ' No he reconocido ninguna matrícula en la foto.') + ' Prueba otra foto más cerca y de frente, o escribe la matrícula abajo.';
      } catch (er) { $('rd-esc-est').textContent = '⚠️ ' + (er && er.message || er); }
    };
    $('rd-esc-f1').onchange = function () { procesar(this.files[0]); this.value = ''; };
    $('rd-esc-f2').onchange = function () { procesar(this.files[0]); this.value = ''; };
    var manual = function () {
      var l = buscarManual($('rd-esc-t').value, coches);
      if (l.length === 1) { elegir(l[0]); return; }
      $('rd-esc-est').textContent = l.length ? 'Coincide con varios:' : 'Sin resultados (escribe al menos 3 caracteres).';
      pintaLista(l);
    };
    $('rd-esc-b').onclick = manual; $('rd-esc-t').onkeydown = function (e) { if (e.key === 'Enter') manual(); };
    // Precalienta el lector mientras se hace la foto (así la lectura es más rápida).
    setTimeout(function () { obtenerWorker().catch(function () {}); }, 400);
    return { procesar: procesar };
  }

  var api = { abrir: abrir, buscar: buscar, buscarManual: buscarManual, distancia: distancia, limpia: limpia, matriculasEnTexto: matriculasEnTexto, nucleoMatricula: nucleoMatricula, _leerArchivo: leerArchivo };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.RDEscaner = api;
})(typeof window !== 'undefined' ? window : globalThis);
