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
  ['0OQD6G', '1IL', '5S', '8B', '2Z', 'UV', 'MW'].forEach(function (g) { for (var i = 0; i < g.length; i++) for (var j = 0; j < g.length; j++) if (i !== j) CONF[g[i] + g[j]] = 1; });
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
  // Bastidores completos (17 caracteres, sin I, O ni Q) que aparecen en el texto leído; las confusiones O/Q→0 e I→1 se corrigen.
  function vinsEnTexto(texto) {
    var forma = /^[A-HJ-NPR-Z]{2}[A-HJ-NPR-Z0-9]{11}\d{4}$/, out = [], ok = function (w) { return forma.test(w) && (w.match(/\d/g) || []).length >= 4 && (w.match(/[A-Z]/g) || []).length >= 4 && out.indexOf(w) < 0; }, norm = function (x) { return x.replace(/[OQ]/g, '0').replace(/I/g, '1'); };
    String(texto == null ? '' : texto).toUpperCase().split(/[^A-Z0-9]+/).forEach(function (tk) { tk = norm(tk); if (tk.length === 17 && ok(tk)) out.push(tk); });   // una «palabra» de 17 caracteres
    var t = norm(limpia(texto)); for (var i = 0; i + 17 <= t.length; i++) { var w = t.substr(i, 17); if (WMI[w.slice(0, 3)] && ok(w)) out.push(w); }   // o un bastidor que empieza por una marca conocida, aunque venga partido por espacios
    return out;
  }
  // Para avisar «este coche no está en el stock»: matrícula o bastidor que se repite en varias lecturas seguidas (así no se avisa por una lectura suelta mal hecha).
  function detectar(textos, pasadas) {
    var cp = {}, cv = {}, minP = pasadas >= 10 ? 2 : 3, mejor = null;
    textos.forEach(function (t) { matriculasEnTexto(t).forEach(function (m) { cp[m] = (cp[m] || 0) + 1; }); vinsEnTexto(t).forEach(function (v) { cv[v] = (cv[v] || 0) + 1; }); });
    Object.keys(cv).forEach(function (k) { if (cv[k] >= 2 && (!mejor || cv[k] > mejor.n)) mejor = { tipo: 'bastidor', valor: k, n: cv[k] }; });
    if (mejor) return mejor;
    Object.keys(cp).forEach(function (k) { if (cp[k] >= minP && (!mejor || cp[k] > mejor.n)) mejor = { tipo: 'matrícula', valor: k, n: cp[k] }; });
    return mejor;
  }
  // Lo único que se puede saber de un bastidor sin la base de datos del fabricante: la marca por su prefijo (WMI) y el año de modelo (carácter 10).
  var WMI = { VSS: 'SEAT / CUPRA', VWV: 'Volkswagen (España)', WVW: 'Volkswagen', WV1: 'Volkswagen Comerciales', WV2: 'Volkswagen Comerciales', WVG: 'Volkswagen (SUV)', WAU: 'Audi', WUA: 'Audi Sport', TRU: 'Audi', TMB: 'Škoda', VF1: 'Renault', VF3: 'Peugeot', VF7: 'Citroën', VR1: 'DS', ZFA: 'Fiat', ZAR: 'Alfa Romeo', WBA: 'BMW', WBS: 'BMW M', WMW: 'MINI', WDD: 'Mercedes-Benz', WDB: 'Mercedes-Benz', WDC: 'Mercedes-Benz', W0L: 'Opel', VXK: 'Opel', VSK: 'Nissan', SJN: 'Nissan', KNA: 'Kia', KND: 'Kia', U5Y: 'Kia', TMA: 'Hyundai', NLH: 'Hyundai', JTD: 'Toyota', SB1: 'Toyota', YV1: 'Volvo', WP0: 'Porsche', WF0: 'Ford', VS6: 'Ford', UU1: 'Dacia', SAJ: 'Jaguar', SAL: 'Land Rover', JMZ: 'Mazda', VSG: 'Mitsubishi / Smart' };
  var ANIO_VIN = 'ABCDEFGHJKLMNPRSTVWXY';
  function decodificaVin(v) { var o = {}, w = WMI[v.slice(0, 3)], c = v.charAt(9), i = ANIO_VIN.indexOf(c); if (w) o.marca = w; if (i >= 0) o.anio = 2010 + i; else if (/[1-9]/.test(c)) o.anio = 2000 + (+c); return o; }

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
    catch (e) { bmp = await new Promise(function (ok, ko) { var im = new Image(), u = URL.createObjectURL(file); im.onload = function () { ok(im); }; im.onerror = function () { ko(new Error(/hei[cf]/i.test((file.name || '') + (file.type || '')) ? 'Este navegador no abre fotos HEIC. Pásala a JPG (o hazla desde el móvil con la cámara del escáner).' : 'No se pudo abrir la foto. Prueba con una JPG o PNG.')); }; im.src = u; }); }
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
    var texto = '', textos = [], res = { seguro: null, candidatos: [] }, i;
    var fin = function () { return res.seguro || detectar(textos, 10); };   // parar al encontrar el coche, o una matrícula repetida en 2 lecturas distintas
    for (i = 0; i < pasadas.length && !fin(); i++) {   // 1) foto entera (sirve si la matrícula ocupa buena parte de la foto)
      avisa(pasadas[i][3]);
      await w.setParameters({ tessedit_pageseg_mode: pasadas[i][2] });
      var r = await w.recognize(variante(cv, pasadas[i][0], pasadas[i][1]));
      texto += ' ' + ((r && r.data && r.data.text) || ''); textos.push((r && r.data && r.data.text) || '');
      res = buscar(texto, coches);
      if (res.seguro) break;
    }
    if (!fin()) {   // 2) la matrícula suele ser una parte pequeña de la foto (coche entero, noche, reflejos): se lee por franjas horizontales, de la mitad hacia fuera, ampliadas y con contraste
      var franjas = [], H = cv.height, W = cv.width;
      [0.15, 0.24].forEach(function (alto) { for (var y = 0; y + alto * H <= H + 1; y += alto * H / 2.5) franjas.push({ y0: y, h: alto * H }); });
      franjas.sort(function (a, b) { return Math.abs(a.y0 + a.h / 2 - H * 0.55) - Math.abs(b.y0 + b.h / 2 - H * 0.55); });
      for (i = 0; i < franjas.length && !fin(); i++) {
        avisa('Buscando la matrícula en la foto… ' + Math.round((i + 1) * 100 / franjas.length) + ' %');
        var sh = Math.max(1, Math.round(franjas[i].h)), sy = Math.round(franjas[i].y0), esc2 = Math.min(3, 2200 / W), c = document.createElement('canvas');
        c.width = Math.round(W * esc2); c.height = Math.round(Math.min(sh, H - sy) * esc2);
        c.getContext('2d').drawImage(cv, 0, sy, W, Math.min(sh, H - sy), 0, 0, c.width, c.height);
        var pr = [['binaria', '8'], ['normal', '6']];
        for (var k = 0; k < pr.length && !fin(); k++) {
          await w.setParameters({ tessedit_pageseg_mode: pr[k][1] });
          var r2 = await w.recognize(variante(c, pr[k][0], 0));
          texto += ' ' + ((r2 && r2.data && r2.data.text) || '') + ' '; textos.push((r2 && r2.data && r2.data.text) || '');
          res = buscar(texto, coches);
        }
      }
    }
    return { texto: texto, res: res, det: res.seguro || res.candidatos.length ? null : detectar(textos, 10) };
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

  function abrirModal(cfg, aviso) {
    var coches = (cfg && cfg.coches) || [], alElegir = (cfg && cfg.alElegir) || function () {};
    if (document.getElementById('rd-esc')) return;
    if (!document.getElementById('rd-esc-css')) { var st = document.createElement('style'); st.id = 'rd-esc-css'; st.textContent = ESTILO; document.head.appendChild(st); }
    var f = document.createElement('div'); f.id = 'rd-esc';
    f.innerHTML = '<div class="v"><div class="cab"><h3>📷 Escanear matrícula o bastidor</h3><button type="button" class="x" data-x="1">✕ Cerrar</button></div>' +
      '<p class="sub">Haz una foto de la <b>matrícula</b> o del <b>número de bastidor</b> (4 cifras + 3 letras, o las 17 letras y cifras). Se lee en tu móvil y se abre el coche en el stock. Acerca la cámara hasta que se lea bien y evita reflejos.</p>' +
      '<label class="gr">📷 Hacer foto<input type="file" accept="image/*" capture="environment" id="rd-esc-f1"></label>' +
      '<label class="pe">🖼 Elegir una foto de la galería<input type="file" accept="image/*" id="rd-esc-f2"></label>' +
      '<div class="est" id="rd-esc-est"></div><div id="rd-esc-res"></div>' +
      '<div class="man"><input id="rd-esc-t" placeholder="O escribe matrícula / bastidor (o los últimos caracteres)" autocapitalize="characters"><button type="button" id="rd-esc-b">Buscar</button></div></div>';
    document.body.appendChild(f);
    var $ = function (id) { return document.getElementById(id); }, cerrar = function () { if (f.parentNode) f.parentNode.removeChild(f); };
    if (aviso) $('rd-esc-est').textContent = aviso;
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
        else if (r.det) { cerrar(); pintaNoStock(cfg, r.det); return; }
        else $('rd-esc-est').innerHTML = '❌ No he encontrado ningún coche del stock.' + (mats.length ? ' He leído: <b>' + esc(mats.slice(0, 3).join(', ')) + '</b>.' : ' No he reconocido ninguna matrícula en la foto.') + ' Prueba otra foto más cerca y de frente, o escribe la matrícula abajo.';
      } catch (er) { $('rd-esc-est').textContent = '⚠️ ' + (er && er.message || er); }
    };
    $('rd-esc-f1').onchange = function () { procesar(this.files[0]); this.value = ''; };
    $('rd-esc-f2').onchange = function () { procesar(this.files[0]); this.value = ''; };
    var manual = function () {
      var l = buscarManual($('rd-esc-t').value, coches);
      if (l.length === 1) { elegir(l[0]); return; }
      var q = limpia($('rd-esc-t').value), dm = !l.length && (matriculasEnTexto(q)[0] === q ? { tipo: 'matrícula', valor: q } : vinsEnTexto(q)[0] === q ? { tipo: 'bastidor', valor: q } : null);
      if (dm) { cerrar(); pintaNoStock(cfg, dm); return; }
      $('rd-esc-est').textContent = l.length ? 'Coincide con varios:' : 'Sin resultados (escribe al menos 3 caracteres).';
      pintaLista(l);
    };
    $('rd-esc-b').onclick = manual; $('rd-esc-t').onkeydown = function (e) { if (e.key === 'Enter') manual(); };
    // Precalienta el lector mientras se hace la foto (así la lectura es más rápida).
    setTimeout(function () { obtenerWorker().catch(function () {}); }, 400);
    return { procesar: procesar };
  }

  /* ---------- Aviso «este coche no está en el stock» ---------- */
  var ESTILO_NS = '#rd-ns{position:fixed;inset:0;z-index:100003;background:rgba(20,17,15,.72);display:flex;align-items:center;justify-content:center;padding:14px;font-family:system-ui,sans-serif}' +
    '#rd-ns .v{background:#fff;color:#14110f;width:100%;max-width:460px;border-radius:18px;overflow:hidden;max-height:94vh;overflow-y:auto;box-shadow:0 10px 40px rgba(0,0,0,.4)}' +
    '#rd-ns .al{background:#c8232b;color:#fff;text-align:center;padding:18px 14px}#rd-ns .al b{display:block;font:800 21px/1.2 system-ui;letter-spacing:.3px}#rd-ns .al span{display:block;margin-top:6px;font:500 14px system-ui;opacity:.92}' +
    '#rd-ns .cu{padding:16px}#rd-ns .et{font:700 12px system-ui;text-transform:uppercase;letter-spacing:.5px;color:#6b675f;text-align:center}' +
    '#rd-ns .lei{margin:6px 0 4px;text-align:center;font:800 30px ui-monospace,Menlo,monospace;letter-spacing:1.5px;word-break:break-all}#rd-ns .lei.vin{font-size:21px}' +
    '#rd-ns .inf{margin-top:12px;background:#f4f2ec;border-radius:12px;padding:10px 12px;font-size:13.5px;line-height:1.45;color:#3d3a34}#rd-ns .inf b{color:#14110f}' +
    '#rd-ns .bt{display:flex;flex-direction:column;gap:8px;margin-top:14px}#rd-ns .bt button{border:0;border-radius:12px;padding:13px;font:700 15px system-ui;cursor:pointer}' +
    '#rd-ns .bt .p{background:#14110f;color:#fff}#rd-ns .bt .s{background:#e9e6df;color:#14110f}';
  function pintaNoStock(cfg, det) {
    var viejo = document.getElementById('rd-ns'); if (viejo) viejo.remove();
    if (!document.getElementById('rd-ns-css')) { var st = document.createElement('style'); st.id = 'rd-ns-css'; st.textContent = ESTILO_NS; document.head.appendChild(st); }
    var vin = det.tipo === 'bastidor', v = det.valor, mostrado = vin ? v : v.slice(0, 4) + ' ' + v.slice(4), info;
    if (vin) {
      var d = decodificaVin(v), partes = [];
      if (d.marca) partes.push('Marca (por el prefijo del bastidor): <b>' + esc(d.marca) + '</b>'); if (d.anio) partes.push('Año de modelo aproximado: <b>' + d.anio + '</b>');
      info = (partes.length ? partes.join('<br>') + '<br><br>' : '') + 'El modelo exacto no se puede sacar solo del bastidor sin la base de datos del fabricante.';
    } else info = 'Con solo la matrícula no se puede saber qué coche es: en España no hay ninguna consulta pública y gratuita (la DGT da ese dato solo con informe de pago). Si escaneas el <b>bastidor</b> (en el parabrisas o en la ficha técnica) te digo la marca y el año aproximado.';
    var f = document.createElement('div'); f.id = 'rd-ns';
    f.innerHTML = '<div class="v"><div class="al"><b>⚠️ ESTE COCHE NO ESTÁ EN EL STOCK</b><span>No coincide con ninguna matrícula ni bastidor del stock de VO</span></div>' +
      '<div class="cu"><div class="et">' + (vin ? 'Bastidor leído' : 'Matrícula leída') + '</div><div class="lei' + (vin ? ' vin' : '') + '">' + esc(mostrado) + '</div>' +
      '<div class="sub" style="text-align:center;color:#6b675f;font-size:12.5px">Si no es lo que ves en el coche, vuelve a escanear.</div><div class="inf">' + info + '</div>' +
      '<div class="bt"><button type="button" class="p" data-a="otro">📷 Escanear otro</button><button type="button" class="s" data-a="man">⌨ Escribir a mano</button><button type="button" class="s" data-a="x">✕ Cerrar</button></div></div></div>';
    document.body.appendChild(f);
    f.addEventListener('click', function (e) {
      var a = e.target.dataset && e.target.dataset.a; if (!a && e.target !== f) return;
      f.remove(); if (a === 'otro') abrir(cfg); else if (a === 'man') abrirModal(cfg);
    });
  }

  /* ---------- Escáner en vivo (cámara con recuadro, como los lectores de DNI) ---------- */
  var ESTILO_VIVO = '#rd-live{position:fixed;inset:0;z-index:100001;background:#000;font-family:system-ui,sans-serif;color:#fff;overflow:hidden}' +
    '#rd-live video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}' +
    '#rd-live .gu{position:absolute;left:50%;top:34%;transform:translateX(-50%);width:min(92vw,680px);height:calc(min(92vw,680px)*.27);border:3px solid #fff;border-radius:14px;box-shadow:0 0 0 200vmax rgba(0,0,0,.62);overflow:hidden}' +
    '#rd-live .gu i{position:absolute;left:0;right:0;height:2px;background:#ff4b55;box-shadow:0 0 8px #ff4b55;animation:rdscan 1.6s ease-in-out infinite alternate}' +
    '@keyframes rdscan{from{top:6%}to{top:94%}}' +
    '#rd-live .tx{position:absolute;left:0;right:0;top:calc(34% - 64px);text-align:center;padding:0 16px;font:600 15px system-ui;text-shadow:0 1px 4px #000}' +
    '#rd-live .lec{position:absolute;left:0;right:0;top:calc(34% + min(92vw,680px)*.27 + 16px);text-align:center;padding:0 16px;font:14px system-ui;color:#e6e6e6;min-height:20px;text-shadow:0 1px 4px #000}' +
    '#rd-live .bt{position:absolute;left:0;right:0;bottom:0;display:flex;gap:8px;justify-content:center;flex-wrap:wrap;padding:14px 12px calc(16px + env(safe-area-inset-bottom));background:linear-gradient(transparent,rgba(0,0,0,.75))}' +
    '#rd-live .bt button{border:0;border-radius:999px;background:rgba(255,255,255,.18);color:#fff;padding:11px 16px;font:600 14px system-ui;backdrop-filter:blur(6px);cursor:pointer}#rd-live .bt button.on{background:#ffd23f;color:#14110f}';
  // [variante, modo de lectura, parte de la altura del recuadro que se lee (solo el centro: deja fuera bordes y rótulos de debajo)]. Probado con una matrícula real: la binarizada lee peor las matrículas grises.
  var PASADAS_VIVO = [['normal', '6', 0.62], ['invertida', '6', 0.62], ['normal', '7', 0.55], ['normal', '6', 0.78], ['invertida', '7', 0.55], ['binaria', '7', 0.62]];
  var esperar = function (ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); };

  async function abrirVivo(cfg) {
    var coches = (cfg && cfg.coches) || [], alElegir = (cfg && cfg.alElegir) || function () {};
    if (document.getElementById('rd-live')) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('este navegador no permite abrir la cámara aquí');
    var stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
    if (!document.getElementById('rd-live-css')) { var st = document.createElement('style'); st.id = 'rd-live-css'; st.textContent = ESTILO_VIVO; document.head.appendChild(st); }
    var f = document.createElement('div'); f.id = 'rd-live';
    f.innerHTML = '<video playsinline muted autoplay></video><div class="tx">Encaja la <b>matrícula</b> o el <b>bastidor</b> dentro del recuadro</div><div class="gu"><i></i></div><div class="lec" id="rd-live-lec">Cargando el lector…</div>' +
      '<div class="bt"><button type="button" data-a="x">✕ Cerrar</button><button type="button" data-a="luz" hidden>🔦 Luz</button><button type="button" data-a="otro">📷 Foto / ⌨ Escribir</button></div>';
    document.body.appendChild(f);
    var video = f.querySelector('video'), lec = f.querySelector('#rd-live-lec'), guia = f.querySelector('.gu'), activo = true, track = stream.getVideoTracks()[0];
    video.srcObject = stream; video.muted = true; try { video.play(); } catch (e) {}
    try { await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch (e) {}
    try { var caps = track.getCapabilities ? track.getCapabilities() : {}; if (caps && caps.torch) f.querySelector('[data-a=luz]').hidden = false; } catch (e) {}
    var cerrar = function () { activo = false; try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} if (f.parentNode) f.parentNode.removeChild(f); };
    var luz = false;
    f.addEventListener('click', function (e) {
      var a = e.target.dataset && e.target.dataset.a; if (!a) return;
      if (a === 'x') cerrar();
      else if (a === 'otro') { cerrar(); abrirModal(cfg); }
      else if (a === 'luz') { luz = !luz; e.target.classList.toggle('on', luz); track.applyConstraints({ advanced: [{ torch: luz }] }).catch(function () {}); }
    });
    // Recorta del vídeo justo lo que queda dentro del recuadro (el vídeo se muestra «cubriendo» la pantalla).
    var recorteGuia = function (fh) {
      var VW = video.videoWidth, VH = video.videoHeight, CW = f.clientWidth, CH = f.clientHeight, k = Math.max(CW / VW, CH / VH), ox = (VW * k - CW) / 2, oy = (VH * k - CH) / 2;
      var r = guia.getBoundingClientRect(), m = r.width * 0.02, hh = r.height * (fh || 1), top = r.top + (r.height - hh) / 2;
      var sx = Math.max(0, (r.left - m + ox) / k), sy = Math.max(0, (top + oy) / k), sw = Math.min(VW - sx, (r.width + 2 * m) / k), sh = Math.min(VH - sy, hh / k);
      var e = Math.min(2, 1200 / sw), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(sw * e)); c.height = Math.max(1, Math.round(sh * e));
      var g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(video, sx, sy, sw, sh, 0, 0, c.width, c.height);
      return c;
    };
    (async function () {
      var w; try { w = await obtenerWorker(function (s2, p) { if (/loading|initializ/.test(s2)) lec.textContent = 'Cargando el lector… ' + (p != null ? Math.round(p * 100) + ' %' : ''); }); }
      catch (er) { if (activo) { lec.textContent = '⚠️ ' + (er && er.message || er); } return; }
      var textos = [], n = 0, ultimo = null;
      while (activo) {
        if (!video.videoWidth || video.readyState < 2) { await esperar(150); continue; }
        var p = PASADAS_VIVO[n++ % PASADAS_VIVO.length], t = '';
        try { await w.setParameters({ tessedit_pageseg_mode: p[1] }); var r = await w.recognize(variante(recorteGuia(p[2]), p[0], 0)); t = ((r && r.data && r.data.text) || '').replace(/\s+/g, ' ').trim(); }
        catch (er) { await esperar(300); continue; }
        if (!activo) return;
        textos.push(t); if (textos.length > 6) textos.shift();
        lec.textContent = t ? 'Leyendo: ' + t.slice(0, 36) : 'Buscando texto…';
        var res = buscar(textos.join(' '), coches);
        if (res.seguro && (ultimo === res.seguro || res.candidatos[0].d === 0)) { lec.textContent = '✅ ' + (res.seguro.nombre || res.seguro.matricula); await esperar(350); cerrar(); alElegir(res.seguro); return; }
        if (!res.seguro && !res.candidatos.length) { var det = detectar(textos, n); if (det) { lec.textContent = '⚠️ ' + det.valor; await esperar(250); cerrar(); pintaNoStock(cfg, det); return; } }
        ultimo = res.seguro || null;
        await esperar(60);
      }
    })();
    return { cerrar: cerrar };
  }
  // Abre el escáner en vivo; si la cámara no se puede usar (permiso denegado, navegador antiguo…), se ofrece la ventana de foto / escribir.
  function abrir(cfg) { return abrirVivo(cfg).catch(function (er) { abrirModal(cfg, 'No se pudo abrir la cámara en vivo (' + (er && (er.message || er.name) || er) + '). Puedes hacer una foto o escribir la matrícula.'); }); }

  var api = { abrir: abrir, abrirVivo: abrirVivo, abrirModal: abrirModal, buscar: buscar, buscarManual: buscarManual, distancia: distancia, limpia: limpia, matriculasEnTexto: matriculasEnTexto, vinsEnTexto: vinsEnTexto, detectar: detectar, decodificaVin: decodificaVin, pintaNoStock: pintaNoStock, nucleoMatricula: nucleoMatricula, _leerArchivo: leerArchivo, _cargaImagen: cargaImagen, _variante: variante, _worker: obtenerWorker };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.RDEscaner = api;
})(typeof window !== 'undefined' ? window : globalThis);
