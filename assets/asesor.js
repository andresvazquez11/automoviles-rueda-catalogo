// Núcleo del modo asesor (portada y fichas): obtiene los datos de stock/gestión y permite cargar el Excel en este dispositivo.
// Orden de datos: 1) los cargados en este dispositivo desde el Excel (localStorage, nunca se suben); 2) los publicados CIFRADOS en /gestion.enc.json
// (se descifran con la contraseña recordada de la zona privada). Nada del precio de compra ni del margen va en claro en la web.
(function () {
  var LS = 'rd_stock_local', KEY = 'vn_clave', cache = null;
  var norm = function (t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); };
  var familia = function (d) { var t = norm(d).replace(/\b(nuevo|seat|cupra)\b/g, '').trim(); return t.split(/\s+/)[0] || ''; };
  var mediana = function (a) { a = a.slice().sort(function (x, y) { return x - y; }); var m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
  // MARGEN NETO: el del Excel (venta − compra − gastos, con IVA) → sin IVA (21/121 del margen; en REBU un margen negativo no lleva IVA) → menos la transferencia (110 €) = margen final. % sobre la venta sin IVA.
  var TRANSF = 110;
  // extra (opcional, cuando hay desglose de costes): {reacond, transf} reales; el reacondicionamiento y la transferencia se restan del margen SIN IVA.
  var margenNeto = function (venta, compra, gastos, regimen, bruto, extra) {
    if (bruto == null) { if (venta == null || compra == null) return null; bruto = venta - compra - (gastos || 0); }
    var rebu = /rebu/i.test(regimen || ''), iva = (rebu && bruto < 0) ? 0 : bruto * 21 / 121, neto = bruto - iva;
    var reac = (extra && extra.reacond) || 0, tr = extra && extra.transf != null ? extra.transf : TRANSF, fin = neto - reac - tr;
    var vn = venta ? (rebu ? venta - iva : venta / 1.21) : null;
    return { bruto: bruto, iva: iva, neto: neto, reacond: reac, transf: tr, final: fin, pct: vn ? fin / vn * 100 : null, ventaNeta: vn };
  };
  // Desglose de costes (coche / reacondicionamiento / transferencia) por bastidor: viene del bloque publicado (importar_costes.py). Se aplica también a los Excel cargados a mano.
  function aplicarCostes(d, costes) {
    if (!d || !costes || !Object.keys(costes).length) return d;
    var tocar = function (f) {
      var c = f && costes[f.bastidor]; if (!c || !(f.venta > 1000)) return;
      var coche = c.coche != null ? c.coche : f.compra, m = margenNeto(f.venta, coche, f.gastos, f.regimen, null, { reacond: c.reacond, transf: c.transf });
      f.desglose = true; f.coste_coche = c.coche; f.reacond = c.reacond; f.transf_real = c.transf; f.margen = Math.round(f.venta - coche - (f.gastos || 0));
      f.margen_sin_iva = Math.round(m.neto); f.margen_final = Math.round(m.final); f.margen_pct = m.pct != null ? Math.round(m.pct * 10) / 10 : null;
    };
    (d.stock || []).forEach(tocar); Object.keys(d.coches || {}).forEach(function (k) { tocar(d.coches[k]); });
    return d;
  }
  var eur = function (n) { return n == null ? '—' : Math.round(n).toLocaleString('es-ES', { useGrouping: true }).replace(/,/g, '.') + ' €'; };
  var num = function (t) { var d = String(t == null ? '' : t).split(',')[0].replace(/[^\d]/g, ''); return d ? parseFloat(d) : 0; };
  var b64 = function (s) { return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); };
  function local() { try { return JSON.parse(localStorage.getItem(LS) || 'null'); } catch (e) { return null; } }
  async function descifrar(clave) {
    var D = await (await fetch('/gestion.enc.json', { cache: 'no-store' })).json();
    var base = await crypto.subtle.importKey('raw', new TextEncoder().encode(clave), 'PBKDF2', false, ['deriveKey']);
    var key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(D.s), iterations: D.n, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(D.i) }, key, b64(D.c))));
  }
  // Devuelve {generado, fuente, coches, stock} o null. Si hay datos locales y publicados, gana el más reciente.
  function obtener(pw) {
    if (cache && !pw) return cache;
    cache = (async function () {
      var l = local(), r = null, g = pw; if (!g) { try { g = localStorage.getItem(KEY); } catch (e) {} }
      if (g) { try { r = await descifrar(g); r.fuente = 'publicado (cifrado)'; if (pw) { try { localStorage.setItem(KEY, pw); } catch (e) {} } } catch (e) { if (pw) throw e; try { localStorage.removeItem(KEY); } catch (x) {} } }
      if (l && (!r || (l.generado || '') >= (r.generado || ''))) { l.fuente = 'cargado en este dispositivo'; if (r && r.costes) aplicarCostes(l, r.costes); if (r && l.alertas_n == null) { l.alertas_n = r.alertas_n; l.alertas_k = r.alertas_k; } return l; }
      return r;
    })();
    return cache;
  }
  function cargarXLSX() {
    if (window.XLSX) return Promise.resolve();
    return new Promise(function (ok, ko) { var s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'; s.onload = ok; s.onerror = function () { ko(new Error('No se pudo cargar el lector de Excel (¿sin internet?)')); }; document.head.appendChild(s); });
  }
  // files: lista de File (.xlsx «Stock Inventory»); tarjetas: [{n, id, km, precio}] de los coches publicados en esta página
  var EXTRA = { color: 'Color', combustible: 'Combustible', cambio: 'Tipo de Cambio', model_vo: 'Model VO', id_ocasion: 'Id_ocasion', eurotax: 'Eurotax NatCode:', modelo_year: 'Vehículo: Modelo Year', garantia: 'Garantía', f_creacion: 'Fecha de creación', f_compra: 'Fecha de Compra', cpo: 'CPO', destacado: 'Destacado', atencion: 'Requires Attention', pub_marca: 'IsPublisedWebMarca', f_disp: 'Fecha Disponibilidad', zona: 'Dealer: Zona', pub_mf: 'Publish Motorflash Date', g_garantia: 'Gastos de garantía y certificación', g_reacond: 'Gastos totales de reacondicionamiento', g_gestoria: 'Gastos de gestoría', g_gestoria_int: 'Gastos Internos gestoría', margen_pct: 'Margen de Venta (%)' };
  function extra(g, H) { var x = {}; Object.keys(EXTRA).forEach(function (k) { if (H[EXTRA[k]] == null) return; var v = g(EXTRA[k]); if (v === null || v === undefined || v === '' || v === 'Nº de error') return; x[k] = typeof v === 'number' ? Math.round(v * 100) / 100 : v; }); return x; }
  function filaStockDe(g, H) {
    var gastos = ['Gastos de garantía y certificación', 'Gastos totales de reacondicionamiento', 'Gastos de gestoría', 'Gastos Internos gestoría'].reduce(function (s, k) { return s + (Number(g(k)) || 0); }, 0);
    return { bastidor: g('Bastidor'), matricula: g('Matrícula'), estado: g('Estado'), origen: g('Origen'), denominacion: g('Denominación Comercial') || '', id_anuncio: String(g('Id Anuncio') || ''),
      km: g('Kilometraje'), f_matric: g('Fecha de Matriculación'), tmaimg: g('TMAIMG Code'), dias: g('Días en Stock'), compra: Number(g('Precio de compra')) || 0, gastos: gastos,
      venta: Number(g('Precio de venta')) || 0, margen: g('Margen de Venta'), regimen: g('Regimen') || '', x: extra(g, H) };
  }
  async function importar(files, tarjetas) {
    await cargarXLSX();
    var stock = [], vistos = {}, generado = new Date().toISOString().slice(0, 10);
    for (var fi = 0; fi < files.length; fi++) {
      var wb = window.XLSX.read(await files[fi].arrayBuffer(), { type: 'array' });
      var rows = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: null });
      var cab = rows.findIndex(function (r) { return r && r[1] === 'Nombre Inventario VO'; });
      if (cab < 0) {
        var esVentas = rows.some(function (r) { return r && r.indexOf('Quote Name') >= 0; });
        throw new Error(esVentas ? '«' + files[fi].name + '» es un Excel de VENTAS (Entregas VO), no de stock. Cárgalo con el botón «📥 Cargar Excel de ventas».'
          : '«' + files[fi].name + '» no es un Excel de stock (Stock Inventory). Comprueba que has elegido el archivo correcto.');
      }
      var m = String((rows[2] || [])[1] || '').match(/(\d{4}-\d{2}-\d{2})/); if (m && m[1] > '0') generado = m[1];
      var H = {}; rows[cab].forEach(function (v, j) { if (v) H[v] = j; });
      rows.slice(cab + 1).forEach(function (r) {
        var g = function (k) { return r[H[k]]; };
        if (!r[1] || !g('Matrícula') || vistos[g('Bastidor')]) return;
        vistos[g('Bastidor')] = 1;
        var fs = filaStockDe(g, H); fs.denominacion = conMarca(fs.denominacion, /^c/i.test(String(g('Dealer: Código de Seat') || '')) ? 'CUPRA' : 'SEAT'); stock.push(fs);
      });
    }
    var usados = {}, pubs = {};
    tarjetas.forEach(function (t) {
      var s = t.id && stock.filter(function (x) { return x.id_anuncio === t.id; })[0];
      if (!s) { var c = stock.filter(function (x) { return !usados[x.bastidor] && x.km && Math.abs(Number(x.km) - t.km) <= 1 && x.venta && Math.abs(x.venta - t.precio) <= 1; }); if (c.length === 1) s = c[0]; }
      if (s) { usados[s.bastidor] = 1; pubs[s.bastidor] = t; }
    });
    var razones = {};
    stock.filter(function (s) { return pubs[s.bastidor] && s.compra > 1000 && s.venta > 1000; }).forEach(function (s) {
      var r = s.venta / s.compra; [familia(s.denominacion) + '|' + s.origen, '*|' + s.origen, '*|*'].forEach(function (k) { (razones[k] = razones[k] || []).push(r); });
    });
    var filas = stock.map(function (s) {
      var f = { publicado: !!pubs[s.bastidor], n: pubs[s.bastidor] ? pubs[s.bastidor].n : '', estado: s.estado, origen: s.origen, coche: s.denominacion, matricula: s.matricula, bastidor: s.bastidor, km: s.km, f_matric: s.f_matric,
        tmaimg: s.tmaimg, dias: s.dias, compra: s.compra > 1 ? s.compra : null, gastos: s.gastos, venta: s.venta > 1000 ? s.venta : null, estimado: false, base_est: '', regimen: s.regimen, id_anuncio: s.id_anuncio, ficha: pubs[s.bastidor] ? pubs[s.bastidor].href : '' };
      if (f.venta && s.compra > 1000) f.margen = Math.round(s.margen != null ? Number(s.margen) : s.venta - s.compra - s.gastos);
      else if (!f.venta && s.compra > 1000) {
        var ks = [familia(s.denominacion) + '|' + s.origen, '*|' + s.origen, '*|*'], k = ks.filter(function (x) { return (razones[x] || []).length >= 3; })[0];
        if (k) { var r = mediana(razones[k]); f.venta = Math.round(s.compra * r / 100) * 100; f.estimado = true; f.base_est = 'compra × ' + r.toFixed(3) + ' (mediana de ' + razones[k].length + ' coches parecidos)'; f.margen = Math.round(f.venta - s.compra - s.gastos); }
      }
      var mn = f.margen != null ? margenNeto(f.venta, s.compra, s.gastos, f.regimen, f.margen) : null;
      f.margen_sin_iva = mn ? Math.round(mn.neto) : null; f.margen_final = mn ? Math.round(mn.final) : null; f.margen_pct = mn && mn.pct != null ? Math.round(mn.pct * 10) / 10 : null;
      return f;
    });
    var coches = {};
    filas.forEach(function (f) { if (f.publicado) { var rec = { origen: f.origen, estado: f.estado, compra: f.compra, gastos: f.gastos, venta: f.venta, margen: f.margen, margen_sin_iva: f.margen_sin_iva, margen_final: f.margen_final, margen_pct: f.margen_pct, regimen: f.regimen, dias: f.dias, matricula: f.matricula, bastidor: f.bastidor, tmaimg: f.tmaimg, f_matric: f.f_matric, x: f.x }; coches['n' + f.n] = rec; if (f.id_anuncio) coches['a' + f.id_anuncio] = rec; } });
    var data = { generado: generado, coches: coches, stock: filas };
    try { localStorage.setItem(LS, JSON.stringify(data)); } catch (e) { throw new Error('No cabe en la memoria de este navegador.'); }
    cache = null; return data;
  }

  // ---- Excel «Entregas VO» (uno de CUPRA y uno del resto, filtrados por mes) → almacén común CIFRADO (Worker rueda-historial).
  // El navegador cifra cada archivo con la contraseña de la zona privada (AES-GCM) y lo guarda como un «lote»; solo se tratan las filas NUEVAS
  // (clave = bastidor + fecha de entrega contable). Claude y la página /historial/ leen los lotes y los descifran con la misma contraseña.
  var ALM = 'https://rueda-historial.andrescovidelpi.workers.dev';
  var CAB = { presupuesto: 'Quote Name', vendedor: 'Creado por: Nombre completo', modelo_vo: 'Inventory VO: Model VO', coche: 'Inventory VO: Denominación Comercial', combustible: 'Inventory VO: Combustible',
    cambio: 'Inventory VO: Tipo de Cambio', color: 'Inventory VO: Color', bastidor: 'Inventory VO: Bastidor', matricula: 'Inventory VO: Matrícula', id_ocasion: 'Inventory VO: Id_ocasion', km: 'Inventory VO: Kilometraje',
    f_matric: 'Inventory VO: Fecha de Matriculación', tmaimg: 'Inventory VO: TMAIMG Code', origen: 'Inventory VO: Origen', tipo_venta: 'Inventory VO: Tipo de Venta', cliente: 'Quote: Client Type VO',
    f_creacion: 'Inventory VO: Fecha de creación', f_compra: 'Inventory VO: Fecha de Compra', cpo: 'Inventory VO: CPO', garantia: 'Inventory VO: Garantía', compra: 'Inventory VO: Precio de compra',
    venta: 'Inventory VO: Precio de venta', regimen: 'Inventory VO: Regimen', f_entrega: 'Quote: Fecha de entrega', f_entrega_contable: 'Quote: Fecha de Entrega Contable', concesionario: 'Quote: Concesionario SEAT: Código de Seat' };
  var fechaISO = function (t) { var m = String(t == null ? '' : t).split(',')[0].trim().split('/'); if (m.length !== 3) return null; return ('0000' + m[2]).slice(-4) + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[0]).slice(-2); };
  var hex = function (buf) { return Array.prototype.map.call(new Uint8Array(buf), function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); };
  var unb64 = function (s) { return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); };
  function clavePriv() { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } }
  async function token(pwd) { var base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pwd), 'PBKDF2', false, ['deriveBits']); return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode('rueda-acceso'), iterations: 100000, hash: 'SHA-256' }, base, 256)); }
  async function cifrarObj(obj, pwd) {
    var salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), n = 600000;
    var base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pwd), 'PBKDF2', false, ['deriveKey']);
    var key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: salt, iterations: n, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
    var ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, new TextEncoder().encode(JSON.stringify(obj))));
    var b = function (u) { var s = ''; u.forEach(function (c) { s += String.fromCharCode(c); }); return btoa(s); };
    return { s: b(salt), i: b(iv), c: b(ct), n: n };
  }
  async function descifrarObj(D, pwd) {
    var base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pwd), 'PBKDF2', false, ['deriveKey']);
    var key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: unb64(D.s), iterations: D.n, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(D.i) }, key, unb64(D.c))));
  }
  async function almacen(metodo, ruta, cuerpo, pwd) {
    var CA = { get: function (r) { try { var o = JSON.parse(sessionStorage.getItem('rd_alm|' + r)); if (o && Date.now() - o.t < (/\/otros$/.test(r) ? 60000 : 180000)) return o.d; } catch (e) {} return null; },
          set: function (r, d) { try { sessionStorage.setItem('rd_alm|' + r, JSON.stringify({ t: Date.now(), d: d })); } catch (e) {} },
          del: function (r) { try { sessionStorage.removeItem('rd_alm|' + r.replace(/^\/lote\/([\w-]+).*$/, '/lotes/$1')); } catch (e) {} } };
    var __g = metodo === 'GET' && /^\/lotes\//.test(ruta); if (__g) { var __c = CA.get(ruta); if (__c) return __c; } if (metodo === 'PUT' || metodo === 'DELETE') CA.del(ruta);
    var r = await fetch(ALM + ruta, { method: metodo, headers: { 'X-Acceso': await token(pwd), 'Content-Type': 'application/json' }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
    if (r.status === 401) throw new Error('El almacén no acepta la contraseña de este dispositivo. Entra en /nuevos/ y márcala como «Recordar».');
    if (!r.ok) throw new Error('Almacén: error ' + r.status);
    var __d = await r.json(); if (__g) CA.set(ruta, __d); return __d;
  }
  // ---- PDF de campañas (VWFS, SEAT, CUPRA, bonificaciones…): se guardan CIFRADOS y troceados en el almacén común; Claude los descarga en el Mac (importar_campanas.py), los lee y marca «leído».
  var CHUNK = 1500000;
  var b64u8 = function (u) { var s = ''; for (var i = 0; i < u.length; i += 30000) s += String.fromCharCode.apply(null, u.subarray(i, i + 30000)); return btoa(s); };
  async function subirCampanas(files) {
    var pwd = clavePriv(); if (!pwd) throw new Error('Falta la contraseña de este dispositivo: entra en /nuevos/ y márcala como «Recordar».');
    var out = [];
    for (var i = 0; i < files.length; i++) {
      var f = files[i], nombre = f.name;
      if (!/\.pdf$/i.test(nombre)) { out.push({ nombre: nombre, ok: false, texto: 'No es un PDF.' }); continue; }
      var u = new Uint8Array(await f.arrayBuffer());
      if (String.fromCharCode(u[0], u[1], u[2], u[3]) !== '%PDF') { out.push({ nombre: nombre, ok: false, texto: 'El archivo no parece un PDF válido.' }); continue; }
      var h = hex(await crypto.subtle.digest('SHA-256', u)).slice(0, 16), n = Math.ceil(u.length / CHUNK);
      for (var k = 0; k < n; k++) await almacen('PUT', '/lote/campanas/' + h + '-' + (k + 1) + 'of' + n, await cifrarObj({ tipo: 'pdf', hash: h, parte: k + 1, de: n, b64: b64u8(u.subarray(k * CHUNK, (k + 1) * CHUNK)) }, pwd), pwd);
      var hoy = new Date().toISOString();
      await almacen('PUT', '/lote/campanas-meta/' + h, await cifrarObj({ tipo: 'pdf', nombre: nombre, hash: h, tam: u.length, partes: n, subido: hoy }, pwd), pwd);
      out.push({ nombre: nombre, ok: true, texto: (u.length / 1048576).toFixed(1).replace('.', ',') + ' MB · guardado cifrado en ' + n + ' parte(s)' });
    }
    return out;
  }
  async function estadoCampanas() {   // lista de PDF subidos y cuáles están ya leídos por Claude
    var pwd = clavePriv(); if (!pwd) return null;
    var lotes = await almacen('GET', '/lotes/campanas-meta', null, pwd), pdfs = [], est = { leidos: [], fecha: null, nota: '' };
    for (var i = 0; i < lotes.length; i++) { var d = await descifrarObj(lotes[i].d, pwd); if (d.tipo === 'pdf') pdfs.push(d); else if (d.tipo === 'estado') est = d; }
    pdfs.sort(function (a, b) { return String(b.subido).localeCompare(String(a.subido)); });
    pdfs.forEach(function (x) { x.leido = est.leidos.indexOf(x.hash) >= 0; });
    return { pdfs: pdfs, pendientes: pdfs.filter(function (x) { return !x.leido; }), fechaLectura: est.fecha, nota: est.nota || '' };
  }
  async function ventasAlmacen() {   // todas las filas de todos los lotes, sin duplicados
    var pwd = clavePriv(); if (!pwd) return [];
    var lotes = await almacen('GET', '/lotes/ventas', null, pwd), vistas = {}, out = [];
    for (var i = 0; i < lotes.length; i++) { var filas = await descifrarObj(lotes[i].d, pwd); filas.forEach(function (f) { if (!vistas[f.clave]) { vistas[f.clave] = 1; out.push(f); } }); }
    return out;
  }
  // ¿Quién pasó el coche a cartera o lo entregó? Sale del Excel de cartera (última foto de cada grupo) y de las entregas guardadas en el almacén
  var quienCache = null;
  async function quienDe(bastidor, matricula) {
    if (!quienCache) quienCache = (async function () {
      var pwd = clavePriv(), mapa = {}; if (!pwd) return mapa;
      var norm = function (z) { return String(z || '').replace(/\s+/g, '').toUpperCase(); };
      var poner = function (f, est, fecha) { [f.bastidor, f.matricula].forEach(function (z) { z = norm(z); if (z && (!mapa[z] || (est === 'cartera' && mapa[z].estado !== 'cartera'))) mapa[z] = { estado: est, vendedor: f.vendedor || '', fecha: fecha || '', cliente: f.cliente || '' }; }); };
      try { (await ventasAlmacen()).forEach(function (f) { poner(f, 'entregado', f.fecha); }); } catch (e) {}
      try {
        var lotes = await almacen('GET', '/lotes/cartera', null, pwd), best = {};
        for (var i = 0; i < lotes.length; i++) { var o = await descifrarObj(lotes[i].d, pwd); (o.filas || []).forEach(function (f) { var g = f.marca === 'CUPRA' ? 'cupra' : 'seat', b = best[g]; if (!b || String(o.fecha) > String(b.fecha)) best[g] = { fecha: o.fecha, filas: [] }; if (String(o.fecha) === String(best[g].fecha)) best[g].filas.push(f); }); }
        Object.keys(best).forEach(function (g) { best[g].filas.forEach(function (f) { var antes = mapa[norm(f.bastidor)] || mapa[norm(f.matricula)]; if (!antes || antes.estado !== 'entregado') poner(f, 'cartera', best[g].fecha); }); });
      } catch (e) {}
      return mapa;
    })();
    var m = await quienCache, norm2 = function (z) { return String(z || '').replace(/\s+/g, '').toUpperCase(); };
    return m[norm2(bastidor)] || m[norm2(matricula)] || null;
  }
  async function importarVentas(files) {
    var pwd = clavePriv(); if (!pwd) throw new Error('Primero entra una vez en /nuevos/ con la contraseña y marca «Recordar en este dispositivo».');
    await cargarXLSX();
    var existentes = {}; (await ventasAlmacen()).forEach(function (f) { existentes[f.clave] = 1; });
    var res = { nuevas: 0, leidas: 0, archivos: 0, detalle: [], entregadas: [] };
    for (var fi = 0; fi < files.length; fi++) {
      var buf = await files[fi].arrayBuffer();
      var wb = window.XLSX.read(buf, { type: 'array' });
      var rows = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: null });
      var ic = rows.findIndex(function (r) { return r && r.indexOf('Quote Name') >= 0; });
      if (ic < 0 && rows.slice(0, 8).some(function (r) { return r && /cartera/i.test(r.join(' ')); })) {   // «Cartera VO vigente» sin ninguna fila (p. ej. CUPRA sin coches pendientes): se guarda como foto vacía
        var mv = rows.slice(0, 8).map(function (r) { return (r || []).join(' '); }).join(' ').match(/(\d{4}-\d{2}-\d{2})/), fv = mv ? mv[1] : new Date().toISOString().slice(0, 10);
        var idv = 'c-' + fv + '-' + hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('|' + files[fi].name + files[fi].size))).slice(0, 12);
        await almacen('PUT', '/lote/cartera/' + idv, await cifrarObj({ fecha: fv, nombre: files[fi].name, filas: [] }, pwd), pwd);
        res.archivos++; res.detalle.push({ nombre: files[fi].name, tipo: 'cartera', fecha: fv, coches: 0, leidas: 0, nuevas: 0 });
        continue;
      }
      if (ic < 0) {
        var esStock = rows.some(function (r) { return r && r.indexOf('Nombre Inventario VO') >= 0; });
        throw new Error(esStock ? '«' + files[fi].name + '» es un Excel de STOCK, no de ventas. Cárgalo con el botón «📥 Cargar Excel de stock». No se ha guardado nada.'
          : '«' + files[fi].name + '» no es un Excel de ventas (Entregas VO). Comprueba que has elegido el archivo correcto. No se ha guardado nada.');
      }
      var pos = {}; rows[ic].forEach(function (v, j) { if (v) pos[String(v).trim()] = j; });
      if (pos[CAB.f_entrega_contable] == null) {   // «Cartera VO vigente»: coches vendidos con pedido aún NO entregados (foto del momento)
        var mf = String((rows[2] || [])[1] || '').match(/(\d{4}-\d{2}-\d{2})/), fcar = mf ? mf[1] : new Date().toISOString().slice(0, 10), filasC = [];
        rows.slice(ic + 1).forEach(function (r) {
          var g = function (k) { var j = pos[CAB[k]]; return j == null ? null : r[j]; };
          if (!g('bastidor') && !g('matricula')) return;
          var f = {}; Object.keys(CAB).forEach(function (k) { if (k !== 'f_entrega' && k !== 'f_entrega_contable') f[k] = g(k); });
          ['f_matric', 'f_creacion', 'f_compra'].forEach(function (k) { f[k] = fechaISO(f[k]); });
          ['km', 'compra', 'venta', 'garantia'].forEach(function (k) { f[k] = f[k] == null || f[k] === '' ? null : Number(f[k]); });
          f.marca = String(f.presupuesto || f.coche || '').split(' ')[0].toUpperCase(); f.coche = conMarca(f.coche, f.marca);
          f.margen = f.venta != null && f.compra != null ? Math.round((f.venta - f.compra) * 100) / 100 : null;
          f.clave = (f.bastidor || f.matricula) + '|' + fcar; filasC.push(f);
        });
        var idc = 'c-' + fcar + '-' + hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(filasC.map(function (f) { return f.clave; }).sort().join(',') + (filasC.length ? '' : '|' + files[fi].name + files[fi].size)))).slice(0, 12);
        await almacen('PUT', '/lote/cartera/' + idc, await cifrarObj({ fecha: fcar, nombre: files[fi].name, filas: filasC }, pwd), pwd);
        res.archivos++; res.detalle.push({ nombre: files[fi].name, tipo: 'cartera', fecha: fcar, coches: filasC.length, leidas: filasC.length, nuevas: 0 });
        continue;
      }
      var nuevasFilas = [], leidasArch = 0;
      rows.slice(ic + 1).forEach(function (r) {
        var g = function (k) { var j = pos[CAB[k]]; return j == null ? null : r[j]; };
        if (!g('bastidor') && !g('matricula')) return;
        var f = {}; Object.keys(CAB).forEach(function (k) { f[k] = g(k); });
        ['f_matric', 'f_creacion', 'f_compra', 'f_entrega', 'f_entrega_contable'].forEach(function (k) { f[k] = fechaISO(f[k]); });
        ['km', 'compra', 'venta', 'garantia'].forEach(function (k) { f[k] = f[k] == null || f[k] === '' ? null : Number(f[k]); });
        f.marca = String(f.presupuesto || f.coche || '').split(' ')[0].toUpperCase(); f.coche = conMarca(f.coche, f.marca);
        f.fecha = f.f_entrega_contable || f.f_entrega;
        f.margen = f.venta != null && f.compra != null ? Math.round((f.venta - f.compra) * 100) / 100 : null;
        if (f.fecha && f.f_creacion) f.dias_stock = Math.round((new Date(f.fecha) - new Date(f.f_creacion)) / 864e5);
        f.clave = (f.bastidor || f.matricula) + '|' + f.fecha;
        res.leidas++; leidasArch++; if (existentes[f.clave]) return; existentes[f.clave] = 1; nuevasFilas.push(f);
      });
      res.archivos++; res.detalle.push({ nombre: files[fi].name, leidas: leidasArch, nuevas: nuevasFilas.length });
      if (nuevasFilas.length) {
        var id = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(nuevasFilas.map(function (f) { return f.clave; }).sort().join(',')))).slice(0, 20);
        await almacen('PUT', '/lote/ventas/' + id, await cifrarObj(nuevasFilas, pwd), pwd);
        res.nuevas += nuevasFilas.length; nuevasFilas.forEach(function (f) { res.entregadas.push([String(f.matricula || f.bastidor).trim().toUpperCase(), nomCorto(f.coche), String(f.vendedor || '').trim()]); });
      }
    }
    return res;
  }

  // ---- BOTÓN ÚNICO: stock + entregas + cartera (6 archivos: SEAT y CUPRA de cada uno). Detecta tipo y marca de cada archivo, lo guarda cifrado en el
  // almacén común, apunta qué se cargó y cuándo (registro) y avisa de lo que falta o se queda sin cargar demasiados días.
  var NOM_T = { stock: 'Stock', entregas: 'Entregas VO', cartera: 'Cartera VO' }, NOM_G = { seat: 'SEAT y resto', cupra: 'CUPRA' }, UMBRAL = { stock: 2, cartera: 2, entregas: 3 };
  var hoyISO = function () { return new Date().toISOString().slice(0, 10); };
  // «León» existe en SEAT y en CUPRA: siempre con la marca delante
  function conMarca(coche, marca) { var c = String(coche || '').trim(), m = String(marca || '').trim().toUpperCase(); return (m === 'SEAT' || m === 'CUPRA') && /^(nuevo\s+)?le[oó]n\b/i.test(c) ? m + ' ' + c : c; }
  var nomCorto = function (s) { return String(s || '').trim().split(/\s+/).slice(0, 3).join(' '); };
  async function clasificar(file) {
    var wb = window.XLSX.read(await file.arrayBuffer(), { type: 'array' });
    var rows = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: null });
    var tex = rows.slice(0, 8).map(function (r) { return (r || []).join(' '); }).join(' '), fm = tex.match(/(\d{4}-\d{2}-\d{2})/), fecha = fm ? fm[1] : hoyISO();
    var cs = rows.findIndex(function (r) { return r && r[1] === 'Nombre Inventario VO'; });
    if (cs >= 0) {
      var H = {}; rows[cs].forEach(function (v, j) { if (v) H[v] = j; });
      var filas = [], vistos = {}, cod = '';
      rows.slice(cs + 1).forEach(function (r) { var g = function (k) { return r[H[k]]; }; if (!r[1] || !g('Matrícula') || vistos[g('Bastidor')]) return; vistos[g('Bastidor')] = 1; if (!cod) cod = String(g('Dealer: Código de Seat') || ''); var fs = filaStockDe(g, H); fs.denominacion = conMarca(fs.denominacion, /^c/i.test(String(g('Dealer: Código de Seat') || '')) ? 'CUPRA' : 'SEAT'); filas.push(fs); });
      return { file: file, tipo: 'stock', grupo: filas.length ? (/^c/i.test(cod) ? 'cupra' : 'seat') : null, fecha: fecha, filas: filas, coches: filas.map(function (f) { return [String(f.matricula || f.bastidor).trim().toUpperCase(), nomCorto(f.denominacion), String(f.estado || '')]; }) };
    }
    var cq = rows.findIndex(function (r) { return r && r.indexOf('Quote Name') >= 0; });
    var esEnt = cq >= 0 ? rows[cq].indexOf('Quote: Fecha de Entrega Contable') >= 0 : /entregas/i.test(tex), esCar = cq >= 0 ? !esEnt : /cartera/i.test(tex);
    if (!esEnt && !esCar) return { file: file, tipo: null };
    var cod2 = '', n = 0, lista = [];
    if (cq >= 0) { var jc = rows[cq].indexOf('Quote: Concesionario SEAT: Código de Seat'), jb = rows[cq].indexOf('Inventory VO: Bastidor'), jm = rows[cq].indexOf('Inventory VO: Matrícula'), jd = rows[cq].indexOf('Inventory VO: Denominación Comercial'), jv = rows[cq].indexOf('Creado por: Nombre completo'), jq = rows[cq].indexOf('Quote Name');
      rows.slice(cq + 1).forEach(function (r) { if (r && ((jb >= 0 && r[jb]) || (jm >= 0 && r[jm]))) { n++; if (!cod2) cod2 = String(r[jc] || ''); lista.push([String((jm >= 0 && r[jm]) || r[jb]).trim().toUpperCase(), nomCorto(conMarca(jd >= 0 ? r[jd] : '', jq >= 0 ? String(r[jq] || '').split(' ')[0] : '')), jv >= 0 ? String(r[jv] || '').trim() : '']); } }); }
    return { file: file, tipo: esEnt ? 'entregas' : 'cartera', grupo: n ? (/^c/i.test(cod2) ? 'cupra' : 'seat') : null, fecha: fecha, filas: n, coches: lista };
  }
  async function registroLeer(pwd) {
    var l = await almacen('GET', '/lotes/otros', null, pwd), out = {};
    for (var i = 0; i < l.length; i++) { if (!/^reg-/.test(l[i].id)) continue; try { var d = await descifrarObj(l[i].d, pwd); out[d.tipo + '|' + d.grupo] = d; } catch (e) {} }
    return out;
  }
  function estadoCargas(reg) {
    var out = [], hoy = new Date(hoyISO());
    ['stock', 'entregas', 'cartera'].forEach(function (t) { ['seat', 'cupra'].forEach(function (g) {
      var r = reg[t + '|' + g], dias = r ? Math.round((hoy - new Date(r.cargado.slice(0, 10))) / 864e5) : null;
      var nivel = !r ? 'falta' : dias > UMBRAL[t] ? 'aviso' : 'ok';
      out.push({ tipo: t, grupo: g, nivel: nivel, dias: dias, nombre: NOM_T[t] + ' · ' + NOM_G[g], texto: !r ? 'nunca cargado' : dias === 0 ? 'cargado hoy' : dias === 1 ? 'cargado ayer' : 'hace ' + dias + ' días' });
    }); });
    return out;
  }
  async function estadoActual() { var pwd = clavePriv(); if (!pwd) return null; return estadoCargas(await registroLeer(pwd)); }
  // ---- Avisos al cargar los Excel: qué cambió respecto a la carga anterior (una sola vez: si se vuelve a cargar el mismo Excel no hay diferencias, no se avisa)
  function diferencias(cls, reg, entregadas, prevPrecios) {
    var out = { precio_baja: [], precio_sube: [], precio_asig: [], estado_disp: [], estado_nodisp: [], estado_otro: [], stock_entra: [], stock_sale: [], cartera_entra: [], cartera_sale: [], entregas: entregadas || [], reservado_entra: [], reservado_libre: [], sinBase: [] };
    cls.forEach(function (c) {
      if ((c.tipo !== 'stock' && c.tipo !== 'cartera') || !c.coches) return;
      var prev = reg[c.tipo + '|' + c.grupo];
      if (!prev || !prev.coches) { out.sinBase.push(c.tipo + ' ' + c.grupo); return; }   // primera vez con este sistema: se guarda la foto y no se avisa (evita un aviso gigante)
      if (c.tipo === 'stock' && prevPrecios && prevPrecios[c.grupo] && c.filas) {   // cambios de precio de venta entre la carga anterior y esta
        var pp = prevPrecios[c.grupo];
        c.filas.forEach(function (f) { var k = String(f.matricula || f.bastidor).trim().toUpperCase(); if (!(k in pp)) return; var a = pp[k], b = Number(f.venta) || 0;
          if (a === b || b <= 100) return;   // 1 €, 2 €… son de relleno (el programa obliga a poner algo): es «sin precio»
          (a <= 100 ? out.precio_asig : b < a ? out.precio_baja : out.precio_sube).push([k, nomCorto(f.denominacion), a, b, f.bastidor || '']); });
      }
      var antes = {}, ahora = {}; prev.coches.forEach(function (x) { antes[x[0]] = x[1]; }); c.coches.forEach(function (x) { ahora[x[0]] = x[1]; });
      var estAntes = {}; prev.coches.forEach(function (x) { estAntes[x[0]] = x[2]; });   // estado que tenía en la carga anterior (si la foto lo trae)
      var esRes = function (e) { return /reserv/i.test(e || ''); };
      // datos básicos del coche (km, precio, bastidor, año) para el aviso: en stock el coche puede no estar publicado y no tiene ficha, así que el aviso debe decir qué es
      var fm = {}; if (c.tipo === 'stock') (c.filas || []).forEach(function (f) { fm[String(f.matricula || f.bastidor).trim().toUpperCase()] = f; });
      var enr = function (x, extra) { var f = fm[x[0]] || {}; return [x[0], x[1], x[2], f.km != null ? f.km : '', Number(f.venta) || 0, f.bastidor || '', String(f.f_matric || '').slice(-4), extra || '', f.origen || '', f.f_matric || '']; };
      c.coches.forEach(function (x) { if (!(x[0] in antes)) out[c.tipo + '_entra'].push(c.tipo === 'stock' ? enr(x) : x); });
      if (c.tipo === 'stock') c.coches.forEach(function (x) {   // «Reservado» en el estado del stock: antes de cartera; se avisa al pasar a reservado y si vuelve a quedar libre
        if (!(x[0] in antes) || estAntes[x[0]] == null) { if (esRes(x[2]) && x[0] in antes) out.reservado_entra.push(x); return; }
        if (esRes(x[2]) && !esRes(estAntes[x[0]])) out.reservado_entra.push(x);
        else if (!esRes(x[2]) && esRes(estAntes[x[0]]) && !/cartera/i.test(x[2] || '')) out.reservado_libre.push(x);
        else if (!esRes(x[2]) && !esRes(estAntes[x[0]]) && !/cartera/i.test(x[2] || '') && !/cartera/i.test(estAntes[x[0]] || '') && String(x[2]) !== String(estAntes[x[0]])) {   // cambio de estado del stock (Alta, Reacondicionamiento, Disponible…)
          var disp = function (e) { return /^disponible/i.test(e || ''); };
          (disp(x[2]) ? out.estado_disp : disp(estAntes[x[0]]) ? out.estado_nodisp : out.estado_otro).push(enr(x, estAntes[x[0]]));
        }
      });
      prev.coches.forEach(function (x) { if (!(x[0] in ahora)) out[c.tipo + '_sale'].push(x); });
    });
    // Un coche ENTREGADO en esta carga solo se avisa como «✅ Entregado»: no además como «ya no disponible», «cambia de estado», «reservado» ni «sale del stock» (era un triple aviso por cada entrega).
    // Si sale del stock o cambia de estado por cualquier otro motivo (sin entrega), sigue avisando como siempre.
    var ent = {}; (entregadas || []).forEach(function (x) { ent[x[0]] = 1; });
    ['estado_nodisp', 'estado_otro', 'estado_disp', 'reservado_entra', 'reservado_libre', 'stock_sale'].forEach(function (k) { out[k] = out[k].filter(function (x) { return !ent[x[0]]; }); });
    return out;
  }
  // Datos del coche para los avisos (push y campanita): fecha de matriculación, origen, km y precio. Aunque el móvil recorte el texto, van completos.
  function fechaCorta(v) { var t = String(v || '').trim().split(/[ ,T]/)[0], m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/); if (m) return ('0' + m[3]).slice(-2) + '/' + ('0' + m[2]).slice(-2) + '/' + m[1]; return t; }
  function datosCoche(x) {   // x = fila «enr»: [matrícula, nombre, estado, km, venta, bastidor, año, extra, origen, f_matric]
    var p = [], fm = fechaCorta(x[9]) || x[6], pe = function (n) { return Math.round(n).toLocaleString('es-ES') + ' €'; };
    if (fm) p.push('📅 matric. ' + fm);
    if (x[8]) p.push('🏷️ ' + x[8]);
    if (x[3] !== '' && x[3] != null) p.push(Number(String(x[3]).replace(/[^\d]/g, '')).toLocaleString('es-ES') + ' km');
    p.push(x[4] > 100 ? '💶 ' + pe(x[4]) : 'sin precio');
    return p.join(' · ');
  }
  function difEur(d) { return (d < 0 ? '-' : '+') + Math.abs(Math.round(d)).toLocaleString('es-ES') + ' €'; }   // diferencia con signo: -900 € / +200 €
  function textoAviso(cb) {
    var lista = function (a, conV) { var s = a.slice(0, 6).map(function (x) { return x[1] + ' ' + x[0] + (conV && x[2] ? ' (' + x[2] + ')' : ''); }).join(', '); return s + (a.length > 6 ? ' y ' + (a.length - 6) + ' más' : ''); };
    var l = [], pe = function (n) { return Math.round(n).toLocaleString('es-ES') + ' €'; };
    // 📍 ubicación del coche (si la tienes marcada): los de Vélez son los tuyos, con cartel físico que cambiar
    var ubT = function (bas, precio) { try { var u = bas && window.RDUBIC ? window.RDUBIC.get(bas) : ''; return u ? ' · 📍 ' + window.RDUBIC.etiqueta(u) + (precio && /^velez/.test(u) ? ' (cambiar cartel)' : '') : ''; } catch (e) { return ''; } };
    var listaP = function (a) { return a.slice(0, 6).map(function (x) { return x[1] + ' ' + x[0] + ' ' + pe(x[2]) + ' → ' + pe(x[3]) + ' (' + difEur(x[3] - x[2]) + ')' + ubT(x[4], true); }).join(', ') + (a.length > 6 ? ' y ' + (a.length - 6) + ' más' : ''); };
    if (cb.precio_baja.length) l.push('🔻 Bajada de precio (' + cb.precio_baja.length + '): ' + listaP(cb.precio_baja));
    if (cb.precio_sube.length) l.push('🔺 Subida de precio (' + cb.precio_sube.length + '): ' + listaP(cb.precio_sube));
    if (cb.precio_asig.length) l.push('💶 Precio puesto (' + cb.precio_asig.length + '): ' + cb.precio_asig.slice(0, 6).map(function (x) { return x[1] + ' ' + x[0] + ' ' + pe(x[3]) + ubT(x[4], true); }).join(', ') + (cb.precio_asig.length > 6 ? ' y ' + (cb.precio_asig.length - 6) + ' más' : ''));
var det = function (x) { return x[1] + ' ' + x[0] + (x[2] ? ' · ' + x[2] : '') + ' · ' + datosCoche(x); };
    var listaD = function (a, f) { return a.slice(0, 6).map(f || det).join(', ') + (a.length > 6 ? ' y ' + (a.length - 6) + ' más' : ''); };
    if (cb.stock_entra.length) l.push('📥 Ingreso en stock (' + cb.stock_entra.length + '): ' + listaD(cb.stock_entra));
    if (cb.estado_disp.length) l.push('🟢 Disponible para la venta (' + cb.estado_disp.length + '): ' + listaD(cb.estado_disp, function (x) { return x[1] + ' ' + x[0] + ' (antes: ' + x[7] + ') · ' + datosCoche(x) + ubT(x[5]); }));
    if (cb.estado_nodisp.length) l.push('⛔ Ya no disponible para la venta (' + cb.estado_nodisp.length + '): ' + listaD(cb.estado_nodisp, function (x) { return x[1] + ' ' + x[0] + ' · ahora: ' + x[2] + ' · ' + datosCoche(x); }));
    if (cb.estado_otro.length) l.push('🔄 Cambia de estado (' + cb.estado_otro.length + '): ' + listaD(cb.estado_otro, function (x) { return x[1] + ' ' + x[0] + ': ' + x[7] + ' → ' + x[2] + ' · ' + datosCoche(x); }));
    if (cb.reservado_entra.length) l.push('🟣 Reservado (' + cb.reservado_entra.length + '): ' + lista(cb.reservado_entra));
    if (cb.reservado_libre.length) l.push('🟢 Vuelve a estar libre (' + cb.reservado_libre.length + '): ' + lista(cb.reservado_libre));
    if (cb.cartera_entra.length) l.push('🤝 Pasa a cartera (' + cb.cartera_entra.length + '): ' + lista(cb.cartera_entra, 1));
    if (cb.entregas.length) l.push('✅ Entregado (' + cb.entregas.length + '): ' + lista(cb.entregas, 1));
    var entP = {}; (cb.entregas || []).forEach(function (x) { entP[x[0]] = 1; });
    var salenC = cb.cartera_sale.filter(function (x) { return !entP[x[0]]; });   // si salió de cartera porque se ha entregado, ya sale en «Entregado»
    if (salenC.length) l.push('↩️ Sale de cartera sin entregar (' + salenC.length + '): ' + lista(salenC, 1));
    if (cb.stock_sale.length) l.push('📤 Sale del stock (' + cb.stock_sale.length + '): ' + lista(cb.stock_sale));
    return l.join('\n');
  }
  // Resumen de una línea con TODAS las categorías y su número (cabe en la previsualización del móvil aunque el detalle se corte)
  function resumenAviso(cb) {
    var entP = {}; (cb.entregas || []).forEach(function (x) { entP[x[0]] = 1; });
    var salenC = (cb.cartera_sale || []).filter(function (x) { return !entP[x[0]]; });
    var orden = [['🔻', cb.precio_baja], ['🔺', cb.precio_sube], ['💶', cb.precio_asig], ['📥', cb.stock_entra], ['🟢', (cb.estado_disp || []).concat(cb.reservado_libre || [])], ['⛔', cb.estado_nodisp], ['🔄', cb.estado_otro], ['🟣', cb.reservado_entra], ['🤝', cb.cartera_entra], ['✅', cb.entregas], ['↩️', salenC], ['📤', cb.stock_sale]];
    var partes = [], total = 0;
    orden.forEach(function (o) { var n = (o[1] || []).length; if (n) { partes.push(o[0] + n); total += n; } });
    return { linea: partes.join(' '), total: total };
  }
  // Registro cifrado de novedades (lote «novedades»): cada carga de Excel añade lo que cambió, para verlo en Seguimiento aunque el aviso del móvil se pierda
  async function guardarNovedades(ev, pwd) {
    if (!ev || !ev.length) return;
    try { sessionStorage.removeItem('rd_alm|/lotes/otros'); } catch (e) {} var lotes = await almacen('GET', '/lotes/otros', null, pwd), prev = [];
    for (var i = 0; i < lotes.length; i++) if (lotes[i].id === 'novedades') { try { prev = (await descifrarObj(lotes[i].d, pwd)).eventos || []; } catch (e) {} }
    var ahora = new Date().toISOString();
    var nuevos = ev.map(function (e) { return { f: ahora, k: e.k || '', t: e.t, q: e.q || '' }; });
    await almacen('PUT', '/lote/otros/novedades', await cifrarObj({ tipo: 'novedades', eventos: nuevos.concat(prev).slice(0, 600), actualizado: ahora }, pwd), pwd);
  }
  async function avisarCambios(cb, pwd) {
    var ubT = function (bas, precio) { try { var u = bas && window.RDUBIC ? window.RDUBIC.get(bas) : ''; return u ? ' · 📍 ' + window.RDUBIC.etiqueta(u) + (precio && /^velez/.test(u) ? ' (cambiar cartel)' : '') : ''; } catch (e) { return ''; } };
    var txt = textoAviso(cb);
    if (!txt) return cb.sinBase.length ? { nombre: 'Avisos', ok: true, texto: 'Primera carga con avisos: guardada la foto de partida (' + cb.sinBase.join(', ') + '); desde la próxima carga avisará de lo que cambie.' } : { nombre: 'Avisos', ok: true, texto: 'Sin cambios respecto a la carga anterior: no se ha enviado ningún aviso.' };
    try { var ev = []; [['precio_baja', '🔻 Bajada de precio'], ['precio_sube', '🔺 Subida de precio'], ['precio_asig', '💶 Precio puesto'], ['estado_disp', '🟢 Disponible para la venta'], ['estado_nodisp', '⛔ Ya no disponible para la venta'], ['estado_otro', '🔄 Cambia de estado'], ['stock_entra', '📥 Ingreso en stock'], ['reservado_entra', '🟣 Reservado'], ['reservado_libre', '🟢 Vuelve a estar libre'], ['cartera_entra', '🤝 Pasa a cartera'], ['entregas', '✅ Entregado'], ['cartera_sale', '↩️ Sale de cartera'], ['stock_sale', '📤 Sale del stock']].forEach(function (p) { (cb[p[0]] || []).forEach(function (x) {
      var pe2 = function (n) { return Math.round(n).toLocaleString('es-ES') + ' €'; }, t = p[1] + ': ' + x[1] + ' ' + x[0], q = x[0];
      if (/^precio/.test(p[0])) t += ' · ' + (p[0] === 'precio_asig' ? '' : pe2(x[2]) + ' → ') + pe2(x[3]) + (p[0] === 'precio_asig' ? '' : ' (' + difEur(x[3] - x[2]) + ')');
      else if (/^(stock_entra|estado_)/.test(p[0])) {   // coches de stock: pueden no estar publicados → sin ficha; el enlace va al stock
        t += (x[2] ? ' · ' + x[2] : '') + (p[0] === 'estado_disp' || p[0] === 'estado_otro' ? ' (antes: ' + x[7] + ')' : '') + ' · ' + datosCoche(x);
        if (x[5]) q = 'S:' + x[5];
      } else if (/cartera|entreg/.test(p[0]) && x[2]) t += ' · ' + x[2];
      if (p[0] === 'cartera_sale' && (cb.entregas || []).some(function (y) { return y[0] === x[0]; })) return;   // ya consta como entregado
      if (/^precio/.test(p[0])) t += ubT(x[4], true); else if (/^estado_/.test(p[0])) t += ubT(x[5]);
      ev.push({ t: t, q: q, k: p[0] }); }); });
      await guardarNovedades(ev, pwd).catch(function () {});   // registro de novedades entre cargas (lo ve la página de Seguimiento en ordenador y móvil)
      var rs = resumenAviso(cb), r = await almacen('POST', '/push/aviso', { titulo: 'Rueda · ' + rs.total + ' novedad' + (rs.total === 1 ? '' : 'es'), cuerpo: (rs.linea ? rs.linea + '\n' : '') + txt, eventos: ev.slice(0, 12).map(function (e) { return e.k === 'entregas' ? { t: e.t, q: 'E:' + e.q, k: e.k } : e; }) }, pwd); return { nombre: 'Avisos', ok: true, texto: 'Aviso enviado a ' + (r.ok || 0) + ' móvil(es):\n' + txt }; }
    catch (e) { return { nombre: 'Avisos', ok: false, texto: 'No se pudo enviar el aviso (' + e.message + '). Los datos sí se han guardado.' }; }
  }
  async function cargarTodo(files, tarjetas) {
    var pwd = clavePriv(); if (!pwd) throw new Error('Primero entra una vez en /nuevos/ con la contraseña y marca «Recordar en este dispositivo».');
    await cargarXLSX();
    var cls = []; for (var i = 0; i < files.length; i++) cls.push(await clasificar(files[i]));
    var reg = {}; try { reg = await registroLeer(pwd); } catch (e) { if (/contraseña/.test(e.message)) throw e; }
    ['stock', 'entregas', 'cartera'].forEach(function (t) {   // archivos sin coches: no se puede ver su marca; se deduce
      var mios = cls.filter(function (c) { return c.tipo === t; }), conocidos = mios.filter(function (c) { return c.grupo; }).map(function (c) { return c.grupo; });
      mios.filter(function (c) { return !c.grupo; }).forEach(function (c) {
        var libres = ['cupra', 'seat'].filter(function (g) { return conocidos.indexOf(g) < 0; });
        libres.sort(function (a, b) { var x = reg[t + '|' + a], y = reg[t + '|' + b]; return (x ? x.cargado : '') < (y ? y.cargado : '') ? -1 : 1; });
        c.grupo = libres[0] || 'cupra'; c.inferido = true; conocidos.push(c.grupo);
      });
    });
    var informe = [], stockF = cls.filter(function (c) { return c.tipo === 'stock'; }), ventasF = cls.filter(function (c) { return c.tipo === 'entregas' || c.tipo === 'cartera'; });
    cls.filter(function (c) { return !c.tipo; }).forEach(function (c) { informe.push({ nombre: c.file.name, ok: false, texto: 'No reconozco este archivo (no es Stock Inventory, Entregas VO ni Cartera VO). No se ha guardado.' }); });
    // Precios de venta de la ÚLTIMA carga de stock de cada grupo, leídos ANTES de guardar esta (las cargas del mismo día se pisan): sirven para avisar de bajadas y subidas de precio
    var prevPrecios = {};
    if (stockF.length) { try {
      var lst = await almacen('GET', '/lotes/stock', null, pwd), mejor = {};
      for (var li = 0; li < lst.length; li++) { var ob = await descifrarObj(lst[li].d, pwd); if (ob && ob.grupo && (!mejor[ob.grupo] || String(ob.fecha) >= String(mejor[ob.grupo].fecha))) mejor[ob.grupo] = ob; }
      Object.keys(mejor).forEach(function (g) { prevPrecios[g] = {}; (mejor[g].filas || []).forEach(function (f) { prevPrecios[g][String(f.matricula || f.bastidor).trim().toUpperCase()] = Number(f.venta) || 0; }); });
    } catch (e) {} }
    var datosStock = null;
    if (stockF.length) {
      datosStock = await importar(stockF.map(function (c) { return c.file; }), tarjetas || []);   // para este dispositivo (fichas y portada)
      for (var k = 0; k < stockF.length; k++) { var c = stockF[k];
        await almacen('PUT', '/lote/stock/s-' + c.fecha + '-' + c.grupo, await cifrarObj({ fecha: c.fecha, nombre: c.file.name, grupo: c.grupo, filas: c.filas }, pwd), pwd);
        informe.push({ nombre: c.file.name, tipo: 'stock', grupo: c.grupo, inferido: c.inferido, ok: true, texto: c.filas.length ? c.filas.length + ' coches en stock' : 'sin coches' }); }
    }
    var det = {};
    var entregadas = [];
    if (ventasF.length) { var r = await importarVentas(ventasF.map(function (c) { return c.file; })); r.detalle.forEach(function (d) { det[d.nombre] = d; }); entregadas = r.entregadas || []; }
    ventasF.forEach(function (c) { var d = det[c.file.name] || {};
      informe.push({ nombre: c.file.name, tipo: c.tipo, grupo: c.grupo, inferido: c.inferido, ok: true,
        texto: c.tipo === 'cartera' ? (c.filas ? c.filas + ' coche(s) vendido(s) pendiente(s) de entrega' : 'sin coches pendientes de entrega') : (d.nuevas || 0) + ' venta(s) nueva(s)' + (d.leidas - d.nuevas ? ', ' + (d.leidas - d.nuevas) + ' ya estaban' : '') }); });
    try { if (window.RDUBIC) await window.RDUBIC.cargar(); } catch (e) {}   // ubicaciones (Vélez…) para los avisos
    var cambios = diferencias(cls, reg, entregadas, prevPrecios);   // ANTES de guardar el registro nuevo: se compara con la carga anterior
    for (var q = 0; q < cls.length; q++) { var z = cls[q]; if (!z.tipo) continue;
      var info = { tipo: z.tipo, grupo: z.grupo, fecha: z.fecha, cargado: new Date().toISOString(), nombre: z.file.name, filas: typeof z.filas === 'number' ? z.filas : z.filas.length };
      if (z.tipo !== 'entregas' && z.coches) info.coches = z.coches;   // foto de matrículas y modelos para comparar en la próxima carga
      await almacen('PUT', '/lote/otros/reg-' + z.tipo + '-' + z.grupo, await cifrarObj(info, pwd), pwd); reg[z.tipo + '|' + z.grupo] = info; }
    var aviso = await avisarCambios(cambios, pwd); if (aviso) informe.push(aviso);
    return { informe: informe, estado: estadoCargas(reg), datosStock: datosStock };
  }
  function borrarLocal() { try { localStorage.removeItem(LS); } catch (e) {} cache = null; }
  // Ficha de gestión de un coche. 1.º lo emparejado al cargar el Excel; si el coche se publicó DESPUÉS de esa carga (la web se actualiza sola),
  // se busca en todo el stock: por Id Anuncio y, si no coincide (p. ej. anuncios «mf…»), por km + precio, igual que hace la carga.
  function recDe(f) { return { origen: f.origen, estado: f.estado, compra: f.compra, gastos: f.gastos, venta: f.venta, margen: f.margen, margen_sin_iva: f.margen_sin_iva, margen_final: f.margen_final, margen_pct: f.margen_pct, regimen: f.regimen, dias: f.dias, matricula: f.matricula, bastidor: f.bastidor, tmaimg: f.tmaimg, f_matric: f.f_matric, x: f.x }; }
  function buscar(data, cochePag) {
    var id = (String(cochePag.url || '').match(/(\d{6,})\/?$/) || [])[1];
    var r = (id && data.coches['a' + id]) || data.coches['n' + cochePag.n] || null;
    if (r) return r;
    var st = data.stock || [], km = num(cochePag.km), pr = num(cochePag.precio);
    var s = (id && st.filter(function (x) { return String(x.id_anuncio) === id; })[0]) || null;
    if (!s) { var c = st.filter(function (x) { return x.km && km && Math.abs(Number(x.km) - km) <= 1 && x.venta && pr && Math.abs(x.venta - pr) <= 1; }); if (c.length === 1) s = c[0]; }
    return s ? recDe(s) : null;
  }
  // ---- Ubicación de cada coche (se marca a mano; guardada cifrada en el almacén común). Copia de calculadora-vn-rueda/ubicaciones.js
window.RDUBIC = (function () {
    var ALM = 'https://rueda-historial.andrescovidelpi.workers.dev', LS = 'rd_ubic', KEY = 'vn_clave';
    var LISTA = [['velez_vo', 'Vélez-Málaga VO'], ['velez_vn', 'Vélez-Málaga VN'], ['antequera', 'Antequera'], ['malaga_vo', 'Málaga VO (exposición)'], ['malaga_vn', 'Málaga VN (exposición)'], ['guadalhorce', 'Guadalhorce (taller)']];
    var mapa = {}, pwdMem = '', cargado = false, escuchas = [];
    var hex = function (buf) { return Array.prototype.map.call(new Uint8Array(buf), function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); };
    var unb64 = function (s) { return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); };
    var b64 = function (u) { var s = ''; u.forEach(function (c) { s += String.fromCharCode(c); }); return btoa(s); };
    function clave() { var g = ''; try { g = localStorage.getItem(KEY) || ''; } catch (e) {} return g || pwdMem; }
    async function token(pwd) {
      var base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pwd), 'PBKDF2', false, ['deriveBits']);
      return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode('rueda-acceso'), iterations: 100000, hash: 'SHA-256' }, base, 256));
    }
    async function cifrar(obj, pwd) {
      var salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), n = 600000;
      var base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pwd), 'PBKDF2', false, ['deriveKey']);
      var key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: salt, iterations: n, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
      var ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, new TextEncoder().encode(JSON.stringify(obj))));
      return { s: b64(salt), i: b64(iv), c: b64(ct), n: n };
    }
    async function descifrar(D, pwd) {
      var base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pwd), 'PBKDF2', false, ['deriveKey']);
      var key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: unb64(D.s), iterations: D.n, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
      return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(D.i) }, key, unb64(D.c))));
    }
    async function api(metodo, ruta, cuerpo, pwd) {
      var CA = { get: function (r) { try { var o = JSON.parse(sessionStorage.getItem('rd_alm|' + r)); if (o && Date.now() - o.t < (/\/otros$/.test(r) ? 60000 : 180000)) return o.d; } catch (e) {} return null; },
            set: function (r, d) { try { sessionStorage.setItem('rd_alm|' + r, JSON.stringify({ t: Date.now(), d: d })); } catch (e) {} },
            del: function (r) { try { sessionStorage.removeItem('rd_alm|' + r.replace(/^\/lote\/([\w-]+).*$/, '/lotes/$1')); } catch (e) {} } };
      var __g = metodo === 'GET' && /^\/lotes\//.test(ruta); if (__g) { var __c = CA.get(ruta); if (__c) return __c; } if (metodo === 'PUT' || metodo === 'DELETE') CA.del(ruta);
      var r = await fetch(ALM + ruta, { method: metodo, headers: { 'X-Acceso': await token(pwd), 'Content-Type': 'application/json' }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
      if (r.status === 401) throw new Error('El almacén no acepta la contraseña de este dispositivo.');
      if (!r.ok) throw new Error('Almacén: error ' + r.status);
      var __d = await r.json(); if (__g) CA.set(ruta, __d); return __d;
    }
    function fusion(a, b) {   // por coche gana el cambio más reciente
      var o = {}; [a, b].forEach(function (m) { Object.keys(m || {}).forEach(function (k) { if (!o[k] || String(m[k].t) > String(o[k].t)) o[k] = m[k]; }); }); return o;
    }
    function guardarLocal() { try { localStorage.setItem(LS, JSON.stringify(mapa)); } catch (e) {} }
    function leerLocal() { try { return JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (e) { return {}; } }
    async function remoto(pwd) {
      try { sessionStorage.removeItem('rd_alm|/lotes/otros'); } catch (e) {} 
      var lotes = await api('GET', '/lotes/otros', null, pwd), l = lotes.filter(function (x) { return x.id === 'ubicaciones'; })[0];
      if (!l) return {};
      var d = await descifrar(l.d, pwd); return d && d.mapa ? d.mapa : {};
    }
    function avisar() { escuchas.forEach(function (f) { try { f(); } catch (e) {} }); }
    async function cargar() {
      mapa = leerLocal();
      var pwd = clave();
      if (pwd) { try { mapa = fusion(mapa, await remoto(pwd)); guardarLocal(); } catch (e) { /* sin red o sin acceso: se usa lo guardado en este navegador */ } }
      cargado = true; avisar(); return mapa;
    }
    function etiqueta(u) { var x = LISTA.filter(function (l) { return l[0] === u; })[0]; return x ? x[1] : ''; }
    function get(b) { var u = (mapa[b] && mapa[b].u) || ''; return u === 'velez' ? 'velez_vo' : u === 'malaga' ? 'malaga_vo' : u; }   // valores antiguos: Vélez → VO, Málaga → VO
    async function poner(b, u) {
      if (!b) return;
      mapa[b] = { u: u || '', t: new Date().toISOString() }; guardarLocal(); avisar();
      var pwd = clave(); if (!pwd) { try { pwd = window.prompt('Contraseña de la zona privada (para guardar la ubicación en el almacén común)') || ''; } catch (e) {} pwdMem = pwd; }
      if (!pwd) throw new Error('Guardado solo en este navegador (falta la contraseña).');
      var r = await remoto(pwd).catch(function () { return {}; });
      mapa = fusion(mapa, r); guardarLocal();
      await api('PUT', '/lote/otros/ubicaciones', await cifrar({ tipo: 'ubicaciones', mapa: mapa, actualizado: new Date().toISOString() }, pwd), pwd);
    }
    function chip(b) { var u = get(b); return u ? '<span class="rd-ubic rd-ubic-' + u + '">📍 ' + etiqueta(u) + '</span>' : ''; }
    function select(b, extra) {
      var u = get(b);
      return '<select class="rd-ubic-sel" data-b="' + String(b).replace(/"/g, '') + '"' + (extra || '') + '><option value="">— sin asignar —</option>' + LISTA.map(function (l) { return '<option value="' + l[0] + '"' + (u === l[0] ? ' selected' : '') + '>' + l[1] + '</option>'; }).join('') + '</select>';
    }
    function csv(filas) {   // filas: [{bastidor, matricula, coche, estado}]
      var q = function (t) { return '"' + String(t == null ? '' : t).replace(/"/g, '""') + '"'; };
      return '﻿bastidor;matricula;coche;estado;ubicacion;cambiada\n' + filas.map(function (f) { var m = mapa[f.bastidor] || {}; return [f.bastidor, f.matricula, f.coche, f.estado, etiqueta(m.u || ''), m.t ? m.t.slice(0, 10) : ''].map(q).join(';'); }).join('\n');
    }
    return { esVelez: function (u) { return /^velez/.test(u || ''); }, LISTA: LISTA, cargar: cargar, get: get, poner: poner, chip: chip, select: select, etiqueta: etiqueta, csv: csv, alCambiar: function (f) { escuchas.push(f); }, mapa: function () { return mapa; }, cargado: function () { return cargado; } };
  })();
  
  window.RD_ASESOR = { cargarTodo: cargarTodo, estadoActual: estadoActual, importarVentas: importarVentas, ventasAlmacen: ventasAlmacen, quienDe: quienDe, conMarca: conMarca, obtener: obtener, importar: importar, local: local, borrarLocal: borrarLocal, familia: familia, buscar: buscar, eur: eur, num: num, subirCampanas: subirCampanas, estadoCampanas: estadoCampanas, margenNeto: margenNeto, TRANSF: TRANSF };
})();

// ---- 👁 Visitas (solo modo asesor) con los datos de GoatCounter, leídos a través del almacén (/gc/…, protegido con la contraseña de la zona privada).
// · Acciones de los visitantes (clic en WhatsApp, teléfono o correo) se cuentan como eventos de GoatCounter.
// · Con el modo asesor activado en un dispositivo se pone «skipgc»: GoatCounter no cuenta ninguna página de ese dispositivo (móvil, ordenador del trabajo, personal…); sin modo asesor (como cliente) sí cuenta.
(function () {
  var ALM = 'https://rueda-historial.andrescovidelpi.workers.dev', KEY = 'vn_clave', CK = 'rd_vis_v1';
  var esc = function (t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var esAs = function () { try { return localStorage.getItem('rd_asesor') === '1'; } catch (e) { return false; } };
  // Visitas del asesor: con el modo asesor activado en este dispositivo, GoatCounter NO cuenta (clave «skipgc»); al desactivar el modo asesor (entrar como cliente) vuelve a contar.
  var sincSkip = function () { try { if (esAs()) { localStorage.setItem('skipgc', 't'); localStorage.setItem('rd_skipgc_auto', '1'); } else if (localStorage.getItem('rd_skipgc_auto') === '1') { localStorage.removeItem('skipgc'); localStorage.removeItem('rd_skipgc_auto'); } } catch (e) {} };
  sincSkip();   // ya, antes de que GoatCounter cuente esta página
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest && e.target.closest('a[href]'); if (!a) return;
    var h = a.getAttribute('href') || '', ev = /^https?:\/\/(wa\.me|api\.whatsapp\.com)\//i.test(h) ? 'whatsapp' : /^tel:/i.test(h) ? 'llamada' : /^mailto:/i.test(h) ? 'correo' : '';
    if (ev && window.goatcounter && window.goatcounter.count) { try { window.goatcounter.count({ path: 'accion/' + ev, title: 'Clic: ' + ev, event: true }); } catch (x) {} }
  }, true);

  var dia = function (d) { return d.toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' }); };
  var ultimos = function (n) { var o = []; for (var i = n - 1; i >= 0; i--) o.push(dia(new Date(Date.now() - i * 864e5))); return o; };
  var suma = function (p, dias) { var s = 0; dias.forEach(function (k) { s += (p.d && p.d[k]) || 0; }); return s; };
  var clave = function () { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } };
  var hex = function (b) { return Array.prototype.map.call(new Uint8Array(b), function (x) { return x.toString(16).padStart(2, '0'); }).join(''); };
  async function token(pwd) { var base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pwd), 'PBKDF2', false, ['deriveBits']); return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode('rueda-acceso'), iterations: 100000, hash: 'SHA-256' }, base, 256)); }
  async function pedir(ruta) {
    var p = clave(); if (!p) throw new Error('Falta la contraseña de la zona privada en este dispositivo (entra una vez en /nuevos/ y marca «Recordar»).');
    var r = await fetch(ALM + ruta, { headers: { 'X-Acceso': await token(p) } });
    if (r.status === 401) throw new Error('El almacén no acepta la contraseña de este dispositivo.');
    if (!r.ok) throw new Error('Visitas: error ' + r.status); return r.json();
  }
  var rango = function () { var d = ultimos(30); return 'start=' + d[0] + 'T00:00:00Z&end=' + d[29] + 'T23:59:59Z'; };
  async function cargar(forzar) {
    if (!forzar) { try { var c = JSON.parse(sessionStorage.getItem(CK) || 'null'); if (c && Date.now() - c.t < 300000) return c.j; } catch (e) {} }
    var j = await pedir('/gc/resumen?' + rango()); try { sessionStorage.setItem(CK, JSON.stringify({ t: Date.now(), j: j })); } catch (e) {} return j;
  }
  var rutaActual = function () { var p = decodeURIComponent(location.pathname).replace('/motor/', '/coches/').replace(/index\.html$/, ''); return p || '/'; };
  var esFicha = function () { return /\/(coches|motor)\/[^/]+\.html$/.test(location.pathname); };
  var buscarPag = function (J, ruta) { return (J.paginas || []).filter(function (x) { return x.p === ruta || x.p === ruta.replace(/\/$/, '') || x.p === ruta + 'index.html'; })[0]; };
  var nombreRef = function (r) { var n = r.name || ''; if (!n) return 'Directo o sin origen (WhatsApp, apps, marcadores…)'; if (/^automovilesruedaocasion\.com/i.test(n)) return '🏠 Dentro de la web' + (n.replace(/^automovilesruedaocasion\.com/i, '') ? ': ' + n.replace(/^automovilesruedaocasion\.com/i, '') : ' (portada)'); if (r.ref_scheme === 'g') return '🔎 ' + n; return n; };
  // Agrupa la procedencia: buscadores, redes sociales, WhatsApp, asistentes de IA, campañas (enlaces con utm_source), otras webs y directo; la navegación interna (tú mismo moviéndote por la web) se aparta.
  var GRP = [['dir', '🔗 Directo o sin origen', 'Enlaces abiertos desde apps (WhatsApp, Instagram…), dirección escrita, marcadores, QR'], ['bus', '🔎 Buscadores', 'Google, Bing, Yahoo…'], ['red', '📱 Redes sociales', 'Facebook, Instagram, TikTok…'], ['wha', '💬 WhatsApp', 'Mensajes y estados con enlace a la web'], ['ia', '🤖 Asistentes de IA', 'ChatGPT, Gemini, Perplexity…'], ['cam', '📣 Campañas y enlaces etiquetados', 'Anuncios o enlaces con ?utm_source=…'], ['otr', '🌐 Otras webs', 'Páginas que enlazan a la tuya']];
  var grupoRef = function (r) { var n = String(r.name || '').toLowerCase();
    if (!n) return 'dir'; if (/^automovilesruedaocasion\.com/.test(n)) return 'int';
    if (/google|bing|yahoo|duckduckgo|ecosia|brave\.com|yandex|qwant|baidu|startpage/.test(n)) return 'bus';
    if (/wa\.me|whatsapp|(^|\.)wl\.co$/.test(n)) return 'wha';
    if (/chatgpt|openai|perplexity|gemini|copilot|claude\.ai|bard/.test(n)) return 'ia';
    if (/facebook|instagram|tiktok|twitter|^t\.co$|(^|\.)x\.com|linkedin|youtube|pinterest|threads|reddit/.test(n)) return 'red';
    if (r.ref_scheme === 'c') return 'cam'; return 'otr'; };
  var limpiaRef = function (n) { return String(n || '').replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/^(l|lm|m)\.facebook\.com/, 'facebook.com'); };
  function htmlFuentes(refs, fila) {
    var g = {}, interna = 0, ext = 0; GRP.forEach(function (x) { g[x[0]] = { n: 0, items: [] }; });
    (refs || []).forEach(function (r) { var k = grupoRef(r); if (k === 'int') { interna += r.count; return; } g[k].n += r.count; ext += r.count; g[k].items.push({ t: r.name ? limpiaRef(r.name) : 'Sin origen', c: r.count }); });
    if (!ext) return '<div class="sub">Sin datos de procedencia en este periodo.</div>';
    var h = '<div class="sub">' + ext + ' visitas llegan de fuera · ' + interna + ' son navegación interna por tu propia web (no cuentan).</div>';
    GRP.slice().sort(function (a, b) { return g[b[0]].n - g[a[0]].n; }).forEach(function (x) {
      var o = g[x[0]]; if (!o.n) return; var pc = Math.round(o.n / ext * 100);
      // Total del grupo (en negrita, con etiqueta «total») y, debajo, su desglose en gris y con «↳» para que no se confunda con otra categoría.
      h += fila('<b>' + esc(x[1]) + '</b> <span class="sub">· ' + pc + ' %</span><div class="sub">' + esc(x[2]) + '</div>', '<span style="white-space:nowrap;background:#14110f;color:#fff;border-radius:10px;padding:2px 9px;font-weight:700">' + o.n + ' en total</span>', 1);
      if (x[0] !== 'dir') { var its = o.items.sort(function (a, b) { return b.c - a.c; }), mostr = its.slice(0, 5), resto = o.n - mostr.reduce(function (t, it) { return t + it.c; }, 0);
        h += fila('<span style="padding-left:16px;color:#777;font-size:12px">Desglose de esos ' + o.n + ':</span>', '', 1);
        mostr.forEach(function (it) { h += fila('<span style="padding-left:16px;color:#666">↳ ' + esc(it.t) + '</span>', '<span style="color:#666;font-weight:400;white-space:nowrap">' + it.c + '</span>', 1); });
        if (resto > 0) h += fila('<span style="padding-left:16px;color:#666">↳ otros orígenes</span>', '<span style="color:#666;font-weight:400">' + resto + '</span>', 1); }
    });
    return h;
  }
  var limpiaTitulo = function (t, p) { t = String(t || '').replace(/\s+de ocasi[óo]n\b.*$/i, '').replace(/\s*[—|·-]\s*Autom[óo]viles Rueda.*$/i, '').trim(); if (p === '/') return '🏠 Portada'; return t || p; };

  var ICO_OJO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>', ICO_CAM = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l1.6-2.4h6.8L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.6"/></svg>';
  var iniciado = false, J = null, pill = null;
  function css() {
    var s = document.createElement('style');
    s.textContent = 'html:not(.rd-asesor) #rd-vis,html:not(.rd-asesor) #rd-vis-p,html:not(.rd-asesor) #rd-scan{display:none!important}' +
      'html.rd-asesor .rd-whatsapp-float,html.rd-asesor #rd-wa-popup{display:none!important}' +
      '#rd-scan{position:fixed;right:18px;bottom:20px;z-index:9000;width:46px;height:46px;border-radius:50%;background:#c8232b;color:#fff;border:0;font-size:21px;line-height:1;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;padding:0}' +
      '@media(max-width:640px){body.rd-has-sticky #rd-scan{bottom:78px}}' +
      '#rd-vis{position:fixed;left:10px;bottom:92px;z-index:9000;background:#14110f;color:#fff;border:0;border-radius:999px;padding:9px 14px;font:600 13px/1.2 system-ui,sans-serif;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.35);display:flex;gap:6px;align-items:center}#rd-vis small{font-weight:500;opacity:.8}' +
      '#rd-vis-p{position:fixed;inset:0;z-index:99999;background:rgba(20,17,15,.55);display:flex;align-items:flex-end;justify-content:center;overflow:auto}#rd-vis-p .v{background:#fff;color:#14110f;width:100%;max-width:640px;max-height:92vh;overflow:auto;border-radius:18px 18px 0 0;padding:16px;font:14px/1.45 system-ui,sans-serif}' +
      '@media(min-width:700px){#rd-vis-p{align-items:center}#rd-vis-p .v{border-radius:18px}}' +
      '#rd-vis-p h3{margin:0;font:700 18px system-ui}#rd-vis-p .cab{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px}#rd-vis-p .x{border:0;background:#eee;border-radius:10px;padding:6px 12px;font:600 14px system-ui;cursor:pointer}' +
      '#rd-vis-p .tabs{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0}#rd-vis-p .tabs button{border:1.5px solid #ddd;background:#fff;border-radius:999px;padding:6px 12px;font:600 13px system-ui;cursor:pointer}#rd-vis-p .tabs button.on{background:#14110f;color:#fff;border-color:#14110f}#rd-vis-p .tabs select{border:1.5px solid #ddd;background:#fff;border-radius:999px;padding:6px 10px;font:600 13px system-ui;cursor:pointer;color:#14110f}#rd-vis-p .tabs select.on{background:#14110f;color:#fff;border-color:#14110f}' +
      '#rd-vis-p .grande{font:700 34px system-ui;margin:4px 0}#rd-vis-p .sub{color:#777;font-size:12.5px}#rd-vis-p h4{margin:16px 0 6px;font:700 13px system-ui;text-transform:uppercase;letter-spacing:.5px;color:#55524c}' +
      '#rd-vis-p .bars{display:flex;align-items:flex-end;gap:2px;height:70px}#rd-vis-p .bars i{flex:1;background:#c8232b;border-radius:3px 3px 0 0;min-height:2px;opacity:.85}#rd-vis-p .bars i.h{background:#1d5f8a}' +
      '#rd-vis-p .fila{display:flex;justify-content:space-between;gap:10px;border-top:1px dashed #e6e3dc;padding:5px 0}#rd-vis-p .fila a{color:#14110f;text-decoration:none;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#rd-vis-p .fila b{white-space:nowrap}' +
      '#rd-vis-print{display:none}@media print{@page{size:A4;margin:13mm}html.rd-vis-imp body>*:not(#rd-vis-print){display:none!important}html.rd-vis-imp body{background:#fff!important}#rd-vis-print{display:block!important;color:#14110f;font:12px/1.4 system-ui,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
      '#rd-vis-print h1{font:700 22px system-ui;margin:0 0 2px}#rd-vis-print .pr-sub{color:#666;margin:0 0 10px}#rd-vis-print .pr-gr{font:700 34px system-ui;margin:4px 0}#rd-vis-print h2{font:700 12px system-ui;text-transform:uppercase;letter-spacing:.5px;color:#55524c;margin:14px 0 4px;border-bottom:1.5px solid #c8232b;padding-bottom:2px}' +
      '#rd-vis-print .pr-f{display:flex;justify-content:space-between;gap:10px;border-bottom:1px dashed #ccc;padding:2px 0;break-inside:avoid}#rd-vis-print .pr-f span{flex:1;min-width:0}#rd-vis-print .pr-bars{display:flex;align-items:flex-end;gap:2px;height:60px}#rd-vis-print .pr-bars i{flex:1;background:#c8232b;min-height:2px}#rd-vis-print .pr-bars i.h{background:#1d5f8a}#rd-vis-print .pr-p{color:#777;font-size:10.5px;margin-top:12px}}' +
      '#rd-vis-p .btn{border:0;background:#e9e6df;border-radius:10px;padding:8px 12px;font:600 13px system-ui;cursor:pointer}#rd-vis-p .err{color:#c8232b}';
    document.head.appendChild(s);
  }
  function texto(J) {
    var hoy = ultimos(1), s7 = ultimos(7), s30 = ultimos(30), ps = J.paginas || [];
    if (esFicha()) { var f = buscarPag(J, rutaActual()) || { d: {} }; return ICO_OJO + '<span>Visitas</span><b>' + suma(f, hoy) + '</b><small> hoy · ' + suma(f, s7) + ' en 7 d · ' + suma(f, s30) + ' en 30 d</small>'; }
    var tot = function (dias) { return ps.reduce(function (a, p) { return a + suma(p, dias); }, 0); };
    return ICO_OJO + '<span>Visitas</span><b>' + tot(hoy) + '</b><small> hoy · ' + tot(s7) + ' en 7 d</small>';
  }
  async function pintaPill() {
    if (!pill) return;
    try { J = await cargar(); pill.innerHTML = texto(J); pill.title = pill.textContent.replace(/\s+/g, ' ').trim(); } catch (e) { pill.innerHTML = ICO_OJO + '<span>Visitas</span>'; pill.title = e.message; }
  }
  var periodo = '7';
  function panel() {
    var p = document.getElementById('rd-vis-p'); if (p) p.remove();
    p = document.createElement('div'); p.id = 'rd-vis-p'; p.innerHTML = '<div class="v"><div class="cab"><h3>Visitas · web de coches</h3><button class="x" type="button">✕ Cerrar</button></div><div id="rd-vis-c">Cargando…</div></div>';
    document.body.appendChild(p);
    p.addEventListener('click', function (e) { if (e.target === p || (e.target.classList && e.target.classList.contains('x'))) p.remove(); });
    cargar(true).then(function (j) { J = j; pintaPanel(); pintaPill(); }).catch(function (e) { document.getElementById('rd-vis-c').innerHTML = '<p class="err">' + esc(e.message) + '</p>'; });
  }
  var MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  var cap = function (s) { return s.charAt(0).toUpperCase() + s.slice(1); };
  var esMes = function (per) { return /^m:\d{4}-\d{2}$/.test(per); };
  // Días de un periodo: hoy, ayer, 7, 30 o un mes natural entero («m:2026-11»; el mes en curso, hasta hoy).
  var diasPer = function (per) {
    if (esMes(per)) { var y = +per.slice(2, 6), m = +per.slice(7, 9), n = new Date(Date.UTC(y, m, 0)).getUTCDate(), hk = ultimos(1)[0], o = [];
      for (var i = 1; i <= n; i++) { var k = per.slice(2) + '-' + (i < 10 ? '0' : '') + i; if (k <= hk) o.push(k); } return o; }
    return { hoy: ultimos(1), ayer: [ultimos(2)[0]], '7': ultimos(7), '30': ultimos(30) }[per];
  };
  var rangoDias = function (d) { return 'start=' + d[0] + 'T00:00:00Z&end=' + d[d.length - 1] + 'T23:59:59Z'; };
  var nomPerL = function (per) { return esMes(per) ? MESES[+per.slice(7, 9) - 1] + ' de ' + per.slice(2, 6) : { hoy: 'hoy', ayer: 'ayer', '7': 'los últimos 7 días', '30': 'los últimos 30 días' }[per]; };
  var nomPer = function (per) { return cap(nomPerL(per)); };
  var CACHE = {};   // datos de los periodos distintos de «30 días» (que ya viene en J), 5 minutos
  async function datosPer(per, forzar) {
    if (per === '30' && J && !forzar) return J;
    var c = CACHE[per]; if (!forzar && c && Date.now() - c.t < 300000) return c.j;
    var j = await pedir('/gc/resumen?' + rangoDias(diasPer(per))); CACHE[per] = { t: Date.now(), j: j }; return j;
  }
  var NOMEV = { 'accion/whatsapp': '💬 Clic en WhatsApp', 'accion/llamada': '📞 Clic en teléfono', 'accion/correo': '✉️ Clic en correo',
    'fin-menos-al-mes': '💶 Financiación · «Pagar menos al mes»', 'fin-sin-cuota-final': '💶 Financiación · «Sin cuota final»', 'fin-mas-entrada': '💶 Financiación · «Con más entrada»', 'fin-whatsapp': '💶 Financiación · «Escríbeme por WhatsApp»' };
  var nomEv = function (e) { var tt = String(e.t || ''), pr = String(e.p).replace(/[-_\/]+/g, ' ').trim(); return NOMEV[e.p] || (!tt || /</.test(tt) ? pr.charAt(0).toUpperCase() + pr.slice(1) : tt); };
  var NOTA_FIN = 'Los botones de «💶 Financiación» son los de cada ficha (pagar menos al mes, sin cuota final, con más entrada, escríbeme por WhatsApp): cada clic abre WhatsApp con el mensaje ya escrito, así que también suman en «Clic en WhatsApp».';
  function cabPer() {
    var ms = [], hk = ultimos(1)[0], y = +hk.slice(0, 4), m = +hk.slice(5, 7);
    for (var i = 0; i < 12; i++) { ms.push(y + '-' + (m < 10 ? '0' : '') + m); m--; if (m < 1) { m = 12; y--; } }
    return '<div class="tabs">' + [['hoy', 'Hoy'], ['ayer', 'Ayer'], ['7', '7 días'], ['30', '30 días']].map(function (t) { return '<button type="button" data-per="' + t[0] + '"' + (periodo === t[0] ? ' class="on"' : '') + '>' + t[1] + '</button>'; }).join('') +
      '<select data-mes="1"' + (esMes(periodo) ? ' class="on"' : '') + '><option value="">📅 Un mes…</option>' + ms.map(function (k) { return '<option value="m:' + k + '"' + (periodo === 'm:' + k ? ' selected' : '') + '>' + cap(nomPerL('m:' + k)) + (k === hk.slice(0, 7) ? ' (hasta hoy)' : '') + '</option>'; }).join('') + '</select></div>';
  }
  function pintaPanel() {
    var c = document.getElementById('rd-vis-c'); if (!c || !J) return;
    c.onclick = function (e) {
      var b = e.target.closest && e.target.closest('button'); if (!b) return;
      if (b.dataset.per) { periodo = b.dataset.per; pintaPanel(); }
      else if (b.dataset.act) { CACHE = {}; cargar(true).then(function (j) { J = j; pintaPanel(); pintaPill(); }); }
      else if (b.dataset.pdf) { b.disabled = true; b.textContent = 'Preparando…'; informe().then(function () { b.disabled = false; b.textContent = '📄 Informe PDF'; }, function (er) { b.disabled = false; b.textContent = '📄 Informe PDF'; alert(er.message); }); }
      else if (b.dataset.csv) { descargarCsv(); }
      else if (b.dataset.ref) {
        var box = document.getElementById('rd-vis-r'), dd2 = diasPer(periodo), fp = function (x, y, cab) { return '<div class="fila"' + (cab ? ' style="align-items:flex-start"' : '') + '><span>' + x + '</span>' + (cab ? y : '<b>' + y + '</b>') + '</div>'; }, pintaR = function (r) { box.innerHTML = htmlFuentes(r.refs || [], fp); }, errR = function (er) { box.innerHTML = '<p class="err">' + esc(er.message) + '</p>'; };
        box.textContent = 'Cargando (unos segundos)…';
        if (b.dataset.ref === 'web') pedir('/gc/fuentes?' + rangoDias(dd2)).then(pintaR).catch(errR);
        else { var DD = periodo === '30' ? J : ((CACHE[periodo] || {}).j || J), pg = buscarPag(DD, rutaActual()) || buscarPag(J, rutaActual()); if (!pg) { box.innerHTML = '<div class="sub">Esta página aún no tiene visitas registradas.</div>'; return; } pedir('/gc/refs/' + pg.i + '?' + rangoDias(dd2)).then(pintaR).catch(errR); }
      }
    };
    c.onchange = function (e) { var s = e.target; if (s && s.dataset && s.dataset.mes && s.value) { periodo = s.value; pintaPanel(); } };
    var D = periodo === '30' ? J : (CACHE[periodo] && Date.now() - CACHE[periodo].t < 300000 ? CACHE[periodo].j : null);
    if (!D) {
      c.innerHTML = cabPer() + '<div class="sub" style="margin-top:14px">Cargando ' + esc(nomPerL(periodo)) + '… (unos segundos)</div>';
      var pe = periodo; datosPer(pe).then(function () { if (periodo === pe) pintaPanel(); }).catch(function (er) { if (periodo === pe) c.innerHTML = cabPer() + '<p class="err">' + esc(er.message) + '</p>'; });
      return;
    }
    var ps = D.paginas || [], dd = diasPer(periodo), nomP = nomPerL(periodo), mes = esMes(periodo);
    var tot = ps.reduce(function (a, p) { return a + suma(p, dd); }, 0);
    var gDias = mes ? dd : ultimos(30), gPs = mes ? ps : (J.paginas || []);
    var porDia = gDias.map(function (k) { return { k: k, n: gPs.reduce(function (a, p) { return a + ((p.d && p.d[k]) || 0); }, 0) }; });
    var mx = Math.max.apply(null, porDia.map(function (x) { return x.n; }).concat([1]));
    var horas = new Array(24).fill(0); ps.forEach(function (p) { (p.h || []).forEach(function (n, i) { horas[i] += n; }); });
    var mh = Math.max.apply(null, horas.concat([1]));
    var top = ps.map(function (p) { return { p: p, n: suma(p, dd) }; }).filter(function (x) { return x.n > 0; }).sort(function (a, b) { return b.n - a.n; });
    var portada = top.filter(function (x) { return x.p.p === '/' || /^\/(alejandro|eva)\/?$/.test(x.p.p); }).reduce(function (a, x) { return a + x.n; }, 0);
    var fichas = top.filter(function (x) { return /\/coches\//.test(x.p.p); }).reduce(function (a, x) { return a + x.n; }, 0);
    var otras = tot - portada - fichas;
    var NOM = Object.assign({}, NOMEV), evs = {}; Object.keys(NOMEV).slice(0, 3).forEach(function (k) { evs[k] = 0; });
    (D.eventos || []).forEach(function (e) { if (!NOM[e.p]) NOM[e.p] = '🖱️ ' + nomEv(e); evs[e.p] = (evs[e.p] || 0) + e.c; });
    var evH = Object.keys(evs).sort(function (a, b) { return evs[b] - evs[a]; }).slice(0, 12).map(function (k) { return '<div class="fila"><span>' + esc(NOM[k]) + '</span><b>' + evs[k] + '</b></div>'; }).join('');
    var h = cabPer() +
      '<div class="grande">' + tot + ' <span class="sub">visitas a páginas · ' + esc(nomP) + '</span></div><div class="sub">No incluye las visitas de los dispositivos en modo asesor (desde que se activó este filtro) ni las del club de natación. Todo lo de abajo corresponde al periodo elegido arriba.</div>' +
      '<h4>' + (mes ? 'Por día (' + esc(nomP) + ')' : 'Últimos 30 días (por día)') + '</h4><div class="bars">' + porDia.map(function (x) { return '<i title="' + esc(x.k.split('-').reverse().join('/')) + ': ' + x.n + '" style="height:' + Math.max(3, Math.round(x.n / mx * 100)) + '%"></i>'; }).join('') + '</div>' +
      '<h4>Qué miran (' + esc(nomP) + ')</h4><div class="fila"><span>🏠 Portada / listado</span><b>' + portada + '</b></div><div class="fila"><span>🚗 Fichas de coches</span><b>' + fichas + '</b></div><div class="fila"><span>📄 Otras páginas</span><b>' + Math.max(0, otras) + '</b></div>' +
      '<h4>Páginas y coches más vistos (' + esc(nomP) + ')</h4>' + (top.length ? top.slice(0, 15).map(function (x) { return '<div class="fila"><a href="' + esc(x.p.p) + '">' + esc(limpiaTitulo(x.p.t, x.p.p)) + '</a><b>' + x.n + '</b></div>'; }).join('') : '<div class="sub">Sin visitas en este periodo.</div>') +
      '<h4>Acciones de los visitantes (' + esc(nomP) + ')</h4>' + evH + '<div class="sub">' + esc(NOTA_FIN) + '</div>' +
      '<h4>Horas con más visitas (' + esc(nomP) + ')</h4><div class="bars">' + horas.map(function (n, i) { return '<i class="h" title="' + i + ':00 · ' + n + '" style="height:' + Math.max(3, Math.round(n / mh * 100)) + '%"></i>'; }).join('') + '</div><div class="sub">0 h ← → 23 h (hora de España)</div>' +
      '<h4>De dónde llegan (' + esc(nomP) + ')</h4><div id="rd-vis-r"><button class="btn" type="button" data-ref="web">🌐 De dónde llegan a toda la web</button>' + (esFicha() ? ' <button class="btn" type="button" data-ref="pag">Solo a esta ficha</button>' : '') + '</div>' +
      '<p style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn" type="button" data-act="1">🔄 Actualizar</button><button class="btn" type="button" data-pdf="1">📄 Informe PDF</button><button class="btn" type="button" data-csv="1">⬇️ Excel (CSV)</button></p><div class="sub">El PDF sale por el cuadro de imprimir: elige «Guardar como PDF» (en el móvil: Compartir → Guardar en Archivos). Lleva el periodo seleccionado arriba (para un mes completo, elige el mes en «📅 Un mes…»).</div>';
    c.innerHTML = h;
  }
  // ---- exportar: informe PDF (por el cuadro de imprimir) y CSV
  var fe = function (k) { return String(k).split('-').reverse().join('/'); };
  var rotulo = function (x) { var n = limpiaTitulo(x.t, x.p); return n || x.p; };
  async function informe() {
    var j = await cargar(true); J = j; CACHE = {}; var D = periodo === '30' ? j : await datosPer(periodo, true), mes = esMes(periodo), dd = diasPer(periodo), nomP = nomPer(periodo);
    var ps = D.paginas || [], tot = ps.reduce(function (a, p) { return a + suma(p, dd); }, 0);
    var top = ps.map(function (p) { return { p: p, n: suma(p, dd) }; }).filter(function (x) { return x.n > 0; }).sort(function (a, b) { return b.n - a.n; });
    var portada = top.filter(function (x) { return x.p.p === '/' || /^\/(alejandro|eva)\/?$/.test(x.p.p); }).reduce(function (a, x) { return a + x.n; }, 0), fichas = top.filter(function (x) { return /\/coches\//.test(x.p.p); }).reduce(function (a, x) { return a + x.n; }, 0);
    var gDias = mes ? dd : ultimos(30), gPs = mes ? ps : (j.paginas || []);
    var porDia = gDias.map(function (k) { return gPs.reduce(function (a, p) { return a + ((p.d && p.d[k]) || 0); }, 0); }), mx = Math.max.apply(null, porDia.concat([1]));
    var horas = new Array(24).fill(0); ps.forEach(function (p) { (p.h || []).forEach(function (n, i) { horas[i] += n; }); }); var mh = Math.max.apply(null, horas.concat([1]));
    var fila = function (a, b) { return '<div class="pr-f"><span>' + esc(a) + '</span><b>' + esc(b) + '</b></div>'; };
    var pg = esFicha() ? buscarPag(j, rutaActual()) : null, refsHtml = '';
    try { var r = await pedir('/gc/fuentes?' + rangoDias(dd)); refsHtml = htmlFuentes(r.refs || [], function (x, y, cab) { return '<div class="pr-f"><span>' + x + '</span><span style="flex:none">' + (cab ? y : '<b>' + y + '</b>') + '</span></div>'; }); } catch (e) {}
    var evs = {}; Object.keys(NOMEV).slice(0, 3).forEach(function (k) { evs[k] = { n: NOMEV[k], c: 0 }; }); (D.eventos || []).forEach(function (e) { evs[e.p] = evs[e.p] || { n: nomEv(e), c: 0 }; evs[e.p].c += e.c; });
    var pgP = esFicha() ? buscarPag(D, rutaActual()) : null;
    var ficha = esFicha() && (pg || pgP) ? '<h2>Esta ficha: ' + esc(rotulo(pg || pgP)) + '</h2>' + (mes ? fila(nomP, pgP ? suma(pgP, dd) : 0) : fila('Hoy', suma(pg, ultimos(1))) + fila('Últimos 7 días', suma(pg, ultimos(7))) + fila('Últimos 30 días', suma(pg, ultimos(30)))) : '';
    var h = '<h1>Visitas · Automóviles Rueda (web de coches)</h1><p class="pr-sub">' + esc(nomP) + ' · generado el ' + esc(new Date().toLocaleString('es-ES')) + ' · fuente: GoatCounter. No incluye las visitas de dispositivos en modo asesor ni las del club de natación.</p>' +
      '<div class="pr-gr">' + tot + ' <span style="font:500 13px system-ui;color:#666">visitas a páginas</span></div>' + ficha +
      '<h2>' + (mes ? 'Por día' : 'Últimos 30 días (por día)') + '</h2><div class="pr-bars">' + porDia.map(function (n, i) { return '<i title="' + n + '" style="height:' + Math.max(3, Math.round(n / mx * 100)) + '%"></i>'; }).join('') + '</div><div class="pr-p">' + fe(gDias[0]) + ' → ' + fe(gDias[gDias.length - 1]) + ' · máximo ' + mx + ' visitas en un día</div>' +
      '<h2>Qué miran (' + esc(nomP.toLowerCase()) + ')</h2>' + fila('Portada / listado', portada) + fila('Fichas de coches', fichas) + fila('Otras páginas', Math.max(0, tot - portada - fichas)) +
      '<h2>Páginas y coches más vistos</h2>' + (top.length ? top.slice(0, 20).map(function (x) { return fila(rotulo(x.p), x.n); }).join('') : fila('Sin visitas en este periodo', '')) +
      '<h2>Acciones de los visitantes (' + esc(nomP.toLowerCase()) + ')</h2>' + Object.keys(evs).sort(function (a, b) { return evs[b].c - evs[a].c; }).slice(0, 12).map(function (k) { return fila(evs[k].n, evs[k].c); }).join('') + '<div class="pr-p" style="margin-top:4px">' + esc(NOTA_FIN) + '</div>' +
      '<h2>Horas con más visitas (' + esc(nomP.toLowerCase()) + ', hora de España)</h2><div class="pr-bars">' + horas.map(function (n) { return '<i class="h" style="height:' + Math.max(3, Math.round(n / mh * 100)) + '%"></i>'; }).join('') + '</div><div class="pr-p">0 h ← → 23 h</div>' +
      (refsHtml ? '<h2>De dónde llegan a toda la web (' + esc(nomP.toLowerCase()) + ')</h2>' + refsHtml : '');
    var old = document.getElementById('rd-vis-print'); if (old) old.remove();
    var d = document.createElement('div'); d.id = 'rd-vis-print'; d.innerHTML = h; document.body.appendChild(d); document.documentElement.classList.add('rd-vis-imp');
    var fin = function () { document.documentElement.classList.remove('rd-vis-imp'); var x = document.getElementById('rd-vis-print'); if (x) x.remove(); window.removeEventListener('afterprint', fin); };
    window.addEventListener('afterprint', fin); setTimeout(function () { window.print(); }, 150);
  }
  function descargarCsv() {
    if (!J) return; var q = function (t) { return '"' + String(t == null ? '' : t).replace(/"/g, '""') + '"'; }, csv, nombre;
    var C = CACHE[periodo], dd = diasPer(periodo);
    if (periodo !== '30' && C) {   // periodo concreto (hoy, ayer, 7 días o un mes): una sola columna con ese periodo
      var psP = C.j.paginas || [], fP = psP.map(function (p) { return ['Página', p.p, rotulo(p), suma(p, dd)]; }).sort(function (a, b) { return b[3] - a[3]; });
      (C.j.eventos || []).forEach(function (e) { fP.push(['Acción', e.p, nomEv(e), e.c]); });
      csv = '\ufeff' + ['tipo', 'ruta', 'nombre', nomPer(periodo)].map(q).join(';') + '\n' + fP.map(function (f) { return f.map(q).join(';'); }).join('\n'); nombre = 'visitas_' + (esMes(periodo) ? periodo.slice(2) : periodo) + '_' + dia(new Date()) + '.csv';
    } else {
      var ps = J.paginas || [], hoyK = ultimos(1), ayK = [ultimos(2)[0]], s7 = ultimos(7), s30 = ultimos(30);
      var filas = ps.map(function (p) { return ['Página', p.p, rotulo(p), suma(p, hoyK), suma(p, ayK), suma(p, s7), suma(p, s30)]; }).sort(function (a, b) { return b[6] - a[6]; });
      (J.eventos || []).forEach(function (e) { filas.push(['Acción', e.p, nomEv(e), '', '', '', e.c]); });
      csv = '\ufeff' + ['tipo', 'ruta', 'nombre', 'hoy', 'ayer', '7 días', '30 días'].map(q).join(';') + '\n' + filas.map(function (f) { return f.map(q).join(';'); }).join('\n'); nombre = 'visitas_' + dia(new Date()) + '.csv';
    }
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = nombre; document.body.appendChild(a); a.click(); setTimeout(function () { a.remove(); }, 500);
  }
  function iniciar() {
    if (iniciado || !esAs() || window.RD_NUEVA) return; iniciado = true;
    css(); pill = document.createElement('button'); pill.id = 'rd-vis'; pill.type = 'button'; pill.innerHTML = ICO_OJO + '<span>Visitas</span>'; pill.onclick = panel; document.body.appendChild(pill);
    // En modo asesor el botón de WhatsApp se sustituye por la cámara: escanear matrícula o bastidor desde cualquier página (abre el escáner en /stock/).
    if (!document.getElementById('rd-scan')) { var sc = document.createElement('button'); sc.id = 'rd-scan'; sc.type = 'button'; sc.setAttribute('aria-label', 'Escanear matrícula o bastidor'); sc.title = 'Escanear matrícula o bastidor'; sc.innerHTML = ICO_CAM + '<span>Escanear</span>'; sc.onclick = function () { location.href = '/stock/#camara'; }; document.body.appendChild(sc); }
    pintaPill();
  }
  var arranca = function () { iniciar(); try { new MutationObserver(function () { sincSkip(); iniciar(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] }); } catch (e) {} };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arranca); else arranca();
})();
