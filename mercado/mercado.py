#!/usr/bin/env python3
"""Precio de referencia de la competencia para los coches publicados.

Fuentes: listados públicos de coches.com y Carnovo (sus robots.txt lo permiten). Se
compara con el precio AL CONTADO de cada anuncio. Con menos de 3 anuncios parecidos
no se da cifra. Escribe mercado/mercado.json, que el panel lee al abrirse.
Lo ejecuta solo .github/workflows/mercado.yml. Con --solo-si-hay-nuevos no hace nada
si todos los coches publicados ya están calculados.
"""
import datetime, html, json, re, statistics, sys, time, urllib.request
from pathlib import Path

AQUI = Path(__file__).resolve().parent
CATALOGO = AQUI.parent / "datos_coches.json"
SALIDA = AQUI / "mercado.json"
BASE = "https://carnovo.com/es/stock/"
MIN_ANUNCIOS, MAX_ANUNCIOS = 3, 8


def bajar(url):
    time.sleep(1)  # sin prisa: es la web de otro
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (consulta puntual)"})
    return urllib.request.urlopen(req, timeout=30).read().decode("utf-8", "replace")


def limpiar(s):
    s = re.sub(r"<script.*?</script>|<style.*?</style>|<svg.*?</svg>|<!--.*?-->", "", s, flags=re.S)
    return re.sub(r"(\| *)+", "|", re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "|", html.unescape(s))))


def ruta_modelo(modelo):
    marca, nombre = modelo.lower().replace("ó", "o").split(" ", 1)
    return f"{marca}/{nombre.replace(' ', '-')}"


def tarjetas(pagina, ruta):
    enlaces = [(m.start(), m.group(1)) for m in
               re.finditer(r'href="/es/stock/%s/([0-9a-f]{8}-[0-9a-f-]+)"' % ruta, pagina)]
    vistos = set()
    for i, (pos, uid) in enumerate(enlaces):
        if uid in vistos:
            continue
        vistos.add(uid)
        fin = next((q for q, v in enlaces[i + 1:] if v != uid), pos + 6000)
        texto = limpiar(pagina[pos:min(fin, pos + 6000)])
        d = re.search(r"\|([^|]+)\|(Gasolina|Di[eé]sel|Híbrido[^|]*|Eléctrico|GLP)\|(\d{4})\|([\d.]+) ?km\|", texto, re.I)
        if d:
            yield dict(id=uid, ruta=ruta, v=d[1].strip(), anio=int(d[3]), km=int(d[4].replace(".", "")))


def anuncios_de(ruta):
    """Todos los anuncios de un modelo: su página y las de cada versión."""
    portada = bajar(BASE + ruta)
    versiones = sorted({x for x in re.findall(r'href="/es/stock/%s/([^"/?#]+)"' % ruta, portada)
                        if not re.match(r"[0-9a-f]{8}-", x)})
    todos = {a["id"]: a for a in tarjetas(portada, ruta)}
    for v in versiones:
        try:
            todos.update({a["id"]: a for a in tarjetas(bajar(f"{BASE}{ruta}/{v}"), ruta)})
        except Exception as e:
            print("  sin", ruta, v, e, file=sys.stderr)
    return list(todos.values())


def rasgos(version):
    """Potencia, cambio, enchufable, carrocería y acabado sacados del nombre."""
    t = version.upper().replace("É", "E")
    cv = re.search(r"(\d+) ?CV", t)
    kw = re.search(r"(\d+) ?KW", t)
    acabado = ("special" if re.search(r"SPECIAL EDITION XCELLENCE", t) else
               "fr" if re.search(r"\bFR\b", t) else
               "style" if "STYLE" in t else
               "xperience" if re.search(r"XPERIENCE|XCELLENCE|X-PERIENCE", t) else
               "special" if "SPECIAL" in t else
               "reference" if "REFERENCE" in t else "")
    return dict(cv=int(cv[1]) if cv else round(int(kw[1]) * 1.36) if kw else None,
                dsg="DSG" in t,
                phev=bool(re.search(r"E-?HYBRID|PHEV", t)),
                familiar=bool(re.search(r"SPORTSTOURER|^SP |\bST\b(?! SP)", t)),
                acabado=acabado,
                tdi="TDI" in t)


def parecido(coche, anuncio):
    a, b = coche["r"], rasgos(anuncio["v"])
    cv = anuncio.get("cv") or b["cv"]
    if not cv or abs(a["cv"] - cv) > 3 or a["phev"] != b["phev"] or a["tdi"] != b["tdi"] or a["familiar"] != b["familiar"]:
        return False
    if coche["marca"] == "SEAT" and a["acabado"] != b["acabado"]:
        return False
    if abs(anuncio["anio"] - coche["anio"]) > 1:
        return False
    margen = max(12000, coche["km"] * 0.5)
    return abs(anuncio["km"] - coche["km"]) <= margen


def anuncios_cochescom(ruta, paginas=60):
    """Los anuncios de un modelo en coches.com (20 por página, vienen en JSON)."""
    url = f"https://www.coches.com/coches-segunda-mano/{ruta.replace('/', '-')}.htm"
    salida, n, total = [], 1, 1
    while n <= min(paginas, total):
        try:
            t = bajar(url + (f"?page={n}" if n > 1 else ""))
            c = json.loads(re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', t, re.S)[1])
            c = c["props"]["pageProps"]["classifieds"]
        except Exception as e:
            print("  sin coches.com", ruta, n, e, file=sys.stderr)
            break
        total = -(-c["total"] // 20)
        # la dirección de cada anuncio lleva el nombre de la versión: se toma de la propia página
        enlaces = {i: html.unescape(u) for u, i in re.findall(r'href="(https://www\.coches\.com/[^"]*?[?&]id=([\w-]+))"', t)}
        for a in c["classifiedList"]:
            try:
                original = ((a.get("extraData") or {}).get("originalData") or {}).get("version") or ""
                nombre = f'{a["version"]["name"]} {original}'
                diesel = "sel" in a["fuel"]["name"].lower()
                otro = r"\b[E]?TSI\b" if diesel else r"TDI"
                if re.search(otro, nombre, re.I):
                    continue
                if diesel and "TDI" not in nombre.upper():
                    nombre += " TDI"
                if (a.get("body") or {}).get("name") == "Familiar":
                    nombre += " SPORTSTOURER"
                if "enchufable" in a["fuel"]["name"].lower():
                    nombre += " PHEV"
                if a["visibleId"] not in enlaces:
                    continue  # sin enlace no se puede comprobar: no cuenta
                salida.append(dict(
                    id=a["visibleId"], v=nombre, anio=int(a["registration"]["year"]), km=a["mileage"]["amount"],
                    cv=(a.get("engine") or {}).get("powerCv"), precio=a["price"]["amount"],
                    auto=a["transmission"]["name"].startswith("Auto"), fuente="coches.com",
                    url=enlaces[a["visibleId"]]))
            except (KeyError, TypeError, ValueError):
                continue
        n += 1
    return salida


def titulo(v):
    """El nombre para leer: coches.com junta dos nombres de la versión; vale el último."""
    ini = [m.start() for m in re.finditer(r"\b\d\.\d(?!\d)", v)]
    v = v[ini[-1]:] if len(ini) > 1 else v
    return re.sub(r"( (PHEV|TDI|SPORTSTOURER))+$", "", v).strip()


def detalle(anuncio, cache):
    """Precio al contado y cambio; en Carnovo hay que abrir la ficha del anuncio."""
    if "precio" in anuncio:
        return anuncio["precio"], anuncio["auto"]
    if anuncio["id"] not in cache:
        try:
            t = limpiar(bajar(f"{BASE}{anuncio['ruta']}/{anuncio['id']}"))
            p = re.search(r"Al contado\|([\d.]+)", t)
            c = re.search(r"\|(Manual|Autom[aá]tico)\|", t)
            cache[anuncio["id"]] = (int(p[1].replace(".", "")) if p else None,
                                    c[1].startswith("Auto") if c else None)
        except Exception:
            cache[anuncio["id"]] = (None, None)
    return cache[anuncio["id"]]


def main():
    datos = json.loads(CATALOGO.read_text())
    coches = datos if isinstance(datos, list) else datos.get("coches", datos)
    coches = list(coches.values()) if isinstance(coches, dict) else coches
    previo = json.loads(SALIDA.read_text())["coches"] if SALIDA.exists() else {}
    if "--solo-si-hay-nuevos" in sys.argv:
        hechos = {f.get("url_nuestra") for f in previo.values()}
        if all(c.get("url") in hechos for c in coches):
            print("Sin coches nuevos: no se busca nada.")
            return
    anuncios, cache, salida = {}, {}, {}
    for c in coches:
        ruta = ruta_modelo(c["modelo"])
        if ruta not in anuncios:
            try:
                anuncios[ruta] = anuncios_cochescom(ruta)
            except Exception as e:
                print("sin coches.com", ruta, e, file=sys.stderr)
                anuncios[ruta] = []
            try:
                anuncios[ruta] += anuncios_de(ruta)
            except Exception as e:
                print("sin carnovo", ruta, e, file=sys.stderr)
        km = int(re.sub(r"\D", "", str(c["km"])) or 0)
        yo = dict(marca=c["modelo"].split()[0].upper(), anio=int(c["fecha"][-4:]), km=km,
                  r=rasgos(c["modelo"] + " " + c["version"]))
        cand = sorted((a for a in anuncios[ruta] if parecido(yo, a)),
                      key=lambda a: (abs(a["anio"] - yo["anio"]), abs(a["km"] - km)))
        usados, repes = [], set()
        for a in cand:
            precio, automatico = detalle(a, cache)
            if precio and (automatico is None or automatico == yo["r"]["dsg"]):
                if (a["km"], a["anio"]) in repes:  # el mismo coche anunciado dos veces
                    continue
                repes.add((a["km"], a["anio"]))
                usados.append(dict(precio=precio, km=a["km"], anio=a["anio"], version=titulo(a["v"]),
                                   fuente=a.get("fuente", "Carnovo"),
                                   url=a.get("url") or f"{BASE}{a['ruta']}/{a['id']}"))
            if len(usados) == MAX_ANUNCIOS:
                break
        if usados:
            centro = statistics.median(u["precio"] for u in usados)
            usados = [u for u in usados if abs(u["precio"] - centro) <= centro * 0.2]
        nuestro = int(re.sub(r"\D", "", str(c["precio"])))
        ficha = dict(n=c["n"], coche=f"{c['modelo']} {c['version']}", url_nuestra=c.get("url"),
                     nuestro=nuestro, km=km, anio=yo["anio"], anuncios=len(usados), detalle=usados)
        if len(usados) >= MIN_ANUNCIOS:
            precios = [u["precio"] for u in usados]
            media = round(statistics.mean(precios) / 50) * 50
            ficha.update(media=media, minimo=min(precios), maximo=max(precios), diferencia=nuestro - media)
        salida[str(c["n"])] = ficha
        print(c["n"], c["modelo"], nuestro, len(usados), ficha.get("media", "sin referencia"), ficha.get("diferencia", ""))
    hecho = dict(fecha=datetime.date.today().isoformat(), fuente="coches.com y Carnovo (precio al contado anunciado)", coches=salida)
    con = sum("media" in f for f in salida.values())
    # si una web falla o bloquea, mejor quedarse con lo anterior que publicar datos pobres
    antes = sum("media" in f for f in previo.values())
    fuentes = {u["fuente"] for f in salida.values() for u in f["detalle"]}
    print("Fuentes que responden:", ", ".join(sorted(fuentes)) or "ninguna")
    if con < (antes * 0.6 if antes else len(coches) * 0.4):
        sys.exit(f"Solo {con} coches con referencia (antes {antes}): no se guarda.")
    SALIDA.write_text(json.dumps(hecho, ensure_ascii=False, indent=1))
    print(f"{con} de {len(salida)} coches con referencia")


if __name__ == "__main__":
    main()
