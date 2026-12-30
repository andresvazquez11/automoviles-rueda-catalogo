"""
catalogo_nuevo.py
=================
Catálogo nuevo por modelos (portada + una página por coche, para cada asesor). Lo llama generar_web.py al terminar y usa
sus mismas funciones: precios, «antes», financiado, etiquetas, traducciones y bloques de la ficha. Aquí no se calcula nada.

- PRUEBA = True: se escribe en /nueva/, fuera de buscadores y sin estadísticas. La web actual no cambia.
- PRUEBA = False: es LA web. Portada y /coches/ son las nuevas; las fichas anteriores (la calculadora completa, los enlaces de
  simulación y la impresión) pasan a /motor/, que no sale en Google. Las páginas internas antiguas llevan a su sitio en /panel/.
- A mano, en segundos y sin leer Das WeltAuto:  python3 catalogo_nuevo.py
- Pantallas: assets/nueva/. Recortes: recortar_nuevos.py.
- NADA PRIVADO: ni matrícula, ni costes, ni márgenes (lo comprueba tests/test_catalogo_nuevo.py).
"""
from __future__ import annotations

import html
import json
import re
from pathlib import Path

import aleman
import confianza_dwa
import ficha_tecnica
import precio_fin
import prensa
import pruebas
import recortar_nuevos

BASE_DIR = Path(__file__).parent
PRUEBA = False
CARPETA = "nueva" if PRUEBA else ""
FICHAS = "coches" if PRUEBA else "motor"   # dónde escribe generar_web.py las fichas de siempre
ANTIGUAS = {"historial": "seguimiento", "compras": "compras", "estadisticas": "ventas", "stock": "stock"}
JS = ("base", "catalogo", "mas", "contacta", "pagina", "arranque")
REDES = {"instagram": "Instagram", "facebook": "Facebook", "tiktok": "TikTok"}
TITULO = "Coches de ocasión en Vélez-Málaga y Málaga · SEAT, CUPRA y multimarca · Automóviles Rueda"
FUENTE = "https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..900&display=swap"


def _j(o) -> str:
    """JSON que se puede meter dentro de <script>."""
    return json.dumps(o, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")


def _plano(t: str) -> str:
    return html.unescape(re.sub(r"<[^>]+>", "", t)).strip()


def _numero(t) -> int:
    return int(re.sub(r"\D", "", str(t or "0").split(",")[0]) or 0)


def ruta(perfil: dict) -> str:
    """Carpeta web del asesor, con / al principio y al final."""
    return "/" + "".join(p + "/" for p in (CARPETA, perfil["carpeta"]) if p)


# Los extras que más preguntan. Salen del equipamiento de cada coche; si no aparece, es que la ficha no lo dice
EXTRAS = {
    "camara": r"c[aá]maras? (de )?(marcha atr[aá]s|trasera|visi[oó]n trasera|aparcamiento)|c[aá]maras frontal y de marcha atr[aá]s|traser[oa]s[^,;]*(radar|sensor) y c[aá]mara",
    "sensores": r"sensor(es)? de (parking|aparcamiento)|distancia de aparcamiento|ayuda de aparcamiento|park assist",
    "carplay": r"app-connect|full link|car ?play|android auto",
    "navegador": r"(?<!sin )(sistema|aparato) de navegaci[oó]n",
    "calefac": r"calefacci[oó]n en los asientos|asientos[^,;]{0,40}(calefactables|calefactados)",
    "techo": r"techo (panor[aá]mico|solar|corredizo)|techo de cristal",
    "enganche": r"enganche para remolque|gancho de remolque|dispositivo de remolque",
    # los que solo cuentan para la barra de equipamiento del asesor
    "sens_del": r"(aparcamiento|parking)[^,;]{0,25}delant",
    "crucero": r"crucero adaptativ|velocidad de crucero adaptativ|control de distancia(?! de aparc)|(?<!sin )\bacc\b",
    "clima": r"climatronic|climatizador|bizona|trizona|3 zonas|aire acondicionado[^,;]{0,20}autom",
    "sinllave": r"keyless|sin llave",
    "cuadro": r"cockpit|cuadro (de (mandos|instrumentos) )?(digital|virtual)|instrumentaci[oó]n digital",
    "led": r"faros(?! antiniebla)[^,;]{0,30}\bled\b|full led|matrix",
    "cargador": r"wireless charg|carga inal[aá]mbrica|cargador inal",
    "porton": r"port[oó]n[^,;]{0,30}el[eé]ctric|pedal virtual",
    "angulo": r"[aá]ngulo muerto|cambio de carril|side assist",
    "llantas17": r"llantas[^,;]{0,60}\b1[789](\"|'| pulgadas|x|\))|\b[678](,5)?j ?x ?1[789]",
}
# Las 14 cosas que suman en la barra («¿está bien equipado?»)
PUNTUAN = ("camara", "sens_del", "carplay", "crucero", "clima", "sinllave", "cuadro",
           "led", "cargador", "navegador", "calefac", "porton", "angulo", "llantas17")
GAMAS = r"\b(FR Plus|FR XS|FR|X-?Perience|Style Plus|Style|VZ|Advance|Beyond|Endurance|Reference|First Edition|Special Edition)\b"


def gama(version: str) -> str:
    return " ".join(dict.fromkeys(re.findall(GAMAS, version or "", re.I)))


def extras(car: dict, ficha: "dict | None") -> "list | None":
    textos = list(car.get("equipamiento") or [])
    for bloque in ((ficha or {}).get("serie"), (ficha or {}).get("extras")):
        for grupo in (bloque or {}).values():
            textos += grupo if isinstance(grupo, list) else [grupo]
    if not textos:
        return None
    textos = [str(t).lower() for t in textos]
    return [clave for clave, patron in EXTRAS.items() if any(re.search(patron, t) for t in textos)]


def datos_coche(G, car: dict, hist: dict, fotos: list, ficha: "dict | None", recortes: dict) -> dict:
    i = G.id_estable_coche(car)
    pf = precio_fin.calcular(car) if car["estado"] != "No disponible" else None
    cuota = G._cuota_display(car) if (car.get("financiacion") or {}).get("cuota") else 0
    return {
        "id": i, "archivo": G.archivo_ficha(car), "modelo": car["modelo"].replace("Leon", "León"), "version": car["version"],
        "precio": _numero(car["precio"]), "pf": pf["pf"] if pf else 0, "pfc": int(bool(pf and pf["origen"] == "campana")), "antes": G.precio_antes_auto(car, hist), "km": _numero(car.get("km")),
        "estado": "Reservado" if car["estado"] == "No disponible" else "Disponible", "comb": car.get("combustible", ""),
        "cambio": car.get("cambio", ""), "anio": str(G.anio_coche(car)), "fecha": car.get("fecha", ""), "color": car.get("color", ""),
        "novedad": car["estado"] != "No disponible" and G.es_novedad(car, hist),
        "cuota": f"Desde {cuota:.0f} €/mes" if cuota else "",
        "garantia": _plano(confianza_dwa.pastilla_tarjeta_html(ficha, lambda es, *_: es)).replace("🛡", "").strip(),
        "ex": extras(car, ficha), "gama": gama(car["version"]),
        # sin extras publicados en el anuncio solo se conoce lo de serie: la barra lo avisa
        "completa": bool((ficha or {}).get("extras")),
        "fotos": fotos, "recorte": f"/web_fotos/nueva/{i}_v.webp" if i in recortes else (fotos[0] if fotos else ""),
    }


def bloques(G, car: dict, perfil: dict, ficha: "dict | None") -> str:
    """El detalle de la ficha: exactamente los mismos bloques que la web de siempre."""
    s, datos = G.i18n_span, G.datos_perfil(perfil)
    t = G.bloque_ejemplo_financiacion(car, datos) + prensa.bloque_html(car, prensa.cargar(), s)
    if ficha:
        t += ficha_tecnica.bloques_html(ficha, car, s)
    elif car.get("equipamiento"):
        t += ('<section class="ft-card"><h3 class="ft-h">' + s("Equipamiento", "Equipment") + '</h3><div class="ft-chips">'
              + "".join(f'<span class="ft-chip">{html.escape(e)}</span>' for e in car["equipamiento"]) + "</div></section>")
    t += pruebas.bloque_html(car, pruebas.cargar(), s) + confianza_dwa.tarjeta_ficha_html(ficha, s)
    url = car.get("url_motorflash") or (G.DASWELTAUTO + car["url"] if car.get("url") else "")
    if url:
        t += f'<p class="orig"><a href="{html.escape(url)}" target="_blank" rel="noopener">Ver ficha original en Das WeltAuto</a></p>'
    return (t.replace("__TEL_HREF__", datos["telefono_tel_href"]).replace("__TEL_DISPLAY__", datos["telefono"])
             .replace("__NOMBRE_CORTO__", datos["nombre_corto"]))


def idiomas(G, coches: list, trads: dict, paginas: list) -> dict:
    """{español: [inglés, alemán]} de los textos que pinta el catálogo y no están dentro de un i18n_span."""
    dic = {}
    for t in paginas:
        for m in re.finditer(r'data-es="([^"]*)" data-en="([^"]*)"(?: data-de="([^"]*)")?', t):
            es, en, de = (html.unescape(x or "") for x in m.groups())
            if en and len(es) < 260 and not es.startswith("Última actualización"):   # lleva la hora: cambiaría todas las fichas en cada pasada
                dic.setdefault(es, [en, de or en])
    for c in coches:
        tr = trads[c["n"]]
        dic[c["version"]] = [tr["version_en"], aleman.de(c["version"], tr["version_en"])]
        if c.get("color"):
            dic[c["color"]] = [tr["color_en"], aleman.de(c["color"], tr["color_en"])]
    return dic


def historial(G, coches: list, hist: dict) -> list:
    eur, out = (lambda n: f"{n:,}".replace(",", ".") + " €"), []
    for c in coches:
        v = sorted(hist.get(G.id_estable_coche(c)) or hist.get(c.get("url") or "", []), key=lambda r: r["fecha"])
        h = [(b["fecha"], a["precio"], b["precio"]) for a, b in zip(v, v[1:]) if a["precio"] != b["precio"]]
        if h:
            out.append((h[-1][0], {"c": c["modelo"].replace("Leon", "León") + " " + c["version"],
                                   "h": [["/".join(reversed(f.split("-"))), f"{eur(a)} a {eur(b)}"] for f, a, b in reversed(h)]}))
    return [x for _, x in sorted(out, key=lambda x: x[0], reverse=True)]


def ficha_motor(t: str) -> str:
    """Ficha de siempre dentro de /motor/: fuera de Google y contando sus visitas en la dirección buena del coche."""
    if PRUEBA or 'name="robots"' in t.split("</head>", 1)[0]:
        return t
    t = t.replace("<head>", '<head>\n<meta name="robots" content="noindex">', 1)
    return t.replace("<script data-goatcounter=", "<script>window.goatcounter={path:p=>p.replace('/motor/','/coches/')}</script><script data-goatcounter=", 1)


def estrenar(G) -> None:
    """La primera vez que esto es la web: las fichas de siempre se mudan de /coches/ a /motor/."""
    for p in G.PERFILES:
        base = BASE_DIR / p["carpeta"] if p["carpeta"] else BASE_DIR
        if (base / "motor").exists():
            continue
        (base / "motor").mkdir()
        for f in (base / "coches").glob("*.html"):
            (base / "motor" / f.name).write_text(ficha_motor(f.read_text(encoding="utf-8")), encoding="utf-8")


def redireccion(destino: str) -> str:
    """Página interna antigua: lleva a su pantalla del Panel. Si traía un coche concreto (#f-…, #ent=…, #camara), lo conserva."""
    return f'''<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="robots" content="noindex, nofollow"><title>Panel</title>
<script>location.replace("/panel/"+(/^#(f-|ent=|camara)/.test(location.hash)?location.hash:"#{destino}"))</script></head>
<body><a href="/panel/#{destino}">Abrir el Panel</a></body></html>
'''


def zona_asesor(G, perfil: dict) -> dict:
    """Direcciones de lo que solo se abre con la contraseña. Aquí no va ningún dato privado."""
    carpeta = f'/{perfil["carpeta"]}/' if perfil["carpeta"] else "/"
    a, raiz = lambda n: G.asset(n), f"/{CARPETA}/" if CARPETA else "/"
    return {"motor": carpeta + ("coches/" if PRUEBA else "motor/"), "panel": raiz + "panel/", "base": raiz + "panel/base.enc.json", "folleto": ruta(perfil) + "folleto/",
            "asesores": [[p["nombre"].split(" ")[0], ruta(p)] for p in G.PERFILES], "gestion": a("gestion.js"), "aseCss": a("nueva/ase.css"),
            "ase": [a(n) for n in ("leads.js", "asesor.js", "avisos.js", "escaner.js", "nueva/almacen.js", "nueva/buscador.js", "nueva/ventanas-lead.js", "nueva/ase.js", "nueva/calcula.js")]}


def pagina(G, perfil: dict, cab: str, cuerpo: str, lista: list, cfg: dict, v: dict) -> str:
    d, dire = G.datos_perfil(perfil), perfil["direccion"]
    per = [d["nombre"], d["telefono"], d["email"], perfil["avatar"], f'{dire["calle"]}, {dire["cp"]} {dire["localidad"]}',
           f'{dire["lat"]},{dire["lng"]}', dire["localidad"]]
    orden = ("instagram", "facebook", "tiktok")
    redes = [[REDES[k], u] for k, u in sorted(perfil["redes"], key=lambda r: orden.index(r[0]))]
    base = ruta(perfil)
    conf = {**cfg, "raiz": base, "titulo": TITULO, "dominio": d["dominio_pagina"] + "/coches/", "destacados": perfil.get("destacados_de", perfil["id"]), **zona_asesor(G, perfil)}
    return f'''<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
{'<meta name="robots" content="noindex">' if PRUEBA else '<link rel="manifest" href="/manifest.webmanifest"><script src="/pwa.js" defer></script>'}
<meta name="theme-color" content="#0c1b2a">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
{cab}
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="{FUENTE}">
<link rel="stylesheet" href="{G.asset("nueva/catalogo.css")}">
<link rel="stylesheet" href="{G.asset("nueva/contacta.css")}">
<link rel="stylesheet" href="{G.asset("nueva/pagina.css")}">
<noscript><style>#detalle{{display:block;padding:90px 20px}}#bar,#bus{{display:none!important}}</style></noscript>
</head>
<body>
<div class="top"><button class="anc" id="nom">Automóviles Rueda</button><button class="idi" data-idi data-no aria-label="Idioma">ES</button></div>
<main><div id="of"></div><section id="bus"><h2>Busca el tuyo</h2><label class="bu"><span id="i4"></span><input id="qp" type="search" placeholder="Modelo, motor o año" enterkeyhint="search" autocomplete="off"></label><div class="desl" id="rap"></div><p id="cue" role="status"></p></section><div id="m"><nav class="ssr">{"".join(f'<a href="{base}coches/{c["archivo"]}">{html.escape(c["modelo"] + " " + c["version"])}, {c["precio"]} €</a>' for c in lista)}</nav></div></main>
{cuerpo}
<nav id="bar" aria-label="Buscar en el catálogo"><button id="bm"><i></i><b>Modelos</b><span id="i1"></span></button><button id="bf" aria-label="Buscar y filtrar" style="padding:0 11px"><span id="i2"></span><em></em></button><button id="bh" aria-label="Favoritos" style="padding:0 11px"><span id="i3"></span><em></em></button><button id="bw"></button></nav>
<script>window.PER={_j(per)};window.REDES={_j(redes)};window.CFG={_j(conf)};</script>
<script src="/{CARPETA + "/" if CARPETA else ""}datos.js?v={v["datos"]}"></script>
<script>COCHES.forEach(c=>c.url=CFG.raiz+'coches/'+c.archivo)</script>
{"".join(f'<script src="{G.asset(f"nueva/{n}.js")}"></script>' for n in JS)}
{"" if cuerpo else G.SCRIPT_VERSION_WEB}
{"" if PRUEBA else "<script>window.goatcounter={no_onload:true}</script>" + G.goatcounter_script_html()}
</body>
</html>
'''


def pagina_panel(G, perfil: dict, v: dict) -> str:
    """Panel del asesor (una página para los tres). Aquí solo va el programa: los datos llegan cifrados y se abren con la contraseña."""
    a, z, cat = G.asset, zona_asesor(G, perfil), ruta(perfil)
    conf = {**{k: z[k] for k in ("panel", "base", "folleto")}, "cat": cat, "titulo": "Panel · Automóviles Rueda", "interior": a("nueva/interior.css"),
            "pantallas": [a(f"nueva/{n}.js") for n in ("panel", "zonas", "leads-lista", "informes")]}
    previos = ("nueva/base", "leads", "asesor", "avisos", "escaner", "nueva/almacen", "nueva/buscador", "nueva/ventanas-lead")
    return f'''<!DOCTYPE html>
<html lang="es" data-modo="oscuro">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<title>Panel · Automóviles Rueda</title>
<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" content="#0c1520">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="{FUENTE}">
<link rel="stylesheet" href="{a("nueva/panel.css")}">
</head>
<body>
<nav id="nav" aria-label="Zonas"></nav>
<main id="m"><section class="ent" id="ent"><h1>Automóviles Rueda</h1><p role="status">Zona privada del asesor.</p><button class="gua">Entrar</button><a class="chip" style="margin:auto" href="{cat}">Ir a la web de coches</a></section></main>
<script>window.RD_NUEVA=1;window.CFG={_j(conf)};Object.defineProperty(CFG,'raiz',{{get:()=>location.pathname+location.hash}});</script>
<script src="/{CARPETA + "/" if CARPETA else ""}datos.js?v={v["datos"]}"></script>
{"".join(f'<script src="{a(n + ".js")}"></script>' for n in previos)}
<script src="{a("nueva/entra-panel.js")}"></script>
</body>
</html>
'''


def pagina_folleto(G, perfil: dict, cars: list, rutas: dict) -> str:
    return (BASE_DIR / "assets/nueva/folleto.html").read_text(encoding="utf-8").replace("__VOLVER__", ruta(perfil)).replace("__JS__", G.asset("folleto.js")).replace(
        "__DATOS__", G.datos_folleto_json(cars, rutas, perfil).replace("</", "<\\/"))


def cab_coche(G, car: dict, perfil: dict, fotos: list) -> str:
    titulo, desc = G.textos_coche(car, perfil)
    e, dom, arch = html.escape, G.datos_perfil(perfil)["dominio_pagina"], G.archivo_ficha(car)
    canon = f"{G.DOMINIO_BASE}/coches/{arch}"
    img = f'<meta property="og:image" content="{dom}{fotos[0]}">' if fotos else ""
    return f'''<title>{e(titulo)}</title>
<meta name="description" content="{e(desc)}">
<meta property="og:type" content="product">
<meta property="og:title" content="{e(titulo)}">
<meta property="og:description" content="{e(desc)}">
{img}
<meta property="og:url" content="{dom}/coches/{arch}">
<link rel="canonical" href="{canon}">
{G.jsonld_coche(car, perfil, canon, G.DOMINIO_BASE + fotos[0] if fotos else "")}'''


def paginas_sueltas(G, perfil: dict, hist: dict, n: int) -> list:
    """/quienes-somos/ e /historial-precios/: misma dirección de siempre; abren la portada con esa hoja delante."""
    out = []
    for carpeta, ver, t in (("quienes-somos", "somos", G.build_quienes_somos_html(perfil, n)), ("historial-precios", "histo", "")):
        cab = "\n".join(l for l in t.split("<head>", 1)[-1].split("</head>", 1)[0].splitlines()
                        if l.strip().startswith(("<title>", '<meta name="description"', '<meta property="og:', '<link rel="canonical"', '<script type="application/ld+json"')))
        if t:
            texto = " ".join(_plano(x) for x in re.findall(r"<(?:h1|h2|p)\b[^>]*>(.*?)</(?:h1|h2|p)>", t.split("<body", 1)[1], re.S))
        else:
            cab, texto = '<title>Automóviles Rueda</title>\n<meta name="robots" content="noindex, follow">', ""   # solo se abre en modo asesor
        out.append((carpeta, cab, f'<article id="detalle" data-ver="{ver}"><p>{html.escape(texto)}</p></article>'))
    return out


def cab_portada(G, perfil: dict, n: int) -> str:
    return f'''<title>{TITULO}</title>
<meta name="description" content="{n} coches de ocasión y seminuevos con garantía oficial Das WeltAuto en Vélez-Málaga y Málaga (Axarquía). SEAT, CUPRA y multimarca, financiación y entrega. Automóviles Rueda.">
{G.og_portada_html(perfil, n)}
<link rel="canonical" href="{G.DOMINIO_BASE}/">
<script type="application/ld+json">{json.dumps({"@context": "https://schema.org", **G.jsonld_concesionario(perfil)}, ensure_ascii=False)}</script>'''


def generar(G, coches: list, todos: list, fotos_por: dict, trads: dict, fichas: dict) -> None:
    import hashlib
    hist, rec, k = G._cargar_historial_precios(), recortar_nuevos.cargar_registro(), ficha_tecnica.clave_ficha
    rec = {i for i in rec if (recortar_nuevos.DESTINO / f"{i}_v.webp").exists()}
    coches = G.orden_portada(coches, hist)
    lista = [datos_coche(G, c, hist, fotos_por.get(c["n"], []), fichas.get(k(c)), rec) for c in coches]
    raiz = BASE_DIR / CARPETA
    raiz.mkdir(exist_ok=True)
    if not PRUEBA:
        estrenar(G)
        for carpeta, destino in ANTIGUAS.items():
            (raiz / carpeta).mkdir(exist_ok=True)
            (raiz / carpeta / "index.html").write_text(redireccion(destino), encoding="utf-8")
    huella = lambda t: hashlib.md5(t.encode()).hexdigest()[:8]

    def pon(nombre: str, texto: str) -> str:
        (raiz / nombre).write_text(texto, encoding="utf-8")
        return f'/{CARPETA + "/" if CARPETA else ""}{nombre}?v={huella(texto)}'

    datos = G.versionar_fotos("window.COCHES=" + _j(lista) + ";")
    pon("datos.js", datos)
    det = {p["id"]: {c["n"]: "" if c["estado"] == "Retirado" else bloques(G, c, p, fichas.get(k(c))) for c in todos} for p in G.PERFILES}
    propias = [G.build_quienes_somos_html(G.PERFILES[0], len(lista))]
    dic = idiomas(G, todos, trads, propias + [G.build_card_html(c, hist, [], trads[c["n"]], "", fichas.get(k(c))) for c in coches])
    cmp_ = BASE_DIR / "comparador.json"
    cfg = {"idiomas": pon("idiomas.js", "window.DIC=" + _j(dic) + ";"), "historial": pon("historial.json", _j(historial(G, coches, hist))),
           "comparador": f"/comparador.json?v={huella(cmp_.read_text(encoding='utf-8'))}",
           "auto": [x["id"] for x in G.destacados_automaticos(coches, {c["n"]: fotos_por.get(c["n"], []) for c in coches}, hist)]}
    v = {"datos": huella(datos)}
    vigentes = {G.archivo_ficha(c) for c in todos}
    for p in G.PERFILES:
        out = raiz / p["carpeta"] if p["carpeta"] else raiz
        (out / "coches").mkdir(parents=True, exist_ok=True)
        (out / "index.html").write_text(G.versionar_fotos(pagina(G, p, cab_portada(G, p, len(lista)), "", lista, cfg, v)), encoding="utf-8")
        for carpeta, cab, cuerpo in paginas_sueltas(G, p, hist, sum(c["estado"] == "Disponible" for c in coches)):
            (out / carpeta).mkdir(exist_ok=True)
            (out / carpeta / "index.html").write_text(G.versionar_fotos(pagina(G, p, cab, cuerpo, lista, cfg, v)), encoding="utf-8")
        (out / "folleto").mkdir(exist_ok=True)
        (out / "folleto/index.html").write_text(G.versionar_fotos(pagina_folleto(G, p, coches, fotos_por)), encoding="utf-8")
        for c in todos:
            f, modelo = fotos_por.get(c["n"], []), c["modelo"].replace("Leon", "León")
            cuerpo = (f'<article id="detalle" data-id="{G.id_estable_coche(c)}" data-modelo="{html.escape(modelo)}" data-precio="{_numero(c["precio"])}">'
                      f'<h1>{html.escape(modelo + " " + c["version"])}</h1>'
                      + ("<p>Vendido</p>" if c["estado"] == "Retirado" else f'<p>{c["precio"]} €, {c.get("km", "")} km, {c.get("fecha", "")}</p>')
                      + det[p["id"]][c["n"]] + "</article>")
            (out / "coches" / G.archivo_ficha(c)).write_text(
                G.versionar_fotos(pagina(G, p, cab_coche(G, c, p, f), cuerpo, [], cfg, v)), encoding="utf-8")
        for f in (out / "coches").glob("*.html"):
            if f.name not in vigentes:
                f.unlink()
    (raiz / "panel").mkdir(exist_ok=True)
    (raiz / "panel/index.html").write_text(pagina_panel(G, G.PERFILES[0], v), encoding="utf-8")
    print(f"  Catálogo {'en pruebas, /nueva/' if PRUEBA else 'publicado'}: {len(lista)} coches, {sum(c['recorte'].endswith('_v.webp') for c in lista)} con recorte, "
          f"{len(todos)} fichas × {len(G.PERFILES)} asesores")


def main() -> None:
    """Rehace solo el catálogo nuevo con lo que ya está publicado (fotos, fichas y traducciones guardadas)."""
    import generar_web as G
    todos = json.loads(G.JSON_PATH.read_text(encoding="utf-8"))
    G.aplicar_reservas_manuales(todos)
    fotos = {}
    for c in todos:
        l = c.get("fotos", []) if c.get("fuente") == "motorflash" else [f"web_fotos/{c['n']:02d}/{f.name}" for f in sorted((G.WEB_FOTOS / f"{c['n']:02d}").glob("foto_*.jpg"))]
        fotos[c["n"]] = [f"/{f.lstrip('/')}" for f in l if (BASE_DIR / f.lstrip("/")).exists()]
    publicado = {f.name for f in (BASE_DIR / (FICHAS if (BASE_DIR / FICHAS).exists() else "coches")).glob("*.html")}
    todos = [c for c in todos if G.archivo_ficha(c) in publicado]
    cache = G._cargar_cache_traducciones()
    recortar_nuevos.main()
    generar(G, [c for c in todos if c["estado"] != "Retirado"], todos, fotos, {c["n"]: G.traducir_coche(c, cache, None) for c in todos}, ficha_tecnica.cargar_fichas())


if __name__ == "__main__":
    main()
