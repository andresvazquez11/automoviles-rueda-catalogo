/* Leads del asesor (clientes potenciales): nombre, teléfono, correo y observaciones, con el historial de fichas enviadas y los pendientes de seguimiento.
   Se guardan en este dispositivo (localStorage 'rd_leads') y, además, CIFRADOS (AES-256-GCM, con la contraseña de la zona privada) en el almacén común
   (tipo «otros», lote «leads»), igual que la ubicación de los coches. Gana siempre el cambio más reciente de cada lead.
   Fuente única: calculadora-vn-rueda/leads.js → copia en assets/leads.js (web pública, modo asesor) y dentro de /clientes/ (página privada). */
window.RD_LEADS = (function () {
  var ALM = 'https://rueda-historial.andrescovidelpi.workers.dev', LS = 'rd_leads', KEY = 'vn_clave';
  var hex = function (b) { return Array.prototype.map.call(new Uint8Array(b), function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); };
  var unb64 = function (s) { return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); };
  var b64 = function (u) { var s = ''; u.forEach(function (c) { s += String.fromCharCode(c); }); return btoa(s); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var escuchas = [], tSync = null, sincronizando = false, estado = { ok: null, texto: '' };
  function clave() { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } }
  async function token(p) { var k = await crypto.subtle.importKey('raw', new TextEncoder().encode(p), 'PBKDF2', false, ['deriveBits']); return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode('rueda-acceso'), iterations: 100000, hash: 'SHA-256' }, k, 256)); }
  async function cifrar(o, p) {
    var salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), n = 600000;
    var k0 = await crypto.subtle.importKey('raw', new TextEncoder().encode(p), 'PBKDF2', false, ['deriveKey']);
    var k = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: salt, iterations: n, hash: 'SHA-256' }, k0, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
    return { s: b64(salt), i: b64(iv), c: b64(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, k, new TextEncoder().encode(JSON.stringify(o))))), n: n };
  }
  async function descifrar(D, p) {
    var k0 = await crypto.subtle.importKey('raw', new TextEncoder().encode(p), 'PBKDF2', false, ['deriveKey']);
    var k = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: unb64(D.s), iterations: D.n, hash: 'SHA-256' }, k0, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(D.i) }, k, unb64(D.c))),window.rdSP);
  }
  async function api(m, ruta, cuerpo, p) {
    var CA = { get: function (r) { try { var o = JSON.parse(sessionStorage.getItem('rd_alm|' + r)); if (o && Date.now() - o.t < (/\/otros$/.test(r) ? 60000 : 180000)) return o.d; } catch (e) {} return null; },
          set: function (r, d) { try { sessionStorage.setItem('rd_alm|' + r, JSON.stringify({ t: Date.now(), d: d })); } catch (e) {} },
          del: function (r) { try { sessionStorage.removeItem('rd_alm|' + r.replace(/^\/lote\/([\w-]+).*$/, '/lotes/$1')); } catch (e) {} } };
    var __g = m === 'GET' && /^\/lotes\//.test(ruta); if (__g) { var __c = CA.get(ruta); if (__c) return __c; } if (m === 'PUT' || m === 'DELETE') CA.del(ruta);
    var r = await fetch(ALM + ruta, { method: m, headers: { 'X-Acceso': await token(p), 'Content-Type': 'application/json' }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
    if (r.status === 401) throw new Error('el almacén no acepta la contraseña de este dispositivo');
    if (!r.ok) throw new Error('almacén: error ' + r.status);
    var __d = await r.json(); if (__g) CA.set(ruta, __d); return __d;
  }
  function leerLocal() { try { return JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (e) { return {}; } }
  var mapa = leerLocal();
  function guardarLocal() { try { localStorage.setItem(LS, JSON.stringify(mapa)); } catch (e) {} }
  // ── Fusión POR CAMPO ──────────────────────────────────────────────────────────────────────────────────────────────────
  // Cada lead lleva la fecha de cambio de cada campo en l.f ({n:…, t:…, o:…, b:…}). Al sincronizar, de cada campo gana la versión más reciente:
  // lo que se cambia en el Mac (pasos de Autocasion, «a») y lo que se cambia en el móvil (notas, alertas…) no se pisan.
  // CAMPOS: n nombre · t teléfono · e correo · o observaciones · h fichas enviadas · p pendientes · b alertas de stock · a datos de Autocasion · s origen
  var CAMPOS = ['n', 't', 'e', 'o', 'h', 'p', 'b', 'a', 's'];
  function tsCampo(l, k) { return (l.f && l.f[k]) || (k in l ? (l.u || '') : ''); }
  function fusionLead(x, y) {
    if (!x) return y; if (!y) return x;
    if (x.borrado || y.borrado) return String(x.u) >= String(y.u) ? x : y;
    var o = { id: x.id, f: {} };
    CAMPOS.forEach(function (k) {
      var a = tsCampo(x, k), b = tsCampo(y, k), g = a >= b ? x : y, t = a >= b ? a : b;
      if (k in g) { o[k] = g[k]; if (t) o.f[k] = t; }
    });
    o.c = (x.c && y.c) ? (x.c < y.c ? x.c : y.c) : (x.c || y.c); o.u = String(x.u) >= String(y.u) ? x.u : y.u;
    return o;
  }
  function fusion(a, b) { var o = {}; [a, b].forEach(function (m) { Object.keys(m || {}).forEach(function (k) { o[k] = o[k] ? fusionLead(o[k], m[k]) : m[k]; }); }); return o; }
  function foto(l) { var a = {}; CAMPOS.forEach(function (k) { a[k] = JSON.stringify(l[k]); }); return a; }
  // Anota la fecha de cada campo que ha cambiado respecto a «antes» (resultado de foto(l) tomado antes de tocarlo)
  function sellar(l, antes, ahora) {
    l.f = l.f || {}; var u0 = l.u || ahora;
    CAMPOS.forEach(function (k) { if (k in l && !l.f[k]) l.f[k] = u0; });
    CAMPOS.forEach(function (k) { if (k in l && JSON.stringify(l[k]) !== antes[k]) l.f[k] = ahora; });
    l.u = ahora;
  }
  function avisar() { escuchas.forEach(function (f) { try { f(); } catch (e) {} }); }
  // Teléfono → formato internacional sin «+» («612 34 56 78» → 34612345678); '' si está vacío; null si no es válido
  function normTel(t) {
    var d = String(t || '').trim(), mas = d.charAt(0) === '+'; d = d.replace(/\D/g, '');
    if (!d) return ''; if (d.indexOf('00') === 0) d = d.slice(2); else if (!mas && d.length === 9 && /^[6789]/.test(d)) d = '34' + d;
    return d.length >= 10 && d.length <= 15 ? d : null;
  }
  var okMail = function (e) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e); };
  function nuevoId() { return 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function buscar(tel, email) {
    var ks = Object.keys(mapa);
    for (var i = 0; i < ks.length; i++) { var l = mapa[ks[i]]; if (l.borrado) continue; if ((tel && l.t === tel) || (email && l.e && l.e.toLowerCase() === email.toLowerCase())) return l; }
    return null;
  }
  // d: {n, t, e, o, coche, url, tipo, acc: 'enviada'|'guardado'}. Si el teléfono o el correo ya existen, se amplía ese lead (no se duplica).
  function guardarLead(d) {
    var ahora = new Date().toISOString(), tel = normTel(d.t) || '', mail = String(d.e || '').trim(), l = buscar(tel, mail);
    if (!l) { l = { id: nuevoId(), n: '', t: '', e: '', o: '', h: [], p: [], c: ahora, s: d.s || 'oficina' }; }
    var antes = foto(l);
    if (d.n && String(d.n).trim()) l.n = String(d.n).trim();
    if (tel) l.t = tel; if (mail) l.e = mail;
    var obs = String(d.o || '').trim();
    if (obs && l.o.indexOf(obs) < 0) l.o = (l.o ? l.o + '\n' : '') + new Date().toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' }) + ': ' + obs;
    if (d.acc) l.h.unshift({ f: ahora, coche: d.coche || '', url: d.url || '', tipo: d.tipo || '', acc: d.acc });
    sellar(l, antes, ahora); mapa[l.id] = l; guardarLocal(); avisar(); sincronizarPronto(); return l;
  }
  // Carga de leads de Autocasion (desde el CSV «informe-contactos»). Cada item: {k: últimos 9 dígitos del teléfono, n, t, e, ent «AAAA-MM-DD HH:MM», veh, ref}.
  // Solo CREA los que no existen (por id o por teléfono) y completa lo que falte; nunca pisa lo marcado o escrito. Un lead borrado no se vuelve a crear.
  function importarAutocasion(lista) {
    var ahora = new Date().toISOString(), r = { creados: 0, ya: 0, omitidos: 0 };
    (lista || []).forEach(function (x) {
      var id = 'ac' + x.k, tel = normTel(x.t) || '', ex = mapa[id] || buscar(tel, '');
      if (ex && ex.borrado) { r.omitidos++; return; }
      if (ex) {
        var antes = foto(ex), ea = Object.assign({}, ex.a || {}), ch = false;
        ['ent', 'veh', 'ref'].forEach(function (k) { if (!ea[k] && x[k]) { ea[k] = x[k]; ch = true; } });
        if (ch) ex.a = ea;
        if (x.e && !String(ex.e || '').trim()) { ex.e = x.e; ch = true; }
        if (!ex.s) { ex.s = 'autocasion'; ch = true; }
        if (ch) sellar(ex, antes, ahora);
        r.ya++; r.completados = (r.completados || 0) + (ch ? 1 : 0);
        return;
      }
      var t0 = String(x.ent || '').replace(' ', 'T') + ':00.000Z', f = {};
      CAMPOS.forEach(function (k) { f[k] = ahora; });
      mapa[id] = { id: id, n: x.n || '', t: tel, e: x.e || '', o: '', h: [], p: [], s: 'autocasion', c: /^\d{4}-/.test(t0) ? t0 : ahora, u: ahora, f: f,
        a: { ent: x.ent || '', veh: x.veh || '', ref: x.ref || '', c1: null, c2: null, w1: null, w2: null, r: null } };
      r.creados++;
    });
    if (r.creados || r.completados) { guardarLocal(); avisar(); sincronizarPronto(); }
    return r;
  }
  function poner(id, fn) { var l = mapa[id]; if (!l) return; var antes = foto(l); fn(l); sellar(l, antes, new Date().toISOString()); guardarLocal(); avisar(); sincronizarPronto(); }
  function borrar(id) { var l = mapa[id]; if (!l) return; mapa[id] = { id: id, borrado: true, u: new Date().toISOString() }; guardarLocal(); avisar(); sincronizarPronto(); }
  function listar() { return Object.keys(mapa).map(function (k) { return mapa[k]; }).filter(function (l) { return !l.borrado; }).sort(function (a, b) { return String(b.u).localeCompare(String(a.u)); }); }
  async function remoto(p) {
    var lotes = await api('GET', '/lotes/otros', null, p), l = lotes.filter(function (x) { return x.id === 'leads'; })[0];
    if (!l) return {}; var d = await descifrar(l.d, p); return d && d.mapa ? d.mapa : {};
  }
  function sincronizarPronto() { clearTimeout(tSync); estado = { ok: null, texto: 'Guardando…' }; avisar(); tSync = setTimeout(function () { sincronizar(); }, 1200); }
  async function sincronizar() {
    if (sincronizando) { tSync = setTimeout(sincronizar, 1200); return estado; }
    var p = clave();
    if (!p) { estado = { ok: false, texto: 'Guardado solo en este dispositivo (falta la contraseña: entra en /nuevos/ y marca «Recordar»).' }; avisar(); return estado; }
    sincronizando = true;
    try { try { sessionStorage.removeItem('rd_alm|/lotes/otros'); } catch (e) {} mapa = fusion(mapa, await remoto(p)); guardarLocal(); await api('PUT', '/lote/otros/leads', await cifrar({ tipo: 'leads', mapa: mapa, actualizado: new Date().toISOString() }, p), p);
      estado = { ok: true, texto: '✔ Guardado cifrado en el almacén' }; }
    catch (e) { estado = { ok: false, texto: 'Guardado solo en este dispositivo: ' + e.message }; }
    sincronizando = false; avisar(); return estado;
  }
  async function cargar() { var p = clave(); if (p) { try { mapa = fusion(mapa, await remoto(p)); guardarLocal(); } catch (e) { estado = { ok: false, texto: 'Sin conexión con el almacén: se muestran los leads de este dispositivo.' }; } } avisar(); return listar(); }
  function csv() {
    var q = function (t) { return '"' + String(t == null ? '' : t).replace(/"/g, '""') + '"'; }, fe = function (f) { return String(f || '').slice(0, 10).split('-').reverse().join('/'); };
    return '﻿creado;nombre;telefono;correo;observaciones;fichas enviadas;pendientes\n' + listar().map(function (l) {
      var env = (l.h || []).filter(function (h) { return h.acc === 'enviada'; }).map(function (h) { return fe(h.f) + ' ' + (h.coche || 'ficha'); }).join(' | ');
      var pen = (l.p || []).map(function (p) { return (p.h ? '[hecho] ' : '') + (p.f ? p.f + ' ' : '') + p.x; }).join(' | ');
      return [fe(l.c), l.n, l.t ? '+' + l.t : '', l.e, String(l.o || '').replace(/\n/g, ' / '), env, pen].map(q).join(';');
    }).join('\n');
  }
  function descargarCsv() { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv()], { type: 'text/csv' })); a.download = 'leads_' + new Date().toISOString().slice(0, 10) + '.csv'; a.click(); }
  // Ventana «Nuevo lead» (sin enviar nada): nombre, teléfono, correo y observaciones
  function abrirNuevo(opc) {
    if (api_.ventana) return api_.ventana.nuevo(opc);   // aspecto nuevo (nueva/ventanas-lead.js); lo de abajo queda para las páginas que no lo cargan
    opc = opc || {}; var f = document.createElement('div');
    f.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:99999;display:flex;align-items:center;justify-content:center;padding:14px;font-family:Work Sans,system-ui,sans-serif';
    var campo = 'width:100%;padding:10px 12px;border:1.5px solid #d8d4cb;border-radius:10px;font:inherit;font-size:15px;box-sizing:border-box;margin:3px 0 10px';
    f.innerHTML = '<div style="background:#fff;color:#14110f;border-radius:16px;max-width:430px;width:100%;padding:18px 18px 14px;max-height:92vh;overflow:auto"><div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:18px">➕ Nuevo lead</b><button type="button" id="rl-x" style="border:0;background:#eee;border-radius:99px;padding:5px 12px;cursor:pointer">✕</button></div>'
      + '<p style="color:#6b675f;font-size:13px;margin:4px 0 12px">Guarda a la persona aunque no le envíes nada: así queda registrada para hacerle seguimiento.</p>'
      + '<label style="font-size:12px;color:#6b675f">Origen del lead</label><select id="rl-or" style="' + campo + '"><option value="tienda">🏬 Tienda / oficina (lead normal)</option><option value="motorflash">🌐 Motorflash</option><option value="web">🌐 Web de coches</option><option value="otro">🌐 Otro portal</option></select>'
      + '<div id="rl-pt" style="display:none;border:1.5px dashed #d8d4cb;border-radius:12px;padding:10px 10px 2px;margin:0 0 10px"><label style="font-size:12px;color:#6b675f">Coche por el que consultó (catálogo actual)</label><select id="rl-c" style="' + campo + '"></select>'
      + '<label style="font-size:12px;color:#6b675f">Fecha y hora de entrada</label><input id="rl-f" type="datetime-local" style="' + campo + '"><p style="color:#6b675f;font-size:12px;margin:-4px 0 8px">Se guarda con Llamada 1, Llamada 2, WhatsApp 1 y WhatsApp 2, igual que los de Autocasion.</p></div>'
      + '<label style="font-size:12px;color:#6b675f">Nombre y apellidos</label><input id="rl-n" style="' + campo + '" placeholder="Juan Pérez" autocomplete="off">'
      + '<label style="font-size:12px;color:#6b675f">Teléfono</label><input id="rl-t" type="tel" inputmode="tel" style="' + campo + '" placeholder="612 345 678" autocomplete="off">'
      + '<label style="font-size:12px;color:#6b675f">Correo</label><input id="rl-e" type="email" inputmode="email" style="' + campo + '" placeholder="cliente@correo.com" autocomplete="off">'
      + '<label style="font-size:12px;color:#6b675f">Observaciones (qué busca, coche de interés…)</label><textarea id="rl-o" style="' + campo + ';min-height:80px" placeholder="Busca un Ateca diésel de 2021, hasta 20.000 €"></textarea>'
      + '<div id="rl-err" style="color:#c8232b;font-size:13px;min-height:18px"></div>'
      + '<button type="button" id="rl-g" style="width:100%;border:0;border-radius:12px;padding:13px;background:#14110f;color:#fff;font:600 15px Work Sans,system-ui;cursor:pointer">💾 Guardar lead</button>'
      + (STOCK.coches.length ? '<button type="button" id="rl-ga" style="width:100%;border:0;border-radius:12px;padding:13px;background:#c8232b;color:#fff;font:600 15px Work Sans,system-ui;cursor:pointer;margin-top:8px">🔔 Guardar y avisar si ingresa un coche…</button><p style="color:#6b675f;font-size:12px;margin:6px 0 0">Si busca algo que no tenemos: eliges marca, modelo, motorización, cambio, km y precio, y te avisa cuando entre en stock.</p>' : '') + '</div>';
    document.body.appendChild(f);
    var $ = function (s) { return f.querySelector(s); }, cerrar = function () { f.remove(); };
    $('#rl-x').onclick = cerrar; f.addEventListener('click', function (e) { if (e.target === f) cerrar(); });
    if (opc.coche) $('#rl-o').value = opc.coche;
    // Catálogo para elegir coche: el actual de la página (window.RD_CATALOGO) o, si no, el stock publicado
    var cat = []; try { cat = (typeof window.RD_CATALOGO === 'function' ? window.RD_CATALOGO() : STOCK.coches.filter(function (c) { return c.pub && c.ficha; }).map(function (c) { return { n: nombreCoche(c), p: c.precio, f: c.ficha }; })) || []; } catch (er) { cat = []; }
    cat.sort(function (a, b) { return a.n < b.n ? -1 : 1; });
    $('#rl-c').innerHTML = '<option value="">— sin elegir coche —</option>' + cat.map(function (c, i) { return '<option value="' + i + '">' + String(c.n).replace(/</g, '&lt;') + (c.p ? ' · ' + c.p.toLocaleString('es-ES') + ' €' : '') + '</option>'; }).join('');
    var pad = function (n) { return (n < 10 ? '0' : '') + n; }, d0 = new Date();
    $('#rl-f').value = d0.getFullYear() + '-' + pad(d0.getMonth() + 1) + '-' + pad(d0.getDate()) + 'T' + pad(d0.getHours()) + ':' + pad(d0.getMinutes());
    $('#rl-or').onchange = function () { $('#rl-pt').style.display = $('#rl-or').value === 'tienda' ? 'none' : ''; };
    var salvar = function (conAlerta) {
      var n = $('#rl-n').value.trim(), t = $('#rl-t').value.trim(), e = $('#rl-e').value.trim(), o = $('#rl-o').value.trim(), er = $('#rl-err');
      if (!n && !t && !e && !o) { er.textContent = 'Escribe al menos un dato.'; return; }
      if (t && normTel(t) === null) { er.textContent = 'Revisa el teléfono (ej. 612 345 678 o +44 7700 900123).'; return; }
      if (e && !okMail(e)) { er.textContent = 'Revisa el correo.'; return; }
      var orig = $('#rl-or').value, ci = $('#rl-c').value, elegido = ci !== '' ? cat[+ci] : null, veh = elegido ? elegido.n + (elegido.p ? ' · ' + elegido.p.toLocaleString('es-ES').replace(/\u00a0/g, '') + ' €' : '') : '';
      var fe = $('#rl-f').value ? $('#rl-f').value.replace('T', ' ') : '';
      var lead = guardarLead({ n: n, t: t, e: e, o: o, acc: 'guardado', coche: orig === 'tienda' ? '' : veh, url: orig === 'tienda' || !elegido ? '' : elegido.f }); cerrar();
      if (orig !== 'tienda') poner(lead.id, function (l) {   // mismo formato que los leads de Autocasion: así sale con Llamada 1/2 y WhatsApp 1/2
        l.s = orig;
        l.a = Object.assign({ ent: fe || new Date().toISOString().slice(0, 16).replace('T', ' '), veh: veh, ref: '', url: elegido ? elegido.f : '', c1: null, c2: null, w1: null, w2: null, r: null }, l.a || {});
        if (!l.a.veh && veh) l.a.veh = veh; if (!l.a.url && elegido) l.a.url = elegido.f;
      });
      if (conAlerta) abrirAlerta(lead.id);
      var a = document.createElement('div'); a.textContent = '✔ Lead guardado'; a.style.cssText = 'position:fixed;left:50%;bottom:26px;transform:translateX(-50%);background:#14110f;color:#fff;padding:11px 18px;border-radius:99px;z-index:99999;font:600 14px Work Sans,system-ui'; document.body.appendChild(a); setTimeout(function () { a.remove(); }, 2600);
      if (opc.alGuardar) opc.alGuardar();
    };
    $('#rl-g').onclick = function () { salvar(false); };
    if ($('#rl-ga')) $('#rl-ga').onclick = function () { salvar(true); };
    setTimeout(function () { $('#rl-n').focus(); }, 50);
  }

  // ── ALERTAS DE STOCK («Avisar si ingresa») ────────────────────────────────────────────────────────────────────────────
  // Cada lead puede tener varias alertas (l.b): {id, marca, mod[], comb[], cam[], pmin, pmax, kmin, kmax, amin, nota, c, av[]}. «av» = coches (bastidor) ya vistos o descartados:
  // al crear la alerta se anotan los que YA cumplían, y solo se avisa de los que entran después. El stock (sin costes) lo pone la página con ponerStock().
  // La comparación se hace aquí, en el navegador: el almacén está cifrado y el servidor no puede leer los criterios.
  var STOCK = { coches: [], modelos: {}, generado: '' }, TOL = 0.10;
  function ponerStock(s) { STOCK = s && s.coches ? s : STOCK; avisar(); }
  // Stock DEL DÍA: el último Excel cargado de cada grupo (lotes «stock» del almacén, ya descifrados). Lo horneado por el Mac (base)
  // solo completa lo que el Excel no trae: ficha pública, «publicado» y precio estimado. Mismas reglas que stock_alertas.py.
  var ETIQ = { 'Disponible para venta': 'Disponible', 'Alta': 'En preparación (Alta)', 'Reacondicionamiento': 'En reacondicionamiento', 'En Cartera': 'En cartera', 'Cartera': 'En cartera' };
  function combDe(v, xc) {
    var n = String(v || '').toLowerCase(), c = String(xc || '').toLowerCase();
    if (/\be-?hybrid\b|\bphev\b|\bhybrid\b/.test(n) && n.indexOf('etsi') < 0) return 'Híbrido';
    if (n.indexOf('etsi') >= 0) return 'Mild hybrid';
    if (/tdi|diesel|diésel/.test(n) || /diesel|diésel/.test(c)) return 'Diésel';
    if (n.indexOf('kwh') >= 0 || c === 'corriente eléctrica' || (/\bborn\b|tavascan|raval/.test(n) && !/tsi|mpi/.test(n))) return 'Eléctrico';
    if (c.indexOf('corriente') >= 0 && c.indexOf('gasolina') >= 0) return 'Híbrido';
    if (/tsi|mpi|tgi|tfsi/.test(n) || c.indexOf('gasolina') >= 0) return 'Gasolina';
    return null;
  }
  function cambioDe(v, xc) { var n = String(v || '').toLowerCase(), c = String(xc || '').toLowerCase(); return n.indexOf('dsg') >= 0 || c.indexOf('autom') >= 0 || c.indexOf('directo') >= 0 ? 'Automático' : c.indexOf('manual') >= 0 ? 'Manual' : null; }
  function marcaModelo(den) {
    var w = String(den || '').trim().split(/\s+/), marcas = { seat: 'SEAT', cupra: 'CUPRA', volkswagen: 'Volkswagen', kia: 'Kia', renault: 'Renault', skoda: 'Skoda', audi: 'Audi', dacia: 'Dacia', nissan: 'Nissan', peugeot: 'Peugeot' };
    if (/^nuev[oa]$/i.test(w[0])) w = w.slice(1);
    var marca = marcas[String(w[0]).toLowerCase()]; if (marca) w = w.slice(1);
    if (!marca && /^(sportage|ceed|niro|stonic)$/i.test(w[0])) marca = 'Kia';
    if (!marca) marca = /formentor|born|terramar|tavascan|raval/i.test(den) ? 'CUPRA' : 'SEAT';
    var m = String(w[0] || ''); if (/^le[oó]n$/i.test(m)) m = 'León';
    return { marca: marca, modelo: m };
  }
  function stockVivo(lotes, base) {
    var mejor = {}, antes = {};
    (lotes || []).forEach(function (l) { if (l && l.filas && l.filas.length && (!mejor[l.grupo] || String(l.fecha) > String(mejor[l.grupo].fecha))) mejor[l.grupo] = l; });
    var grupos = Object.keys(mejor); if (!grupos.length) return base;
    ((base || {}).coches || []).forEach(function (c) { antes[c.id] = c; });
    var coches = [], vistos = {}, fecha = '';
    grupos.forEach(function (g) {
      if (String(mejor[g].fecha) > fecha) fecha = String(mejor[g].fecha);
      mejor[g].filas.forEach(function (s) {
        var id = s.bastidor, est = String(s.estado || ''); if (!id || vistos[id] || /^(vendido|retirado|baja)$/i.test(est)) return; vistos[id] = 1;
        var a = antes[id] || {}, x = s.x || {}, mm = marcaModelo(s.denominacion), real = Number(s.venta) >= 500 ? Number(s.venta) : null;
        var an = String(s.f_matric || '').match(/(\d{4})/), kw = String(s.denominacion || '').match(/(\d{2,3})\s*CV/i), k2 = String(s.denominacion || '').match(/(\d{2,3})\s*kW/i);
        coches.push({ id: id, marca: a.marca || mm.marca, modelo: a.modelo || mm.modelo, v: s.denominacion || a.v || '', comb: combDe(s.denominacion, x.combustible) || a.comb || null,
          cam: cambioDe(s.denominacion, x.cambio) || a.cam || null, km: s.km == null ? null : s.km, anio: an ? +an[1] : a.anio || null, cv: kw ? +kw[1] : k2 ? Math.round(+k2[1] * 1.36) : a.cv || null,
          precio: real != null ? real : (a.est ? a.precio : null), est: real == null && !!a.est, estado: ETIQ[est] || est, pub: !!a.pub, ficha: a.ficha || '', dias: s.dias, mat: s.matricula || '' });
      });
    });
    // si hoy solo se ha cargado un grupo, el otro se conserva como estaba
    if (grupos.length < 2) ((base || {}).coches || []).forEach(function (c) { var g = c.marca === 'CUPRA' ? 'cupra' : 'seat'; if (!vistos[c.id] && !mejor[g]) coches.push(c); });
    return { coches: coches, modelos: (base || {}).modelos || {}, generado: fecha, vivo: true };
  }
  var NN = function (s) { return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ''); };
  function fuera(v, min, max) {   // 0 dentro del rango · 1 fuera pero a menos de un 10 % · 2 fuera
    if (min != null && v < min) return v >= min * (1 - TOL) ? 1 : 2;
    if (max != null && v > max) return v <= max * (1 + TOL) ? 1 : 2;
    return 0;
  }
  // null = no cumple · {cerca: true si el precio/km/año se pasa por menos de un 10 %, dudas: [datos que el coche aún no tiene]}
  function coincide(al, c) {
    var dudas = [], cerca = false;
    if (al.marca && NN(c.marca) !== NN(al.marca)) return null;
    if (al.mod && al.mod.length && !al.mod.some(function (m) { return NN(m) === NN(c.modelo); })) return null;
    if (al.comb && al.comb.length) { if (!c.comb) dudas.push('combustible'); else if (al.comb.indexOf(c.comb) < 0) return null; }
    if (al.cam && al.cam.length) { if (!c.cam) dudas.push('cambio'); else if (al.cam.indexOf(c.cam) < 0) return null; }
    [['precio', al.pmin, al.pmax, c.precio], ['km', al.kmin, al.kmax, c.km]].forEach(function (r) {
      if (r[1] == null && r[2] == null) return; if (r[3] == null) { dudas.push(r[0]); return; }
      var x = fuera(r[3], r[1], r[2]); if (x === 2) cerca = null; else if (x === 1 && cerca !== null) cerca = true;
    });
    if (cerca === null) return null;
    if (al.amin != null) { if (c.anio == null) dudas.push('año'); else if (c.anio < al.amin) return null; }
    return { cerca: cerca, dudas: dudas };
  }
  function coincidencias(al) {
    return STOCK.coches.map(function (c) { var r = coincide(al, c); return r ? { coche: c, cerca: r.cerca, dudas: r.dudas } : null; }).filter(Boolean)
      .sort(function (a, b) { return (a.cerca - b.cerca) || (a.dudas.length - b.dudas.length) || ((b.coche.pub ? 1 : 0) - (a.coche.pub ? 1 : 0)); });
  }
  // Avisos pendientes de un lead (o de todos si no se indica): coches que cumplen una alerta activa y que aún no se han visto ni descartado
  function pendientes(l) {
    var out = [];
    (l ? [l] : listar()).forEach(function (x) {
      (x.b || []).forEach(function (al) {
        if (al.act === false) return;
        coincidencias(al).forEach(function (m) {
          var c = m.coche, base = c.precio != null && !c.est ? (al.pv || {})[c.id] : null;
          if ((al.av || []).indexOf(c.id) < 0) out.push({ tipo: 'nuevo', lead: x, alerta: al, coche: c, cerca: m.cerca, dudas: m.dudas });
          else if ((al.pmin != null || al.pmax != null) && base == null && (al.pv || {})[c.id] == null && c.precio != null && !c.est) out.push({ tipo: 'precio', lead: x, alerta: al, coche: c, cerca: m.cerca, dudas: m.dudas });   // se vio SIN precio y ahora ya lo tiene y encaja
          else if (base != null && c.precio < base) out.push({ tipo: 'baja', antes: base, lead: x, alerta: al, coche: c, cerca: m.cerca, dudas: m.dudas });   // ya visto, pero ha BAJADO de precio desde entonces
        });
      });
    });
    return out;
  }
  // Precio «de referencia» de un coche para detectar bajadas: solo si es real (no estimado)
  function precioRef(c) { return c && c.precio != null && !c.est ? c.precio : null; }
  function crearAlerta(leadId, crit, alertaId) {
    poner(leadId, function (l) {
      l.b = l.b || [];
      var ex = alertaId ? l.b.filter(function (a) { return a.id === alertaId; })[0] : null;
      if (ex) { var av = ex.av || [], pv = ex.pv || {}; Object.keys(ex).forEach(function (k) { delete ex[k]; }); Object.assign(ex, crit, { id: alertaId, av: av, pv: pv, act: true, c: ex.c || new Date().toISOString() }); return; }
      var a = Object.assign({}, crit, { id: 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), c: new Date().toISOString(), act: true });
      var hoy = coincidencias(a); a.av = hoy.map(function (m) { return m.coche.id; });   // lo que ya hay hoy NO cuenta como «ha entrado»…
      a.pv = {}; hoy.forEach(function (m) { var p = precioRef(m.coche); if (p != null) a.pv[m.coche.id] = p; });   // …pero se anota su precio: si BAJA, se avisa
      l.b.push(a);
    });
  }
  function quitarAlerta(leadId, alertaId) { poner(leadId, function (l) { l.b = (l.b || []).filter(function (a) { return a.id !== alertaId; }); }); }
  // «Hecho»: el coche queda visto y se anota su precio actual (la siguiente bajada volverá a avisar)
  function descartar(leadId, alertaId, cocheId) {
    var c = STOCK.coches.filter(function (x) { return x.id === cocheId; })[0], p = precioRef(c);
    poner(leadId, function (l) { (l.b || []).forEach(function (a) {
      if (a.id !== alertaId) return;
      if ((a.av || []).indexOf(cocheId) < 0) a.av = (a.av || []).concat([cocheId]);
      if (p != null) { a.pv = a.pv || {}; a.pv[cocheId] = p; }
    }); });
  }
  var eur = function (n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); };
  function resumen(al) {
    var p = [], m = (al.marca ? al.marca + ' ' : '') + ((al.mod || []).join(' / ') || (al.marca ? '' : 'Cualquier modelo'));
    p.push(m.trim() || 'Cualquier modelo');
    if ((al.comb || []).length) p.push(al.comb.join(' / ')); if ((al.cam || []).length) p.push(al.cam.join(' / '));
    if (al.pmin != null || al.pmax != null) p.push(al.pmin != null && al.pmax != null ? eur(al.pmin) + '–' + eur(al.pmax) + ' €' : al.pmax != null ? 'hasta ' + eur(al.pmax) + ' €' : 'desde ' + eur(al.pmin) + ' €');
    if (al.kmin != null || al.kmax != null) p.push(al.kmin != null && al.kmax != null ? eur(al.kmin) + '–' + eur(al.kmax) + ' km' : al.kmax != null ? 'hasta ' + eur(al.kmax) + ' km' : 'desde ' + eur(al.kmin) + ' km');
    if (al.amin != null) p.push('desde ' + al.amin); return p.join(' · ');
  }
  function nombreCoche(c) { var v = c.v || c.modelo; return (c.marca && NN(v).indexOf(NN(c.marca)) !== 0 ? c.marca + ' ' : '') + v; }
  // WhatsApp para el cliente: corto, sin enlaces ni emojis. El precio solo se dice si es el real (no el estimado).
  // antes (opcional): precio anterior → mensaje de «ha bajado de precio» en vez de «nos ha entrado»
  function mensajeCoincidencia(l, c, yo, antes) {
    var nom = String(l.n || '').split(' ')[0], pr = c.precio && !c.est ? ' de ' + eur(c.precio) + ' €' : '', ini = 'Hola' + (nom ? ' ' + nom : '') + ', soy ' + (yo || 'tu asesor') + ', de Automóviles Rueda. ';
    if (antes != null && c.precio != null && !c.est) return ini + 'El ' + nombreCoche(c) + ' que estabas buscando ha bajado de precio: ahora está en ' + eur(c.precio) + ' €. ¿Quieres que te cuente los detalles o prefieres verlo esta semana?';
    return ini + 'Nos ha entrado el ' + nombreCoche(c) + pr + ' que estabas buscando. ¿Quieres que te cuente los detalles o prefieres verlo esta semana?';
  }
  // Enlaces INTERNOS (solo para ti): la fila del coche en /stock/ (con todos sus datos) y, si está publicado, su ficha pública
  function enlaceStock(c) { return '/stock/#f-' + encodeURIComponent(c.id); }

  // Ventana «Avisar si ingresa»: botones de marca, modelo, motorización y cambio; rangos de precio y km; año mínimo
  function abrirAlerta(leadId, alertaId) {
    if (api_.ventana) return api_.ventana.alerta(leadId, alertaId);
    var l = mapa[leadId]; if (!l) return; var ex = alertaId ? (l.b || []).filter(function (a) { return a.id === alertaId; })[0] : null;
    var st = ex ? JSON.parse(JSON.stringify(ex)) : { marca: '', mod: [], comb: [], cam: [], pmin: null, pmax: null, kmin: null, kmax: null, amin: null, nota: '' };
    var f = document.createElement('div');
    f.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:99999;display:flex;align-items:flex-start;justify-content:center;padding:4vh 12px;overflow:auto;font-family:Work Sans,system-ui,sans-serif';
    var CH = 'border:1.5px solid #d8d4cb;background:#fff;border-radius:999px;padding:7px 13px;cursor:pointer;font:inherit;font-weight:500;margin:0 6px 6px 0;color:#14110f';
    var ON = 'background:#14110f;color:#fff;border-color:#14110f';
    var LB = 'display:block;font-size:12px;text-transform:uppercase;letter-spacing:.5px;color:#6b675f;font-weight:700;margin:14px 0 6px';
    var NUM = 'width:110px;padding:8px 10px;border:1.5px solid #d8d4cb;border-radius:10px;font:inherit;box-sizing:border-box';
    var MARCAS = Object.keys(STOCK.modelos || {}).filter(function (m) { return (STOCK.modelos[m] || []).length; });
    var COMB = ['Gasolina', 'Diésel', 'Mild hybrid', 'Híbrido', 'Eléctrico'], CAM = ['Manual', 'Automático'];
    var PP = [['Hasta 15.000', null, 15000], ['15.000–20.000', 15000, 20000], ['20.000–25.000', 20000, 25000], ['25.000–30.000', 25000, 30000], ['Más de 30.000', 30000, null]];
    var KP = [['Hasta 10.000', null, 10000], ['10.000–50.000', 10000, 50000], ['50.000–100.000', 50000, 100000], ['Más de 100.000', 100000, null]];
    var ANIOS = [2026, 2025, 2024, 2023, 2022, 2021, 2020, 2019];
    var $ = function (s) { return f.querySelector(s); }, cerrar = function () { f.remove(); };
    var ch = function (txt, attrs, on) { return '<button type="button" ' + attrs + ' style="' + CH + (on ? ';' + ON : '') + '">' + esc(txt) + '</button>'; };
    function modelosDisponibles() {
      var s = {}, add = function (x) { if (!s[NN(x)]) s[NN(x)] = x; };
      (st.marca ? [st.marca] : Object.keys(STOCK.modelos || {})).forEach(function (m) { (STOCK.modelos[m] || []).forEach(add); });
      (st.mod || []).forEach(add); return Object.keys(s).map(function (k) { return s[k]; }).sort(function (a, b) { return a.localeCompare(b, 'es'); });
    }
    function pintar() {
      var ms = st.mod || [], hay = !!(st.marca || ms.length || (st.comb || []).length || (st.cam || []).length || st.pmin != null || st.pmax != null || st.kmin != null || st.kmax != null || st.amin != null);
      var pre = hay ? coincidencias(st) : [], n = pre.length;
      f.innerHTML = '<div style="background:#fff;color:#14110f;border-radius:18px;max-width:560px;width:100%;padding:18px 18px 16px;box-shadow:0 20px 60px rgba(0,0,0,.35)">'
        + '<div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:19px">🔔 Avisar si ingresa</b><button type="button" data-x="1" style="border:0;background:#eee;border-radius:99px;padding:5px 12px;cursor:pointer">✕</button></div>'
        + '<p style="color:#6b675f;font-size:13px;margin:4px 0 0">Para <b>' + esc(l.n || 'este lead') + '</b>. Elige lo que busca; lo que dejes sin marcar vale «cualquiera».</p>'
        + '<span style="' + LB + '">Marca</span>' + ch('Cualquiera', 'data-marca=""', !st.marca) + MARCAS.map(function (m) { return ch(m, 'data-marca="' + esc(m) + '"', st.marca === m); }).join('')
        + '<span style="' + LB + '">Modelo <small style="text-transform:none;font-weight:400">(puedes marcar varios)</small></span>' + modelosDisponibles().map(function (m) { return ch(m, 'data-mod="' + esc(m) + '"', ms.indexOf(m) >= 0); }).join('')
        + '<div style="margin-top:2px"><input id="al-otro" placeholder="Otro modelo…" style="' + NUM + ';width:170px"> <button type="button" data-otro="1" style="' + CH + '">＋ Añadir</button></div>'
        + '<span style="' + LB + '">Motorización</span>' + COMB.map(function (m) { return ch(m, 'data-comb="' + m + '"', (st.comb || []).indexOf(m) >= 0); }).join('')
        + '<span style="' + LB + '">Cambio</span>' + CAM.map(function (m) { return ch(m, 'data-cam="' + m + '"', (st.cam || []).indexOf(m) >= 0); }).join('')
        + '<span style="' + LB + '">Precio (€)</span>' + PP.map(function (p, i) { return ch(p[0], 'data-pp="' + i + '"', st.pmin === p[1] && st.pmax === p[2]); }).join('')
        + '<div>Desde <input id="al-p0" type="number" inputmode="numeric" step="500" style="' + NUM + '" value="' + (st.pmin == null ? '' : st.pmin) + '"> hasta <input id="al-p1" type="number" inputmode="numeric" step="500" style="' + NUM + '" value="' + (st.pmax == null ? '' : st.pmax) + '"></div>'
        + '<span style="' + LB + '">Kilómetros</span>' + KP.map(function (p, i) { return ch(p[0], 'data-kp="' + i + '"', st.kmin === p[1] && st.kmax === p[2]); }).join('')
        + '<div>Desde <input id="al-k0" type="number" inputmode="numeric" step="1000" style="' + NUM + '" value="' + (st.kmin == null ? '' : st.kmin) + '"> hasta <input id="al-k1" type="number" inputmode="numeric" step="1000" style="' + NUM + '" value="' + (st.kmax == null ? '' : st.kmax) + '"></div>'
        + '<span style="' + LB + '">Año de matriculación (desde)</span>' + ch('Cualquiera', 'data-amin=""', st.amin == null) + ANIOS.map(function (a) { return ch(String(a), 'data-amin="' + a + '"', st.amin === a); }).join('')
        + '<span style="' + LB + '">Nota (opcional)</span><input id="al-nota" style="width:100%;' + NUM.replace('width:110px;', '') + '" placeholder="Ej.: quiere techo panorámico" value="' + esc(st.nota || '') + '">'
        + '<div style="margin-top:14px;padding:10px 12px;border-radius:12px;background:' + (n ? '#e3f6ea' : '#f3f1ec') + ';font-size:13px"><b>' + (!hay ? 'Marca lo que busca y verás aquí los coches que ya lo cumplen' : n ? 'Ahora mismo hay ' + n + (n === 1 ? ' coche que cumple' : ' coches que cumplen') : 'Ahora mismo no hay ningún coche que cumpla') + '</b>'
        + (n ? '<br>' + pre.slice(0, 4).map(function (m) { return '<a href="' + esc(enlaceStock(m.coche)) + '" target="_blank" rel="noopener" title="Abrir este coche en el stock (interno)" style="color:inherit;text-decoration:underline;display:inline-block;margin-top:3px">' + esc(nombreCoche(m.coche)) + ' · ' + (m.coche.precio ? eur(m.coche.precio) + ' €' : 'sin precio') + ' · ' + m.coche.estado + (m.cerca ? ' (se pasa un poco)' : '') + (m.coche.id ? ' · bastidor …' + esc(String(m.coche.id).slice(-6)) : '') + ' 🔎</a>'; }).join('<br>') + (n > 4 ? '<br>… y ' + (n - 4) + ' más' : '') : hay ? '<br>Te avisaré en cuanto entre uno.' : '') + '</div>'
        + '<div id="al-err" style="color:#c8232b;font-size:13px;min-height:18px;margin-top:6px"></div>'
        + '<button type="button" data-g="1" style="width:100%;border:0;border-radius:12px;padding:13px;background:#c8232b;color:#fff;font:600 15px Work Sans,system-ui;cursor:pointer">🔔 ' + (ex ? 'Guardar cambios' : 'Guardar alerta') + '</button></div>';
    }
    function leerNum() {
      var g = function (id) { var v = $(id).value.trim(); return v === '' ? null : Math.max(0, parseInt(v, 10) || 0); };
      st.pmin = g('#al-p0'); st.pmax = g('#al-p1'); st.kmin = g('#al-k0'); st.kmax = g('#al-k1'); st.nota = $('#al-nota').value.trim();
    }
    var alt = function (arr, v) { var i = arr.indexOf(v); if (i < 0) arr.push(v); else arr.splice(i, 1); };
    f.addEventListener('click', function (e) {
      if (e.target === f) { cerrar(); return; } var b = e.target.closest('button'); if (!b) return; var d = b.dataset;
      if (d.x) { cerrar(); return; }
      leerNum();
      if ('marca' in d) { st.marca = d.marca; st.mod = (st.mod || []).filter(function (m) { return !st.marca || ((STOCK.modelos[st.marca] || []).indexOf(m) >= 0); }); }
      else if (d.mod) alt(st.mod, d.mod); else if (d.comb) alt(st.comb, d.comb); else if (d.cam) alt(st.cam, d.cam);
      else if (d.otro) { var v = $('#al-otro').value.trim(); if (v && st.mod.indexOf(v) < 0) st.mod.push(v); }
      else if (d.pp) { var p = PP[+d.pp]; if (st.pmin === p[1] && st.pmax === p[2]) { st.pmin = null; st.pmax = null; } else { st.pmin = p[1]; st.pmax = p[2]; } }
      else if (d.kp) { var q = KP[+d.kp]; if (st.kmin === q[1] && st.kmax === q[2]) { st.kmin = null; st.kmax = null; } else { st.kmin = q[1]; st.kmax = q[2]; } }
      else if ('amin' in d) st.amin = d.amin === '' ? null : +d.amin;
      else if (d.g) {
        if (st.pmin != null && st.pmax != null && st.pmin > st.pmax) { $('#al-err').textContent = 'En el precio, «desde» es mayor que «hasta».'; return; }
        if (st.kmin != null && st.kmax != null && st.kmin > st.kmax) { $('#al-err').textContent = 'En los km, «desde» es mayor que «hasta».'; return; }
        if (!st.marca && !(st.mod || []).length && !(st.comb || []).length && !(st.cam || []).length && st.pmin == null && st.pmax == null && st.kmin == null && st.kmax == null && st.amin == null) { $('#al-err').textContent = 'Marca al menos un criterio.'; return; }
        crearAlerta(leadId, { marca: st.marca, mod: st.mod, comb: st.comb, cam: st.cam, pmin: st.pmin, pmax: st.pmax, kmin: st.kmin, kmax: st.kmax, amin: st.amin, nota: st.nota }, alertaId); cerrar(); return;
      }
      pintar();
    });
    f.addEventListener('input', function (e) { if (e.target.id && /^al-[pk][01]$/.test(e.target.id)) { leerNum(); } });
    f.addEventListener('change', function (e) { if (e.target.id && /^al-[pk][01]$/.test(e.target.id)) { leerNum(); var y = f.scrollTop; pintar(); f.scrollTop = y; } });
    document.body.appendChild(f); pintar();
  }
  var api_ = { crearAlerta: crearAlerta, guardarLead: guardarLead, importarAutocasion: importarAutocasion, poner: poner, borrar: borrar, listar: listar, cargar: cargar, sincronizar: sincronizar, csv: csv, descargarCsv: descargarCsv, abrirNuevo: abrirNuevo,
    ponerStock: ponerStock, stockVivo: stockVivo, stock: function () { return STOCK; }, abrirAlerta: abrirAlerta, quitarAlerta: quitarAlerta, descartar: descartar, pendientes: pendientes, coincidencias: coincidencias,
    resumen: resumen, nombreCoche: nombreCoche, mensajeCoincidencia: mensajeCoincidencia, enlaceStock: enlaceStock, eur: eur,
    _t: { coincide: coincide, fusionLead: fusionLead, fusion: fusion, normTel: normTel, ponerMapa: function (m) { mapa = m; }, mapa: function () { return mapa; }, crearAlerta: crearAlerta },
    normTel: normTel, okMail: okMail, alCambiar: function (f) { escuchas.push(f); }, estado: function () { return estado; } };
  return api_;
})();
