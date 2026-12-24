/* ══════════════════════════════════════════════════════════════════
   Automóviles Rueda — "Imprimir folleto" (solo modo asesor, portada)

   Hoja A4 a doble cara EN COLOR (pensada para que también salga bien en
   impresora de blanco y negro: rojo = gris oscuro, sin fondos macizos) con
   TODOS los coches disponibles en este momento, para dejar en la puerta:
   · cara 1: marca, la WEB en grande ("ocasion" en letra hueca: borde rojo /
     oscuro en B/N, relleno blanco) y contacto del asesor;
   · una ficha pequeña por coche (foto, modelo, versión, matriculación, km,
     combustible, cambio y precio), repartidas MIDIENDO lo que cabe;
   · al final de la última cara, recuadro con el QR al catálogo.

   Los datos los escribe generar_web.py en <script id="rd-folleto-datos">
   (coches "Disponible" + datos del asesor del perfil). El botón solo se
   ve con la clase rd-asesor en <html> (5 toques en el nombre, enviar.js).
   ══════════════════════════════════════════════════════════════════ */
(function () {
  const nodo = document.getElementById('rd-folleto-datos');
  if (!nodo) return;
  let D;
  try { D = JSON.parse(nodo.textContent); } catch (_) { return; }

  const esc = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const CSS = `
html:not(.rd-asesor) .rd-folleto-btn { display: none !important; }
body.rd-cx-abierto .rd-folleto-btn { display: none !important; }   /* comparador abierto */
.rd-folleto-btn { position: fixed; left: 14px; bottom: 18px; z-index: 9991; display: flex; align-items: center; gap: 8px;
  padding: 11px 16px; border: 0; border-radius: 999px; background: #14110f; color: #fff; cursor: pointer;
  font: 700 13px 'Work Sans', sans-serif; letter-spacing: .5px; box-shadow: 0 6px 20px rgba(0,0,0,.25); }
.rd-folleto-btn[disabled] { opacity: .6; cursor: wait; }
.rd-folleto-btn small { font-weight: 600; opacity: .7; font-size: 10px; letter-spacing: .6px; text-transform: uppercase; }

#rd-folleto-sheet { display: none; -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }   /* iPhone: Safari agrandaba las letras por su cuenta y tapaba los precios */
@media print {
  @page { size: A4 portrait; margin: 10mm; }
  html, body { background: #fff !important; margin: 0 !important; padding: 0 !important; }
  /* Solo mientras se imprime EL FOLLETO (clase en <body>): en la portada también
     está la impresión del comparador, y si las dos reglas se aplicaban a la vez
     se ocultaba todo y salía la hoja en blanco. */
  body.rd-imp-folleto > *:not(#rd-folleto-sheet) { display: none !important; }
  body.rd-imp-folleto #rd-folleto-sheet { display: block !important; position: static !important; }
  /* iPhone y iPad ponen sus propios márgenes (con fecha y dirección) y cada cara se partía en dos hojas */
  html.rd-ios #rd-folleto-sheet { width: 208mm !important; }
  html.rd-ios #rd-folleto-sheet .flp { margin: 0 auto !important; }
}
#rd-folleto-sheet, #rd-folleto-sheet * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.flp { width: 190mm; height: 276mm; overflow: hidden; display: flex; flex-direction: column; background: #fff; color: #14110f;
  font-family: 'Work Sans', Arial, sans-serif; font-size: 8.5pt; line-height: 1.3; }
.fl-mide .flp { height: 273mm; }
.flp + .flp { break-before: page; page-break-before: always; }
.fl-osw { font-family: 'Oswald', 'Arial Narrow', Arial, sans-serif; }

/* Dirección web: "automovilesrueda" macizo + "ocasion" en letra hueca (borde rojo; oscuro en B/N) */
.fl-dom { font-family: 'Oswald', 'Arial Narrow', Arial, sans-serif; font-weight: 700; letter-spacing: .3pt; line-height: 1; white-space: nowrap; }
.fl-dom .fl-oc { color: #fff; -webkit-text-stroke: .045em #C8232B; letter-spacing: .04em; }
.fl-dom .fl-tld { font-weight: 600; }
.fl-dom .fl-ruta { font-size: .55em; font-weight: 600; }

/* ── Cabecera de la cara 1 (compacta: marca + contacto, y la web en una franja) ── */
.fl-top { display: flex; justify-content: space-between; align-items: flex-end; gap: 6mm;
  border-bottom: 3pt solid #C8232B; padding-bottom: 2.5mm; }
.fl-marca { font-size: 24pt; font-weight: 700; text-transform: uppercase; line-height: 1; letter-spacing: .5pt; white-space: nowrap; }
.fl-lema { font-size: 8pt; font-weight: 600; margin-top: 1.5mm; letter-spacing: .2pt; color: #C8232B; white-space: nowrap; }
.fl-contacto { text-align: right; font-size: 8.5pt; line-height: 1.45; white-space: nowrap; }
.fl-contacto .fl-tel { font-size: 12.5pt; font-weight: 700; }
.fl-contacto .fl-tel small { font-size: 8pt; font-weight: 600; color: #5d5650; }
.fl-web { margin-top: 2.5mm; border: 2pt solid #C8232B; border-radius: 2mm; padding: 2mm 4mm;
  display: flex; justify-content: space-between; align-items: center; gap: 4mm; }
.fl-web-lbl { font-size: 8pt; font-weight: 700; letter-spacing: .5pt; text-transform: uppercase; line-height: 1.3; }
.fl-web .fl-dom { font-size: 19pt; }

/* ── Cabecera de las demás caras ── */
.fl-head2 { display: flex; justify-content: space-between; align-items: baseline; gap: 4mm;
  border-bottom: 2.5pt solid #C8232B; padding-bottom: 1.5mm; font-size: 8.5pt; }
.fl-head2 .fl-marca { font-size: 13pt; }
.fl-head2 .fl-dom { font-size: 13pt; }

/* ── Franja de garantía (arriba de la 2ª cara): centrada, letras parejas ── */
.fl-garantia { margin-top: 2.5mm; border: 2pt solid #C8232B; border-radius: 2mm; padding: 2.2mm 4mm 2mm; text-align: center; }
.fl-gar-tit { font-size: 15pt; font-weight: 700; text-transform: uppercase; letter-spacing: .6pt; line-height: 1.1; }
.fl-gar-tit span { color: #C8232B; }
.fl-gar-txt { font-size: 9.5pt; margin-top: .8mm; }
.fl-gar-nota { font-size: 6.8pt; color: #5d5650; margin-top: .7mm; }

/* ── Coches ── */
.fl-grid { margin-top: 2.5mm; display: grid; grid-template-columns: repeat(3, 1fr); grid-auto-rows: 23.5mm; gap: 2.2mm 3mm; }
.fl-card { border: .8pt solid #9c958b; border-radius: 1.5mm; display: grid; grid-template-columns: 24mm 1fr; overflow: hidden; }
.fl-foto { background: #f2f1ed; overflow: hidden; position: relative; }
.fl-rb { position: absolute; left: 0; top: 0; background: #C8232B; color: #fff; font-size: 6.2pt; font-weight: 800; letter-spacing: .2pt; padding: .8mm 1.6mm; border-radius: 0 0 1.2mm 0; line-height: 1.1; text-transform: uppercase; }
.fl-card.fl-of { border: 1.2pt solid #C8232B; box-shadow: 0 0 0 .5pt #C8232B; }
.fl-ant { font-size: 8pt; font-weight: 600; color: #C8232B; text-align: right; line-height: 1; margin-bottom: .6mm; }
.fl-ant s { text-decoration-thickness: .8pt; }
.fl-fire { color: #C8232B; font-weight: 800; font-size: 6.5pt; text-align: right; letter-spacing: .3pt; }
.fl-foto img { width: 100%; height: 100%; object-fit: cover; display: block; }
.fl-txt { padding: 1.1mm 1.8mm 1mm; display: flex; flex-direction: column; min-width: 0; }
.fl-mod { font-size: 10pt; font-weight: 700; text-transform: uppercase; line-height: 1.05; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fl-ver { font-size: 6.5pt; line-height: 1.15; margin-top: .3mm; color: #222; display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden; }
.fl-dat { font-size: 7.3pt; margin-top: .5mm; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fl-dat b { font-weight: 700; }
.fl-card.fl-pfc { grid-template-columns: 19mm 1fr; }
#rd-folleto-sheet.fl-d2 .fl-card.fl-pfc { grid-template-columns: 17mm 1fr; }
.fl-dat2 { font-size: 6.8pt; display: flex; justify-content: space-between; align-items: baseline; gap: 1mm; }
.fl-dat2 > span:first-child { overflow: hidden; text-overflow: ellipsis; }
.fl-cont { font-size: 6.6pt; color: #222; white-space: nowrap; flex-shrink: 0; }
.fl-cont s { color: #777; }
.fl-pfrow { margin-top: auto; display: flex; justify-content: flex-end; align-items: baseline; gap: 1.2mm; }
.fl-pf-lbl { font-size: 5.8pt; font-weight: 800; letter-spacing: .3pt; text-transform: uppercase; color: #C8232B; }
.fl-pfrow .fl-pre { margin-top: 0; }
.fl-pf sup { font-size: 6.5pt; font-weight: 700; vertical-align: super; line-height: 0; }
.fl-pf { font-size: 12pt; }
.fl-legal { margin-top: 1.5mm; font-size: 5.6pt; line-height: 1.25; color: #444; }
.fl-pre { margin-top: auto; font-size: 12.5pt; font-weight: 700; line-height: 1; text-align: right; color: #C8232B; }

/* ── Cierre con QR (final de la última cara) ── */
.fl-cierre { margin-top: auto; border: 2pt solid #C8232B; border-radius: 3mm; padding: 3mm 5mm;
  display: grid; grid-template-columns: 30mm 1fr; gap: 6mm; align-items: center; }
.fl-cierre svg { width: 30mm; height: 30mm; display: block; }
.fl-cierre-tit { font-size: 15pt; font-weight: 700; text-transform: uppercase; line-height: 1.1; }
.fl-cierre-txt { font-size: 9.5pt; margin-top: 1.5mm; }
.fl-cierre .fl-dom { font-size: 22pt; margin-top: 2mm; display: block; }
.fl-cierre-tel { font-size: 10pt; margin-top: 2.5mm; }
.fl-cierre-tel b { font-size: 12pt; }

.fl-pie { margin-top: 2.5mm; border-top: 1.5pt solid #C8232B; padding-top: 1.5mm; display: flex; justify-content: space-between; gap: 4mm; font-size: 7pt; }
.fl-grid + .fl-pie { margin-top: auto; }
.fl-grid + .fl-legal { margin-top: auto; }
.fl-legal + .fl-pie { margin-top: 1.5mm; }
/* Compactación automática: si los coches no caben en las 2 caras (una hoja A4 por
   los dos lados), maquetar() prueba estos niveles uno tras otro. */
#rd-folleto-sheet.fl-d1 .fl-grid { grid-auto-rows: 21mm; gap: 1.6mm 2.5mm; }
#rd-folleto-sheet.fl-d2 .fl-grid { grid-auto-rows: 19mm; gap: 1.4mm 2.2mm; }
#rd-folleto-sheet.fl-d2 .fl-card { grid-template-columns: 21mm 1fr; }
#rd-folleto-sheet.fl-d2 .fl-mod { font-size: 9pt; }
#rd-folleto-sheet.fl-d2 .fl-dat { font-size: 6.8pt; }
#rd-folleto-sheet.fl-d2 .fl-pre { font-size: 11pt; }
#rd-folleto-sheet.fl-d3 .fl-grid, #rd-folleto-sheet.fl-d4 .fl-grid { grid-template-columns: repeat(4, 1fr); grid-auto-rows: 19mm; gap: 1.4mm 2mm; }
#rd-folleto-sheet.fl-d4 .fl-grid { grid-auto-rows: 17mm; gap: 1.2mm 1.8mm; }
#rd-folleto-sheet.fl-d3 .fl-card, #rd-folleto-sheet.fl-d4 .fl-card { grid-template-columns: 17mm 1fr; }
#rd-folleto-sheet.fl-d3 .fl-mod, #rd-folleto-sheet.fl-d4 .fl-mod { font-size: 8pt; }
#rd-folleto-sheet.fl-d3 .fl-ver, #rd-folleto-sheet.fl-d4 .fl-ver { font-size: 5.8pt; }
#rd-folleto-sheet.fl-d3 .fl-dat, #rd-folleto-sheet.fl-d4 .fl-dat { font-size: 6.2pt; }
#rd-folleto-sheet.fl-d3 .fl-pre, #rd-folleto-sheet.fl-d4 .fl-pre { font-size: 10pt; }
`;
  function estilos() {
    if (document.getElementById('rd-folleto-css')) return;
    const st = document.createElement('style');
    st.id = 'rd-folleto-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  function cargarQR() {
    if (window.qrcode) return Promise.resolve();
    return new Promise((ok, ko) => {
      const s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js';
      s.onload = ok; s.onerror = ko;
      document.head.appendChild(s);
    });
  }
  function qrSVG(url) {
    try {
      const q = window.qrcode(0, 'M');
      q.addData(url);
      q.make();
      return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
    } catch (_) { return ''; }
  }

  const hoy = () => new Date().toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });

  // "automovilesruedaocasion.com/alejandro" → automovilesrueda + [ocasion hueco] + .com + /alejandro
  function dominioHTML(web) {
    const m = /^(.*?)(ocasion)(\.[a-z.]+)(\/.*)?$/i.exec(web || '');
    if (!m) return `<span class="fl-dom">${esc(web)}</span>`;
    return `<span class="fl-dom">${esc(m[1])}<span class="fl-oc">${esc(m[2])}</span><span class="fl-tld">${esc(m[3])}</span>${
      m[4] && m[4] !== '/' ? `<span class="fl-ruta">${esc(m[4])}</span>` : ''}</span>`;
  }

  // Rebajas manuales (/rebajas.json, las edita el asesor en /admin/): mismo criterio que la web (rebajas.js)
  let manuales = {};
  const num = t => parseInt(String(t).replace(/[^\d]/g, ''), 10) || 0;
  const eur = n => Math.round(n).toLocaleString('es-ES', { useGrouping: true }).replace(/,/g, '.') + ' €';
  function antesDe(c) {
    const precio = num(c.precio), m = manuales[c.id];
    if (m && m.descuento > 0) return precio + m.descuento;
    return c.antes_auto > precio ? c.antes_auto : 0;
  }
  // Abreviaturas solo para la línea «combustible · cambio» de las tarjetas con precio financiando (así cabe también el precio de contado)
  const corto = t => /^gasolina y|h[ií]brido/i.test(t || '') ? 'Híbrido' : /autom/i.test(t || '') ? 'Aut.' : /^manual/i.test(t || '') ? 'Man.' : /di[eé]sel/i.test(t || '') ? 'Diésel' : /el[eé]ctric/i.test(t || '') ? 'Eléctrico' : (t || '');
  function tarjeta(c) {
    const antes = antesDe(c), precioN = num(c.precio), oferta = antes > precioN;
    const fecha = c.fecha ? `<b>${esc(c.fecha)}</b>` : '';
    const km = c.km ? `<b>${esc(String(c.km).replace(/\s*km\s*$/i, ''))} km</b>` : '';   // algunos anuncios ya traen «km»
    return `<div class="fl-card${oferta ? ' fl-of' : ''}${c.pf ? ' fl-pfc' : ''}">
  <div class="fl-foto">${c.foto ? `<img src="${esc(c.foto)}" alt="">` : ''}${oferta ? `<span class="fl-rb">${eur(antes - precioN)} dto.</span>` : ''}</div>
  <div class="fl-txt">
    <div class="fl-mod fl-osw">${esc(c.modelo)}</div>
    <div class="fl-ver">${esc(c.version)}</div>
    <div class="fl-dat">${[fecha, km].filter(Boolean).join(' · ')}</div>
    ${c.pf ? `<div class="fl-dat fl-dat2"><span>${esc([corto(c.combustible), corto(c.cambio)].filter(Boolean).join(' · '))}</span><span class="fl-cont">Contado ${oferta ? `<s>${eur(antes)}</s> ` : ''}<b>${esc(c.precio)} €</b></span></div>
    <div class="fl-pfrow"><span class="fl-pf-lbl">Financiando</span><span class="fl-pre fl-pf fl-osw">${eur(c.pf)}<sup>(1)</sup></span></div>`
    : `<div class="fl-dat fl-dat2"><span>${esc([corto(c.combustible), corto(c.cambio)].filter(Boolean).join(' · '))}</span>${oferta ? `<span class="fl-cont">Antes <s>${eur(antes)}</s></span>` : ''}</div>
    <div class="fl-pre fl-osw">${esc(c.precio)} €</div>`}
  </div>
</div>`;
  }

  function cabecera1(a, total) {
    return `
  <div class="fl-top">
    <div>
      <div class="fl-marca fl-osw">Automóviles Rueda</div>
      <div class="fl-lema">Coches de ocasión · SEAT · CUPRA · Das WeltAuto · <b>${total} disponibles hoy</b></div>
    </div>
    <div class="fl-contacto">
      <b>${esc(a.nombre)}</b> · <span class="fl-tel">${esc(a.telefono)}</span> <small>· WhatsApp</small><br>
      ${esc(a.email)}<br>${esc(a.direccion)}
    </div>
  </div>
  <div class="fl-web">
    <span class="fl-web-lbl">Todo el stock actualizado cada día,<br>con fotos, equipamiento y financiación, en</span>
    ${dominioHTML(a.web)}
  </div>`;
  }
  function cabecera2(a) {
    return `
  <div class="fl-head2"><span class="fl-marca fl-osw">Automóviles Rueda</span>${dominioHTML(a.web)}<span>${esc(a.nombre)} · <b>${esc(a.telefono)}</b></span></div>`;
  }
  function garantia() {
    return `
  <div class="fl-garantia">
    <div class="fl-gar-tit fl-osw"><span>5 años</span> de garantía de fábrica*</div>
    <div class="fl-gar-txt">desde la fecha de matriculación en nuestros coches <b>SEAT · CUPRA</b></div>
    <div class="fl-gar-nota">* Disponibilidad según coche y procedencia.</div>
  </div>`;
  }
  function cierre(a, qr) {
    return `
  <div class="fl-cierre">
    <div>${qr}</div>
    <div>
      <div class="fl-cierre-tit fl-osw">¿Quieres ver fotos, equipamiento y financiación?</div>
      <div class="fl-cierre-txt">Escanea el código con la cámara del móvil o entra en</div>
      ${dominioHTML(a.web)}
      <div class="fl-cierre-tel">${esc(a.nombre)} · <b>${esc(a.telefono)}</b> · llamadas y WhatsApp</div>
    </div>
  </div>`;
  }
  const legalPf = () => (D.coches || []).some(c => c.pf) && D.pf_legal ? `<div class="fl-legal"><sup>(1)</sup> ${esc(D.pf_legal)}</div>` : '';
  const pie = (a, p, total) => `<div class="fl-pie"><span>Precios y disponibilidad a ${hoy()} · sujetos a cambios</span><span>${esc(a.web)} · ${esc(a.telefono)}${total > 1 ? ' · ' + p + '/' + total : ''}</span></div>`;

  // Reparto midiendo de verdad (fuera de pantalla): se meten coches en la cara
  // hasta que no caben; la última cara lleva además el cierre con el QR.
  const NIVELES = 5;   // 0 = tamaño normal … 4 = lo más compacto (ver .fl-d1….fl-d4)
  // ¿Se corta el texto de alguna tarjeta (más líneas de las que caben en su altura)? Entonces ese nivel no vale
  const desbordan = hoja => [...hoja.querySelectorAll('.fl-txt')].some(t => t.scrollHeight > t.clientHeight + 1);
  function maquetar(hoja, qr) {
    // Debe entrar en UNA hoja A4 por los dos lados: se compacta hasta que caben
    // en 2 caras (si ni así, se queda con lo más compacto).
    for (let nivel = 0; nivel < NIVELES; nivel++) {
      hoja.className = nivel ? 'fl-d' + nivel : '';
      maquetarNivel(hoja, qr);
      const vale = hoja.children.length <= 2 && !desbordan(hoja);
      hoja.classList.remove('fl-mide');
      if (vale) return;
    }
  }
  function maquetarNivel(hoja, qr) {
    const a = D.asesor || {};
    const coches = D.coches || [];
    hoja.innerHTML = '';
    hoja.style.cssText = 'display:block;position:absolute;left:-10000px;top:0;';
    hoja.classList.add('fl-mide');   // se mide con 3 mm de menos: en papel las letras ocupan algo más y el pie se cortaba
    const sobra = cara => cara.scrollHeight > cara.clientHeight + 1;
    const nuevaCara = () => {
      const cara = document.createElement('div');
      cara.className = 'flp';
      const n = hoja.children.length;   // 0 = cara 1; la 2ª cara lleva la franja de garantía
      cara.innerHTML = (n ? cabecera2(a) : cabecera1(a, coches.length)) + (n === 1 ? garantia() : '')
        + '<div class="fl-grid"></div>' + legalPf() + '<div class="fl-pie"></div>';
      hoja.appendChild(cara);
      return cara;
    };
    let i = 0;
    let cara = nuevaCara();
    for (;;) {
      const grid = cara.querySelector('.fl-grid');
      while (i < coches.length) {
        grid.insertAdjacentHTML('beforeend', tarjeta(coches[i]));
        if (sobra(cara)) { grid.lastElementChild.remove(); break; }
        i++;
      }
      if (i < coches.length) { cara = nuevaCara(); continue; }
      // Todos colocados: el cierre con QR al final de esta cara, o en una cara nueva si no cabe
      cara.querySelector('.fl-pie').insertAdjacentHTML('beforebegin', cierre(a, qr));
      if (sobra(cara) && grid.children.length) {
        cara.querySelector('.fl-cierre').remove();
        // se pasa la última fila de coches a una cara nueva junto con el cierre
        const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length || 3;
        const ultimos = Array.from(grid.children).slice(-cols);
        cara = nuevaCara();
        ultimos.forEach(t => cara.querySelector('.fl-grid').appendChild(t));
        cara.querySelector('.fl-pie').insertAdjacentHTML('beforebegin', cierre(a, qr));
      }
      break;
    }
    const caras = Array.from(hoja.children);
    caras.forEach((c, p) => { c.querySelector('.fl-pie').outerHTML = pie(a, p + 1, caras.length); });
    hoja.removeAttribute('style');
  }

  // El folleto se PREPARA antes (al activar el modo asesor): QR, fuentes, reparto
  // medido y fotos cargadas. Así, al pulsar, window.print() se llama en el MISMO
  // clic: Safari (y otros) no abren la impresión si se llama tras esperas.
  let listo = null;        // fecha (dd/mm/aaaa) con la que se preparó
  let preparando = null;   // promesa en curso
  function hojaFolleto() {
    let hoja = document.getElementById('rd-folleto-sheet');
    if (!hoja) {
      hoja = document.createElement('div');
      hoja.id = 'rd-folleto-sheet';
      document.body.appendChild(hoja);
    }
    return hoja;
  }
  function preparar() {
    if (preparando) return preparando;
    preparando = (async () => {
      estilos();
      await cargarQR().catch(() => null);
      try { const r = await fetch('/rebajas.json', { cache: 'no-store' }); if (r.ok) manuales = await r.json(); } catch (_) {}
      if (document.fonts && document.fonts.ready) await document.fonts.ready;   // medir con la letra definitiva
      const hoja = hojaFolleto();
      maquetar(hoja, qrSVG((D.asesor || {}).url || location.origin + '/'));
      const fotos = Array.from(hoja.querySelectorAll('img')).map(img => img.complete ? null
        : new Promise(ok => { img.onload = img.onerror = ok; })).filter(Boolean);
      await Promise.race([Promise.all(fotos), new Promise(ok => setTimeout(ok, 6000))]);
      listo = hoy();
    })().finally(() => { preparando = null; });
    return preparando;
  }

  // La clase de impresión NO se quita en «afterprint»: Edge y Chrome lo lanzan nada más
  // preparar la vista previa y luego la vuelven a dibujar (al cargar la impresora o cambiar
  // color/papel); sin la clase salía la web entera o la hoja en blanco. Se quita cuando
  // el asesor vuelve a tocar la página.
  if (/iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) document.documentElement.classList.add('rd-ios');
  function lanzarImpresion() {
    document.body.classList.remove('rd-imp-cx');
    document.body.classList.add('rd-imp-folleto');
    setTimeout(() => document.addEventListener('pointerdown',
      () => document.body.classList.remove('rd-imp-folleto'), { once: true }), 300);
    window.print();
  }
  async function imprimir(btn) {
    if (listo === hoy()) { lanzarImpresion(); return; }   // preparado: impresión inmediata
    btn.disabled = true;
    try {
      await preparar();
      lanzarImpresion();
    } finally {
      btn.disabled = false;
    }
  }

  function iniciar() {
    estilos();
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'rd-folleto-btn';
    btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 9V3h10v6M7 18H5a1 1 0 0 1-1-1v-6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v6a1 1 0 0 1-1 1h-2"/><rect x="7" y="14" width="10" height="7" rx="1"/></svg><span>Folleto</span>'; btn.title = 'Imprimir folleto (solo asesor)';
    btn.addEventListener('click', () => imprimir(btn));
    document.body.appendChild(btn);
    window.rdImprimirFolleto = () => imprimir(btn);
    window.rdFolletoListo = () => listo === hoy();
    // En modo asesor se prepara ya (y al activarlo con los 5 toques)
    const siAsesor = () => {
      if (document.documentElement.classList.contains('rd-asesor') && listo !== hoy()) preparar().catch(() => null);
    };
    siAsesor();
    new MutationObserver(siAsesor).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
