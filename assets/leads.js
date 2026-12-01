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
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(D.i) }, k, unb64(D.c))));
  }
  async function api(m, ruta, cuerpo, p) {
    var r = await fetch(ALM + ruta, { method: m, headers: { 'X-Acceso': await token(p), 'Content-Type': 'application/json' }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
    if (r.status === 401) throw new Error('el almacén no acepta la contraseña de este dispositivo');
    if (!r.ok) throw new Error('almacén: error ' + r.status);
    return r.json();
  }
  function leerLocal() { try { return JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (e) { return {}; } }
  var mapa = leerLocal();
  function guardarLocal() { try { localStorage.setItem(LS, JSON.stringify(mapa)); } catch (e) {} }
  function fusion(a, b) { var o = {}; [a, b].forEach(function (m) { Object.keys(m || {}).forEach(function (k) { if (!o[k] || String(m[k].u) > String(o[k].u)) o[k] = m[k]; }); }); return o; }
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
    if (!l) { l = { id: nuevoId(), n: '', t: '', e: '', o: '', h: [], p: [], c: ahora }; }
    if (d.n && String(d.n).trim()) l.n = String(d.n).trim();
    if (tel) l.t = tel; if (mail) l.e = mail;
    var obs = String(d.o || '').trim();
    if (obs && l.o.indexOf(obs) < 0) l.o = (l.o ? l.o + '\n' : '') + new Date().toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' }) + ': ' + obs;
    if (d.acc) l.h.unshift({ f: ahora, coche: d.coche || '', url: d.url || '', tipo: d.tipo || '', acc: d.acc });
    l.u = ahora; mapa[l.id] = l; guardarLocal(); avisar(); sincronizarPronto(); return l;
  }
  function poner(id, fn) { var l = mapa[id]; if (!l) return; fn(l); l.u = new Date().toISOString(); guardarLocal(); avisar(); sincronizarPronto(); }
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
    try { mapa = fusion(mapa, await remoto(p)); guardarLocal(); await api('PUT', '/lote/otros/leads', await cifrar({ tipo: 'leads', mapa: mapa, actualizado: new Date().toISOString() }, p), p);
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
    opc = opc || {}; var f = document.createElement('div');
    f.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:99999;display:flex;align-items:center;justify-content:center;padding:14px;font-family:Work Sans,system-ui,sans-serif';
    var campo = 'width:100%;padding:10px 12px;border:1.5px solid #d8d4cb;border-radius:10px;font:inherit;font-size:15px;box-sizing:border-box;margin:3px 0 10px';
    f.innerHTML = '<div style="background:#fff;color:#14110f;border-radius:16px;max-width:430px;width:100%;padding:18px 18px 14px;max-height:92vh;overflow:auto"><div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:18px">➕ Nuevo lead</b><button type="button" id="rl-x" style="border:0;background:#eee;border-radius:99px;padding:5px 12px;cursor:pointer">✕</button></div>'
      + '<p style="color:#6b675f;font-size:13px;margin:4px 0 12px">Guarda a la persona aunque no le envíes nada: así queda registrada para hacerle seguimiento.</p>'
      + '<label style="font-size:12px;color:#6b675f">Nombre y apellidos</label><input id="rl-n" style="' + campo + '" placeholder="Juan Pérez" autocomplete="off">'
      + '<label style="font-size:12px;color:#6b675f">Teléfono</label><input id="rl-t" type="tel" inputmode="tel" style="' + campo + '" placeholder="612 345 678" autocomplete="off">'
      + '<label style="font-size:12px;color:#6b675f">Correo</label><input id="rl-e" type="email" inputmode="email" style="' + campo + '" placeholder="cliente@correo.com" autocomplete="off">'
      + '<label style="font-size:12px;color:#6b675f">Observaciones (qué busca, coche de interés…)</label><textarea id="rl-o" style="' + campo + ';min-height:80px" placeholder="Busca un Ateca diésel de 2021, hasta 20.000 €"></textarea>'
      + '<div id="rl-err" style="color:#c8232b;font-size:13px;min-height:18px"></div>'
      + '<button type="button" id="rl-g" style="width:100%;border:0;border-radius:12px;padding:13px;background:#14110f;color:#fff;font:600 15px Work Sans,system-ui;cursor:pointer">💾 Guardar lead</button></div>';
    document.body.appendChild(f);
    var $ = function (s) { return f.querySelector(s); }, cerrar = function () { f.remove(); };
    $('#rl-x').onclick = cerrar; f.addEventListener('click', function (e) { if (e.target === f) cerrar(); });
    if (opc.coche) $('#rl-o').value = opc.coche;
    $('#rl-g').onclick = function () {
      var n = $('#rl-n').value.trim(), t = $('#rl-t').value.trim(), e = $('#rl-e').value.trim(), o = $('#rl-o').value.trim(), er = $('#rl-err');
      if (!n && !t && !e && !o) { er.textContent = 'Escribe al menos un dato.'; return; }
      if (t && normTel(t) === null) { er.textContent = 'Revisa el teléfono (ej. 612 345 678 o +44 7700 900123).'; return; }
      if (e && !okMail(e)) { er.textContent = 'Revisa el correo.'; return; }
      guardarLead({ n: n, t: t, e: e, o: o, acc: 'guardado' }); cerrar();
      var a = document.createElement('div'); a.textContent = '✔ Lead guardado'; a.style.cssText = 'position:fixed;left:50%;bottom:26px;transform:translateX(-50%);background:#14110f;color:#fff;padding:11px 18px;border-radius:99px;z-index:99999;font:600 14px Work Sans,system-ui'; document.body.appendChild(a); setTimeout(function () { a.remove(); }, 2600);
      if (opc.alGuardar) opc.alGuardar();
    };
    setTimeout(function () { $('#rl-n').focus(); }, 50);
  }
  return { guardarLead: guardarLead, poner: poner, borrar: borrar, listar: listar, cargar: cargar, sincronizar: sincronizar, csv: csv, descargarCsv: descargarCsv, abrirNuevo: abrirNuevo,
    normTel: normTel, okMail: okMail, alCambiar: function (f) { escuchas.push(f); }, estado: function () { return estado; } };
})();
