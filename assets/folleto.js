/* ══════════════════════════════════════════════════════════════════
   Automóviles Rueda — "Imprimir folleto" (solo modo asesor, portada)

   Hoja A4 a doble cara con el estilo de la web, pensada para impresora en
   BLANCO Y NEGRO (texto en negro puro, coches recortados sin fondo, sin bloques
   macizos salvo la etiqueta de rebaja) con TODOS los coches disponibles en este
   momento, para dejar en la puerta:
   · cara 1: marca, contacto del asesor y la WEB en grande;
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
.flp { width: 190mm; height: 276mm; overflow: hidden; display: flex; flex-direction: column; background: #fff; color: #000;
  font-family: Archivo, Arial, sans-serif; font-size: 8.5pt; font-weight: 450; line-height: 1.3; }
.fl-mide .flp { height: 273mm; }
.flp + .flp { break-before: page; page-break-before: always; }
.fl-an { font-weight: 850; font-variation-settings: "wdth" 125; letter-spacing: -.02em; line-height: 1.1; white-space: nowrap; }

.fl-top { display: flex; justify-content: space-between; align-items: flex-end; gap: 6mm; }
.fl-marca { font-size: 23pt; }
.fl-lema { font-size: 9.5pt; margin-top: 1mm; }
.fl-contacto { text-align: right; font-size: 8.5pt; line-height: 1.35; white-space: nowrap; }
.fl-tel { font-size: 17pt; }
.fl-web { margin-top: 3mm; border: 1.6pt solid #000; border-radius: 4mm; padding: 2.4mm 5mm;
  display: flex; justify-content: space-between; align-items: center; gap: 4mm; font-size: 8.8pt; line-height: 1.25; }
.fl-web .fl-dom { font-size: 16.5pt; }
.fl-oc { color: #7a7a7a; }   /* dirección en dos tonos: «ocasion» en gris, también en blanco y negro */
.fl-head2 { display: flex; justify-content: space-between; align-items: baseline; gap: 4mm; font-size: 9pt; }
.fl-head2 .fl-marca { font-size: 13pt; }

.fl-garantia { margin-top: 2.5mm; border: 1.6pt solid #000; border-radius: 4mm; padding: 2.2mm 5mm; display: flex; align-items: center; gap: 5mm; }
.fl-gar-tit { font-size: 19pt; }
.fl-gar-txt { font-size: 9.5pt; line-height: 1.25; }
.fl-gar-nota { font-size: 7pt; }

/* ── Coches: sin caja ni fondo de foto; una raya fina separa las filas ── */
.fl-grid { margin-top: 2mm; display: grid; grid-template-columns: repeat(3, 1fr); --h: 23.6mm; column-gap: 5mm; grid-auto-rows: minmax(var(--h), 26.5mm); flex: 1 1 0; min-height: 0; }
.fl-mide .fl-grid { grid-auto-rows: var(--h); flex: none; }   /* al medir, altura fija; luego las filas se reparten el hueco */
.fl-card { border-top: .4pt solid #000; display: grid; grid-template-columns: 25mm 1fr; grid-template-rows: 100%; column-gap: 2mm; overflow: hidden; }
.fl-foto { position: relative; display: flex; flex-direction: column; justify-content: center; min-width: 0; }
.fl-foto img { width: 100%; height: auto; max-height: 100%; object-fit: contain; display: block; }
.fl-foto.fo img { border-radius: 1.5mm; }
.fl-rb { position: absolute; left: 0; bottom: 1.2mm; background: #000; color: #fff; font-size: 7.4pt; font-weight: 800; padding: .5mm 1.6mm; border-radius: 1.2mm; line-height: 1.2; white-space: nowrap; }
.fl-txt { padding: 1mm 0 .6mm; display: flex; flex-direction: column; min-width: 0; }
.fl-mod { font-size: 11pt; font-weight: 850; letter-spacing: -.02em; line-height: 1.1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fl-ver { font-size: 6.9pt; line-height: 1.15; font-variation-settings: "wdth" 88; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fl-dat { font-size: 7.4pt; line-height: 1.18; white-space: nowrap; overflow: hidden; }
.fl-dat b { font-weight: 700; }
.fl-pre { margin-top: auto; font-size: 13.6pt; font-weight: 850; letter-spacing: -.035em; line-height: 1.02; white-space: nowrap; }
.fl-pre small { margin-left: .8mm; font-size: 6.8pt; font-weight: 600; letter-spacing: 0; font-variation-settings: "wdth" 66; }
.fl-pre sup { font-size: 6pt; font-weight: 600; line-height: 0; letter-spacing: 0; }
.fl-cont { font-size: 7.4pt; line-height: 1.18; white-space: nowrap; min-height: 1.2em; }
.fl-legal { margin-top: 1.5mm; font-size: 6pt; line-height: 1.28; }

.fl-legal + .fl-cierre { margin-top: 2mm; }
.fl-cierre { margin-top: auto; border: 1.6pt solid #000; border-radius: 4mm; padding: 3.5mm 6mm; display: grid; grid-template-columns: 30mm 1fr; gap: 7mm; align-items: center; }
.fl-cierre svg { width: 30mm; height: 30mm; display: block; }
.fl-cierre-tit { font-size: 14pt; font-weight: 850; letter-spacing: -.02em; line-height: 1.15; }
.fl-cierre-txt { font-size: 9.5pt; margin-top: 1mm; }
.fl-cierre .fl-dom { font-size: 20pt; margin-top: 1mm; }
.fl-cierre-tel { font-size: 10.5pt; margin-top: 1.5mm; }

.fl-pie { margin-top: 2mm; border-top: 1.2pt solid #000; padding-top: 1.2mm; display: flex; justify-content: space-between; gap: 4mm; font-size: 7.4pt; line-height: 1.25; flex: none; }
.fl-grid + .fl-pie, .fl-grid + .fl-legal { margin-top: auto; }
.fl-legal + .fl-pie { margin-top: 1.5mm; }
/* Compactación automática: si los coches no caben en las 2 caras (una hoja A4 por
   los dos lados), maquetar() prueba estos niveles uno tras otro. */
#rd-folleto-sheet.fl-d1 .fl-grid { --h: 21.6mm; }
#rd-folleto-sheet.fl-d1 .fl-card { grid-template-columns: 24mm 1fr; }
#rd-folleto-sheet.fl-d1 .fl-txt { padding: .8mm 0 .3mm; }
#rd-folleto-sheet.fl-d1 .fl-mod { font-size: 10pt; }
#rd-folleto-sheet.fl-d1 .fl-ver { font-size: 6.6pt; }
#rd-folleto-sheet.fl-d1 .fl-dat { font-size: 7pt; }
#rd-folleto-sheet.fl-d1 .fl-pre { font-size: 12.5pt; }
#rd-folleto-sheet.fl-d1 .fl-pre small { font-size: 6.6pt; }
#rd-folleto-sheet.fl-d1 .fl-cont { font-size: 7pt; }
#rd-folleto-sheet.fl-d2 .fl-grid { --h: 19.6mm; }
#rd-folleto-sheet.fl-d2 .fl-card { grid-template-columns: 23mm 1fr; }
#rd-folleto-sheet.fl-d2 .fl-txt { padding: .8mm 0 .3mm; }
#rd-folleto-sheet.fl-d2 .fl-mod { font-size: 9pt; }
#rd-folleto-sheet.fl-d2 .fl-ver { font-size: 6.3pt; }
#rd-folleto-sheet.fl-d2 .fl-dat { font-size: 6.6pt; }
#rd-folleto-sheet.fl-d2 .fl-pre { font-size: 11pt; }
#rd-folleto-sheet.fl-d2 .fl-pre small { font-size: 6.3pt; }
#rd-folleto-sheet.fl-d2 .fl-cont { font-size: 6.6pt; }
#rd-folleto-sheet.fl-d3 .fl-grid { grid-template-columns: repeat(4, 1fr); column-gap: 3.5mm; --h: 19mm; }
#rd-folleto-sheet.fl-d3 .fl-card { grid-template-columns: 17mm 1fr; column-gap: 1.4mm; }
#rd-folleto-sheet.fl-d3 .fl-txt { padding: .8mm 0 .3mm; }
#rd-folleto-sheet.fl-d3 .fl-mod { font-size: 8.4pt; }
#rd-folleto-sheet.fl-d3 .fl-ver { font-size: 6pt; }
#rd-folleto-sheet.fl-d3 .fl-dat { font-size: 6.4pt; }
#rd-folleto-sheet.fl-d3 .fl-pre { font-size: 10.3pt; }
#rd-folleto-sheet.fl-d3 .fl-pre small { font-size: 5.6pt; }
#rd-folleto-sheet.fl-d3 .fl-cont { font-size: 6.2pt; }
#rd-folleto-sheet.fl-d4 .fl-grid { grid-template-columns: repeat(4, 1fr); column-gap: 3.5mm; --h: 17.4mm; }
#rd-folleto-sheet.fl-d4 .fl-card { grid-template-columns: 16mm 1fr; column-gap: 1.4mm; }
#rd-folleto-sheet.fl-d4 .fl-txt { padding: .8mm 0 .3mm; }
#rd-folleto-sheet.fl-d4 .fl-mod { font-size: 8pt; }
#rd-folleto-sheet.fl-d4 .fl-ver { font-size: 5.8pt; }
#rd-folleto-sheet.fl-d4 .fl-dat { font-size: 6pt; }
#rd-folleto-sheet.fl-d4 .fl-pre { font-size: 9pt; }
#rd-folleto-sheet.fl-d4 .fl-pre small { font-size: 5.4pt; }
#rd-folleto-sheet.fl-d4 .fl-cont { font-size: 5.8pt; }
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

  const dosTonos = web => esc(web).replace(/(rueda)(ocasion)/i, '$1<span class="fl-oc">$2</span>');
  const dominioHTML = web => `<div class="fl-dom fl-an">${dosTonos(web)}</div>`;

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
  const corto = t => /mild/i.test(t || '') ? 'Microhíbrido' : /^gasolina y|h[ií]brido/i.test(t || '') ? 'Híbrido' : /autom/i.test(t || '') ? 'Aut.' : /^manual/i.test(t || '') ? 'Man.' : /di[eé]sel/i.test(t || '') ? 'Diésel' : /el[eé]ctric/i.test(t || '') ? 'Eléctrico' : (t || '');
  function tarjeta(c) {
    const antes = antesDe(c), precioN = num(c.precio), oferta = antes > precioN;
    const fecha = c.fecha ? `<b>${esc(c.fecha)}</b>` : '';
    const km = c.km ? `<b>${esc(String(c.km).replace(/\s*km\s*$/i, ''))} km</b>` : '';   // algunos anuncios ya traen «km»
    // Coche recortado; si aún no tiene recorte, el <img> cambia solo a la foto normal
    return `<div class="fl-card">
  <div class="fl-foto"><img src="/web_fotos/nueva/${esc(c.id)}_v.webp" data-foto="${esc(c.foto || '')}" alt="" onerror="this.onerror=null;this.parentNode.classList.add('fo');if(this.dataset.foto)this.src=this.dataset.foto">${oferta ? `<span class="fl-rb">−${eur(antes - precioN)}</span>` : ''}</div>
  <div class="fl-txt">
    <div class="fl-mod">${esc(String(c.modelo).replace('Leon', 'León'))}</div>
    <div class="fl-ver">${esc(c.version)}</div>
    <div class="fl-dat">${[fecha, km].filter(Boolean).join(', ')}</div>
    <div class="fl-dat">${esc([corto(c.combustible), String(c.cambio || '').replace('Automatico', 'Automático')].filter(Boolean).join(', '))}</div>
    <div class="fl-pre">${c.pf ? `${eur(c.pf)}<small> financiando <sup>(1)</sup></small>` : `${esc(c.precio)} €`}</div>
    <div class="fl-cont">${c.pf ? `Contado ${oferta ? `<s>${eur(antes)}</s> ` : ''}<b>${esc(c.precio)} €</b>` : oferta ? `Antes <s>${eur(antes)}</s>` : 'Al contado'}</div>
  </div>
</div>`;
  }

  function cabecera1(a, total) {
    return `
  <div class="fl-top">
    <div>
      <div class="fl-marca fl-an">Automóviles Rueda</div>
      <div class="fl-lema"><b>${total} coches disponibles hoy.</b> SEAT, CUPRA y multimarca</div>
    </div>
    <div class="fl-contacto">
      <b>${esc(a.nombre)}</b>, llamadas y WhatsApp
      <div class="fl-tel fl-an">${esc(a.telefono)}</div>
      ${esc(String(a.direccion || '').replace(' · ', ', '))}
    </div>
  </div>
  <div class="fl-web">
    <span>Fotos, equipamiento y financiación,<br>actualizado cada día</span>
    ${dominioHTML(a.web)}
  </div>`;
  }
  function cabecera2(a) {
    return `
  <div class="fl-head2"><span class="fl-marca fl-an">Automóviles Rueda</span><span>${dosTonos(a.web)}</span><span>${esc(a.nombre)}, <b>${esc(a.telefono)}</b></span></div>`;
  }
  function garantia() {
    return `
  <div class="fl-garantia">
    <div class="fl-gar-tit fl-an">5 años de garantía*</div>
    <div class="fl-gar-txt">De fábrica, desde la fecha de matriculación, en nuestros SEAT y CUPRA.
    <div class="fl-gar-nota">* Disponibilidad según coche y procedencia.</div></div>
  </div>`;
  }
  function cierre(a, qr) {
    return `
  <div class="fl-cierre">
    <div>${qr}</div>
    <div>
      <div class="fl-cierre-tit">¿Quieres ver fotos, equipamiento y financiación?</div>
      <div class="fl-cierre-txt">Escanea el código con la cámara del móvil o entra en</div>
      ${dominioHTML(a.web)}
      <div class="fl-cierre-tel">${esc(a.nombre)}, <b>${esc(a.telefono)}</b>, llamadas y WhatsApp. ${esc(a.email)}</div>
    </div>
  </div>`;
  }
  const legalPf = () => (D.coches || []).some(c => c.pf) && D.pf_legal ? `<div class="fl-legal"><sup>(1)</sup> ${esc(D.pf_legal)}</div>` : '';
  const pie = (a, p, total) => `<div class="fl-pie"><span>Precios y disponibilidad a ${hoy()}, sujetos a cambios</span><span>${esc(a.telefono)}${total > 1 ? ', página ' + p + ' de ' + total : ''}</span></div>`;

  // Reparto midiendo de verdad (fuera de pantalla): se meten coches en la cara
  // hasta que no caben; la última cara lleva además el cierre con el QR.
  const NIVELES = 5;   // 0 = tamaño normal … 4 = lo más compacto (ver .fl-d1….fl-d4)
  // ¿Se corta el texto de alguna tarjeta (más líneas de las que caben en su altura)? Entonces ese nivel no vale
  const desbordan = hoja => [...hoja.querySelectorAll('.fl-txt')].some(t => t.scrollHeight > t.clientHeight + 1 || [...t.querySelectorAll('.fl-dat,.fl-pre,.fl-cont')].some(e => e.scrollWidth > t.clientWidth + 1));
  function maquetar(hoja, qr) {
    // Debe entrar en UNA hoja A4 por los dos lados: se compacta hasta que caben
    // en 2 caras (si ni así, se queda con lo más compacto).
    for (let nivel = 0; nivel < NIVELES; nivel++) {
      hoja.className = nivel ? 'fl-d' + nivel : '';
      maquetarNivel(hoja, qr);
      const vale = hoja.children.length <= 2 && !desbordan(hoja);
      hoja.classList.remove('fl-mide');
      if (vale) break;
    }
    hoja.removeAttribute('style');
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
    // Nombres y versiones largos: se estrecha la letra antes que cortar el texto
    hoja.querySelectorAll('.fl-mod,.fl-ver').forEach(e => {
      for (const w of [92, 84, 76, 68, 62]) { if (e.scrollWidth <= e.clientWidth) break; e.style.fontVariationSettings = '"wdth" ' + w; }
      for (let n = 0; n < 4 && e.scrollWidth > e.clientWidth; n++) e.style.fontSize = parseFloat(getComputedStyle(e).fontSize) * .95 + 'px';
    });
    hoja.querySelectorAll('.fl-web .fl-dom,.fl-cierre .fl-dom').forEach(e => {   // la dirección, en una línea
      const c = e.closest('.fl-web,.fl-cierre');
      for (let n = 0; n < 24 && c.scrollWidth > c.clientWidth; n++) e.style.fontSize = parseFloat(getComputedStyle(e).fontSize) * .96 + 'px';
    });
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
      if (document.fonts) await Promise.race([Promise.all(['450 12px Archivo', '850 20px Archivo'].map(f => document.fonts.load(f, 'Aéñ€0'))), new Promise(ok => setTimeout(ok, 4000))]).catch(() => null);   // medir con la letra definitiva
      const hoja = hojaFolleto();
      maquetar(hoja, qrSVG((D.asesor || {}).url || location.origin + '/'));
      const fotos = Array.from(hoja.querySelectorAll('img')).map(img => img.complete && img.naturalWidth ? null
        : new Promise(ok => img.addEventListener('load', ok))).filter(Boolean);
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
