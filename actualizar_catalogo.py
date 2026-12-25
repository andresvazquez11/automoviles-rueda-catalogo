"""
Actualización automática del catálogo Automóviles Rueda
- Scraping en vivo de Das WeltAuto
- Comparación con datos anteriores
- Informe de cambios (nuevos, vendidos, reservados, bajadas de precio)
- Historial diario: acumula todos los cambios del día aunque actualices varias veces
- Regeneración de PDF, fotos y prompts solo de los coches afectados
"""
import asyncio, copy, json, os, re, shutil
from pathlib import Path
from datetime import datetime

from playwright.async_api import async_playwright
from catalogo_rueda_v2 import (
    obtener_coches_del_listado, enriquecer_coche,
    crear_pdf, get_foto_principal, nombre_carpeta,
    sincronizar_estado_carpeta,
    PHOTOS_DIR, OUTPUT_DIR, PDF_PATH
)

CACHE           = OUTPUT_DIR / "datos_coches.json"
BASE_OCULTOS = Path(__file__).resolve().parent / "ocultos.json"
CACHE_BAK       = OUTPUT_DIR / "datos_coches_anterior.json"
INFORME         = OUTPUT_DIR / "informe_cambios.txt"

# ── Historial diario ───────────────────────────────────────────
# Snapshot del inicio del día — se toma una vez por día
SNAPSHOT_DIA       = OUTPUT_DIR / "datos_coches_ayer.json"
SNAPSHOT_DIA_FECHA = OUTPUT_DIR / "datos_coches_ayer_fecha.txt"
CAMBIOS_HOY_FILE   = OUTPUT_DIR / "cambios_hoy.json"
AVISO_FILE         = OUTPUT_DIR / "aviso_cambios.json"   # lo lee el servicio de avisos (Worker) y manda el push con ESTAS MISMAS novedades que el correo
HISTORIAL_PRECIOS  = OUTPUT_DIR / "historial_precios.json"
CONTADOR_HOY_FILE  = OUTPUT_DIR / "actualizaciones_hoy.txt"

# Registro PERMANENTE de cambios de precio (a diferencia de HISTORIAL_PRECIOS,
# que se purga a los 10 días — este no se purga nunca) — para la página
# "Historial de precios" del catálogo web.
HISTORIAL_CAMBIOS_PRECIO = OUTPUT_DIR / "historial_cambios_precio.json"

def hoy_str():
    return datetime.now().strftime("%Y-%m-%d")

def gestionar_snapshot_diario(anteriores: list, cache_bak: Path):
    """
    Gestiona el snapshot del inicio del día para comparaciones diarias.
    - Si es un día nuevo: guarda el estado actual como 'inicio del día'
    - Si es el mismo día: carga el snapshot existente
    - Si el snapshot tiene los mismos datos que el actual (inicialización incorrecta):
      intenta usar el backup anterior como línea base
    Devuelve (baseline: list, n_actualizacion: int)
    """
    fecha_guardada = ""
    if SNAPSHOT_DIA_FECHA.exists():
        fecha_guardada = SNAPSHOT_DIA_FECHA.read_text(encoding="utf-8").strip()

    hoy = hoy_str()
    n_act = 1

    if fecha_guardada != hoy:
        # Día nuevo: guardar el estado ANTERIOR como baseline del día
        # Usamos 'anteriores' (datos antes de esta actualización = "ayer")
        if anteriores:
            SNAPSHOT_DIA.write_text(
                json.dumps(anteriores, ensure_ascii=False, indent=2), encoding="utf-8"
            )
        SNAPSHOT_DIA_FECHA.write_text(hoy, encoding="utf-8")
        CAMBIOS_HOY_FILE.write_text(
            json.dumps({"nuevos": [], "vendidos": [], "cambios": [], "actualizaciones": 0},
                       ensure_ascii=False, indent=2),
            encoding="utf-8"
        )
        CONTADOR_HOY_FILE.write_text("1", encoding="utf-8")
        n_act = 1
        print(f"  📅 Nuevo día — baseline guardado ({len(anteriores)} coches)")
    else:
        # Mismo día: incrementar contador
        if CONTADOR_HOY_FILE.exists():
            try:
                n_act = int(CONTADOR_HOY_FILE.read_text(encoding="utf-8").strip()) + 1
            except ValueError:
                n_act = 1
        CONTADOR_HOY_FILE.write_text(str(n_act), encoding="utf-8")
        print(f"  📅 Actualización #{n_act} del día {datetime.now().strftime('%d/%m/%Y')}")

    # Cargar el baseline del día
    baseline = []
    if SNAPSHOT_DIA.exists():
        try:
            baseline = json.loads(SNAPSHOT_DIA.read_text(encoding="utf-8"))
        except Exception:
            baseline = []

    # Si el baseline del día es idéntico al estado actual (problema de inicialización),
    # intentar usar el backup anterior como referencia más antigua
    if baseline and anteriores and n_act > 1:
        ids_baseline = {id_coche(c) for c in baseline}
        ids_ant = {id_coche(c) for c in anteriores}
        if ids_baseline == ids_ant:
            # Baseline = anteriores (mismo estado), intentar usar backup
            if cache_bak.exists():
                try:
                    bak = json.loads(cache_bak.read_text(encoding="utf-8"))
                    ids_bak = {id_coche(c) for c in bak}
                    if ids_bak != ids_baseline:
                        baseline = bak
                        print(f"  ℹ️  Usando backup anterior como baseline del día (más antiguo)")
                except Exception:
                    pass

    return baseline, n_act


def acumular_cambios_hoy(nuevos, vendidos, cambios, contar=True):
    """
    Acumula los cambios del día en cambios_hoy.json.
    Los cambios de precio se actualizan (si el mismo coche ya tenía cambio,
    se mantiene el precio original del día y se actualiza el precio nuevo).
    """
    acum = {"nuevos": [], "vendidos": [], "cambios": [], "actualizaciones": 0}
    if CAMBIOS_HOY_FILE.exists():
        try:
            acum = json.loads(CAMBIOS_HOY_FILE.read_text(encoding="utf-8"))
        except Exception:
            pass

    if contar:   # la 2.ª llamada de la misma corrida (MotorFlash) no suma otra actualización
        acum["actualizaciones"] = acum.get("actualizaciones", 0) + 1

    # Nuevos: agregar si no está ya
    ids_nuevos = {id_coche(c) for c in acum["nuevos"]}
    for c in nuevos:
        if id_coche(c) not in ids_nuevos:
            acum["nuevos"].append(c)

    # Vendidos: agregar si no está ya
    ids_vendidos = {id_coche(c) for c in acum["vendidos"]}
    for c in vendidos:
        if id_coche(c) not in ids_vendidos:
            acum["vendidos"].append(c)

    # Cambios: acumular — si el mismo coche ya tiene un cambio registrado hoy,
    # actualizar el precio nuevo (pero conservar el texto descriptivo completo)
    ids_cambios = {id_coche(e["coche"]): i for i, e in enumerate(acum["cambios"])}
    for entry in cambios:
        key = id_coche(entry["coche"])
        if key in ids_cambios:
            # Actualizar descripción de cambios (puede haber nueva bajada)
            acum["cambios"][ids_cambios[key]] = entry
        else:
            acum["cambios"].append(entry)

    CAMBIOS_HOY_FILE.write_text(
        json.dumps(acum, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return acum


# ── Identificador único fiable: URL del coche ──────────────
def id_coche(c):
    return c.get("url") or f"{c['modelo']}_{c['version']}_{c['precio']}"

def id_estable(c):
    """Misma clave que id_estable_coche() de generar_web.py: no cambia entre
    corridas ni cuando cambia el precio. id_coche() no sirve para el
    historial: para los coches de MotorFlash (sin url) incluye el precio, así
    que cada bajada creaba una clave nueva y la bajada nunca se detectaba
    (le pasó al Nissan Qashqai, 18.900 → 17.500 € el 17/09)."""
    if c.get("motorflash_id"):
        return f"mf-{c['motorflash_id']}"
    listing_id = (c.get("url") or "").rstrip("/").split("/")[-1]
    if listing_id.isdigit():
        return f"dwa-{listing_id}"
    return id_coche(c)

def actualizar_historial_precios(actuales: list):
    """Actualiza historial_precios.json con los precios actuales.
    Guarda un registro por coche cada vez que cambia su precio, indexado por
    id_estable(). Usado por generar_web.py para mostrar las bajadas reales
    ("Antes: X €"), que por ley deben compararse con el precio más bajo de
    los 30 días previos a la bajada — por eso se guardan 60 días (antes eran
    10 y las bajadas desaparecían de la web a los pocos días)."""
    from datetime import date, timedelta
    hoy = date.today().isoformat()
    corte = (date.today() - timedelta(days=60)).isoformat()

    hist = {}
    if HISTORIAL_PRECIOS.exists():
        try:
            hist = json.loads(HISTORIAL_PRECIOS.read_text(encoding="utf-8"))
        except Exception:
            hist = {}

    for c in actuales:
        key = id_estable(c)
        # Migración: historiales viejos indexados por id_coche() (url)
        if key not in hist and id_coche(c) in hist:
            hist[key] = hist.pop(id_coche(c))
        try:
            precio = int(str(c["precio"]).replace(".", "").replace(",", "").split()[0])
        except Exception:
            continue
        registros = sorted(hist.get(key, []), key=lambda r: r["fecha"])
        # Purgar entradas viejas, pero conservar la última anterior al corte:
        # es el precio que regía al empezar la ventana.
        viejos = [r for r in registros if r["fecha"] < corte]
        registros = viejos[-1:] + [r for r in registros if r["fecha"] >= corte]
        # Solo añadir entrada si el precio cambió
        if not registros or registros[-1]["precio"] != precio:
            registros.append({"fecha": hoy, "precio": precio})
        hist[key] = registros

    # Purgar claves de coches que ya no están en el catálogo
    keys_activos = {id_estable(c) for c in actuales}
    hist = {k: v for k, v in hist.items() if k in keys_activos}

    HISTORIAL_PRECIOS.write_text(
        json.dumps(hist, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(f"  📊 Historial de precios actualizado ({len(hist)} coches)")

def comparar(anteriores: list, actuales: list):
    ant_map = {id_coche(c): c for c in anteriores}
    act_map = {id_coche(c): c for c in actuales}

    nuevos    = [c for k, c in act_map.items() if k not in ant_map]
    vendidos  = [c for k, c in ant_map.items() if k not in act_map]
    cambios   = []

    for k, act in act_map.items():
        if k in ant_map:
            ant = ant_map[k]
            diffs = []
            # Estado: disponible → reservado / retirado
            if ant["estado"] != act["estado"]:
                if act["estado"] == "Retirado":
                    diffs.append(f"Estado: '{ant['estado']}' -> 'Retirado de la venta'")
                else:
                    diffs.append(f"Estado: '{ant['estado']}' -> '{act['estado']}'")
            # Precio bajado o subido
            precio_evento = None
            try:
                p_ant = float(ant["precio"].replace(".","").replace(",","."))
                p_act = float(act["precio"].replace(".","").replace(",","."))
                if p_ant != p_act:
                    diff_e = p_act - p_ant
                    if diff_e > 0:
                        cambio_txt = f"SUBE +{abs(diff_e):,.0f} EUR  ({ant['precio']}€ -> {act['precio']}€)"
                    else:
                        cambio_txt = f"BAJA -{abs(diff_e):,.0f} EUR  ({ant['precio']}€ -> {act['precio']}€)"
                    diffs.append(f"Precio: {cambio_txt}")
                    precio_evento = {"precio_anterior": p_ant, "precio_nuevo": p_act}
            except Exception:
                pass
            if diffs:
                entry = {"coche": act, "cambios": diffs}
                if precio_evento:
                    entry.update(precio_evento)
                cambios.append(entry)

    return nuevos, vendidos, cambios

def _clave_cruce(c):
    """Modelo+versión como bolsa de palabras normalizada (igual que
    tokens_modelo_version de integrar_motorflash.py): DWA y MotorFlash no
    reparten igual el nombre entre "modelo" y "version"."""
    import re, unicodedata
    s = f"{c.get('modelo', '')} {c.get('version', '')}".lower()
    s = "".join(ch for ch in unicodedata.normalize("NFKD", s) if not unicodedata.combining(ch))
    return tuple(sorted(re.sub(r"[^a-z0-9]+", " ", s).split()))

def emparejar_cambio_de_anuncio(retirados: list, nuevos: list):
    """Detecta el MISMO coche que deja de salir en una fuente y aparece en la
    otra (MotorFlash ↔ Das WeltAuto). Pasa cuando un coche entra primero en
    MotorFlash y días después lo publica Das WeltAuto con otro anuncio (otro
    ID): integrar_motorflash.py descarta entonces la copia de MotorFlash por
    duplicada, y el correo lo daba como "YA NO APARECE" y "NUEVO" a la vez
    (SEAT León y dos Arona de Málaga, 30/10). Mismo coche = mismo modelo+versión
    y mismos km (redondeados a decena) o, si falta el km, mismo precio.
    Devuelve (retirados_reales, nuevos_reales, pares)."""
    import re
    def km(c):
        d = re.sub(r"[^\d]", "", str(c.get("km") or ""))
        return round(int(d), -1) if d else None
    def precio(c):
        return re.sub(r"[^\d]", "", str(c.get("precio") or ""))
    libres, retirados_reales, pares = list(nuevos), [], []
    for r in retirados:
        par = None
        for n in libres:
            if _clave_cruce(n) != _clave_cruce(r):
                continue
            kr, kn = km(r), km(n)
            if (kr == kn) if (kr is not None and kn is not None) else (precio(r) == precio(n)):
                par = n
                break
        if par is None:
            # 2.ª pasada (2-dic-2026): el nombre de la versión puede cambiar de un anuncio a otro
            # («FR Ecomotive+Sound & Hook» → «S&S FR»). Mismo coche = mismos km, MISMO precio y
            # nombre muy parecido (≥ 60 % de palabras en común).
            kr, pr, cr = km(r), precio(r), set(_clave_cruce(r))
            if kr is not None and pr:
                for n in libres:
                    cn = set(_clave_cruce(n))
                    if km(n) == kr and precio(n) == pr and cr and cn and len(cr & cn) / len(cr | cn) >= 0.6:
                        par = n
                        break
        if par is None:
            retirados_reales.append(r)
        else:
            libres.remove(par)
            pares.append((r, par))
    return retirados_reales, libres, pares

def quitar_de_cambios_hoy(coches_nuevos: list, coches_vendidos: list):
    """Saca de cambios_hoy.json (resumen del día) los coches que en realidad
    solo han cambiado de anuncio."""
    if not CAMBIOS_HOY_FILE.exists():
        return None
    try:
        acum = json.loads(CAMBIOS_HOY_FILE.read_text(encoding="utf-8"))
    except Exception:
        return None
    fuera_n = {id_coche(c) for c in coches_nuevos}
    fuera_v = {id_coche(c) for c in coches_vendidos}
    acum["nuevos"]   = [c for c in acum.get("nuevos", [])   if id_coche(c) not in fuera_n]
    acum["vendidos"] = [c for c in acum.get("vendidos", []) if id_coche(c) not in fuera_v]
    CAMBIOS_HOY_FILE.write_text(json.dumps(acum, ensure_ascii=False, indent=2), encoding="utf-8")
    return acum

def registrar_historial_cambios_precio(cambios: list):
    """Agrega al registro PERMANENTE (HISTORIAL_CAMBIOS_PRECIO) un evento por
    cada cambio de precio detectado en esta corrida — nunca se purga, a
    diferencia de HISTORIAL_PRECIOS (10 días). Alimenta la página "Historial
    de precios" del catálogo web, para poder ver cuándo bajó/subió el precio
    de cada coche y de cuánto a cuánto."""
    eventos = []
    if HISTORIAL_CAMBIOS_PRECIO.exists():
        try:
            eventos = json.loads(HISTORIAL_CAMBIOS_PRECIO.read_text(encoding="utf-8"))
        except Exception:
            eventos = []

    ahora = datetime.now()
    for entry in cambios:
        if "precio_anterior" not in entry:
            continue
        c = entry["coche"]
        eventos.append({
            "fecha_iso":       ahora.isoformat(timespec="seconds"),
            "fecha":           ahora.strftime("%d/%m/%Y"),
            "n":               c.get("n"),
            "modelo":          c.get("modelo", ""),
            "version":         c.get("version", ""),
            "url":             c.get("url", ""),
            "precio_anterior": entry["precio_anterior"],
            "precio_nuevo":    entry["precio_nuevo"],
        })

    # Se escribe SIEMPRE (aunque no haya eventos nuevos esta corrida) para que
    # el archivo exista desde la primera corrida — si no, "git add" del
    # workflow falla con "pathspec did not match any files" cuando todavía
    # no hubo ningún cambio de precio, y aborta el commit de TODO lo demás.
    HISTORIAL_CAMBIOS_PRECIO.write_text(
        json.dumps(eventos, ensure_ascii=False, indent=2), encoding="utf-8"
    )

def confirmar_con_catalogo(nuevos: list, cambios: list, anteriores: list, actuales: list):
    """Deja en el informe SOLO lo que de verdad cambió en el catálogo publicado.
    Compara el catálogo de antes y el final por identificador estable (id_estable):
    un coche «nuevo» no puede existir ya en el catálogo anterior, y un cambio de
    estado o de precio tiene que verse en los dos catálogos. Así el correo y el
    aviso del móvil no cuentan lo mismo dos veces ni inventan cambios (el 02/12
    salieron «Retirado -> Disponible» de dos Arona que eran los nuevos, ya contados)."""
    A = {id_estable(c): c for c in anteriores}
    B = {id_estable(c): c for c in actuales}
    nuevos_ok = [c for c in nuevos if id_estable(c) not in A]
    cambios_ok = []
    for e in cambios:
        k = id_estable(e["coche"])
        a, b = A.get(k), B.get(k)
        if not a or not b:
            continue
        diffs = [d for d in e["cambios"]
                 if (d.startswith("Estado") and a.get("estado") != b.get("estado"))
                 or (d.startswith("Precio") and str(a.get("precio")) != str(b.get("precio")))]
        if diffs:
            cambios_ok.append(dict(e, cambios=diffs))
    return nuevos_ok, cambios_ok


def _ficha_id(c):
    """Id con el que la web reconoce la ficha del coche (…/coches/<modelo>-<id>.html)."""
    if c.get("motorflash_id"):
        return f"mf{c['motorflash_id']}"
    return (c.get("url") or "").rstrip("/").split("/")[-1]


def construir_aviso(nuevos: list, cambios: list, retirados: list, anteriores: list, actuales: list):
    """Lista de novedades (la misma que el correo) para el aviso push del móvil."""
    A = {id_estable(c): c for c in anteriores}
    B = {id_estable(c): c for c in actuales}
    # el km distingue coches con el mismo nombre (p. ej. tres Arona Xperience a la vez)
    nom = lambda c: f"{c.get('modelo', '')} {' '.join(str(c.get('version', '')).split()[:3])}".strip() + (f" ({str(c['km']).replace(' km', '').strip()} km)" if c.get('km') else "")
    eur = lambda x: (str(x).strip() + " €") if str(x or "").strip() else ""
    ev, vistos = [], set()
    def add(k, t, c):
        fid = _ficha_id(c)
        ev.append({"k": k, "t": t, "u": f"/?coche={fid}" if fid else ""})
        vistos.add(id_estable(c))
    for c in nuevos:
        if c.get("estado") != "Retirado":
            add("nuevo", f"🆕 Nuevo: {nom(c)} · {eur(c.get('precio'))}", c)
    for e in cambios:
        c = e["coche"]; k = id_estable(c); a, b = A.get(k, {}), B.get(k, c)
        for d in e["cambios"]:
            if d.startswith("Precio") and "precio_anterior" in e:
                dif = e["precio_nuevo"] - e["precio_anterior"]
                add("precio", f"{'🔺 Subida' if dif > 0 else '🔻 Bajada'} de precio: {nom(c)} · {eur(a.get('precio'))} → {eur(b.get('precio'))} ({'+' if dif > 0 else '−'}{abs(dif):,.0f} €)".replace(",", "."), c)
            elif d.startswith("Estado"):
                ea, eb = a.get("estado"), b.get("estado")
                if eb == "No disponible":
                    add("reservado", f"🟠 Reservado / no disponible en la web: {nom(c)}", c)
                elif eb == "Retirado":
                    add("vendido", f"✅ Retirado de la venta: {nom(c)}", c)
                elif eb == "Disponible":
                    add("libre", f"🟢 Vuelve a estar disponible: {nom(c)}", c)
    for c in retirados:
        if id_estable(c) not in vistos:
            add("vendido", f"✅ Salió de la web (vendido/retirado): {nom(c)}", c)
    return ev


def escribir_aviso(eventos: list):
    """aviso_cambios.json: lo recoge el servicio de avisos y manda el push. Sin novedades no se manda nada."""
    ahora = datetime.now()
    n = len(eventos)
    cuerpo = "\n".join(e["t"] for e in eventos[:5]) + (f"\n… y {n - 5} más" if n > 5 else "")
    AVISO_FILE.write_text(json.dumps({
        "id": ahora.strftime("%Y%m%d%H%M%S"), "generado": ahora.isoformat(timespec="seconds"),
        "titulo": "Rueda · 1 novedad" if n == 1 else f"Rueda · {n} novedades",
        "cuerpo": cuerpo, "eventos": eventos[:12],
        "url": eventos[0]["u"] if n == 1 and eventos[0]["u"] else "/?avisos=1",
    } if n else {"id": ahora.strftime("%Y%m%d%H%M%S"), "generado": ahora.isoformat(timespec="seconds"), "eventos": []},
        ensure_ascii=False, indent=2), encoding="utf-8")


def generar_informe(nuevos, vendidos, cambios, anteriores, actuales,
                    cambios_hoy_acum=None, n_actualizacion=1):
    lines = []
    now   = datetime.now().strftime("%d/%m/%Y %H:%M")
    lines += [
        "=" * 60,
        f"  INFORME DE CAMBIOS — AUTOMÓVILES RUEDA",
        f"  Generado: {now}  (actualizacion #{n_actualizacion} del dia)",
        f"  Anterior: {len(anteriores)} coches  ->  Actual: {len(actuales)} coches",
        "=" * 60, ""
    ]

    # ── Cambios de ESTA actualización ───────────────────────
    if not nuevos and not vendidos and not cambios:
        lines += ["  OK Sin cambios respecto a la actualizacion anterior.", ""]
    else:
        lines += [f"  CAMBIOS EN ESTA ACTUALIZACION:"]
        if nuevos:
            lines += [f"  NUEVO ({len(nuevos)}):"]
            for c in nuevos:
                lines.append(f"     + {c['modelo']} {c['version'][:50]}  |  {c['precio']}EUR  |  {c['ubicacion']}")
            lines.append("")
        if vendidos:
            lines += [f"  YA NO APARECE / VENDIDO ({len(vendidos)}):"]
            for c in vendidos:
                lines.append(f"     - {c['modelo']} {c['version'][:50]}  |  {c['precio']}EUR")
            lines.append("")
        if cambios:
            lines += [f"  CON CAMBIOS ({len(cambios)}):"]
            for entry in cambios:
                c = entry["coche"]
                lines.append(f"     ~ {c['modelo']} {c['version'][:45]}")
                for d in entry["cambios"]:
                    lines.append(f"       . {d}")
            lines.append("")

    # ── Resumen acumulado del día ────────────────────────────
    if cambios_hoy_acum and (cambios_hoy_acum.get("nuevos") or
                              cambios_hoy_acum.get("vendidos") or
                              cambios_hoy_acum.get("cambios")):
        n_hoy = cambios_hoy_acum.get("actualizaciones", n_actualizacion)
        lines += [
            "-" * 60,
            f"  RESUMEN DEL DIA (acumulado — {n_hoy} actualizaciones):",
            ""
        ]
        nuevos_hoy   = cambios_hoy_acum.get("nuevos", [])
        vendidos_hoy = cambios_hoy_acum.get("vendidos", [])
        cambios_hoy  = cambios_hoy_acum.get("cambios", [])

        if nuevos_hoy:
            lines += [f"  NUEVOS HOY ({len(nuevos_hoy)}):"]
            for c in nuevos_hoy:
                lines.append(f"     + {c['modelo']} {c['version'][:50]}  |  {c['precio']}EUR")
            lines.append("")
        if vendidos_hoy:
            lines += [f"  VENDIDOS/DESAPARECIDOS HOY ({len(vendidos_hoy)}):"]
            for c in vendidos_hoy:
                lines.append(f"     - {c['modelo']} {c['version'][:50]}  |  {c['precio']}EUR")
            lines.append("")
        if cambios_hoy:
            lines += [f"  CAMBIOS DE PRECIO/ESTADO HOY ({len(cambios_hoy)}):"]
            for entry in cambios_hoy:
                c = entry["coche"]
                lines.append(f"     ~ {c['modelo']} {c['version'][:45]}")
                for d in entry["cambios"]:
                    lines.append(f"       . {d}")
            lines.append("")
    else:
        lines += ["-" * 60, f"  Sin cambios acumulados en el dia de hoy.", ""]

    lines += [
        "-" * 60,
        f"  RESUMEN ACTUAL ({sum(1 for c in actuales if c['estado'] != 'Retirado')} coches):",
        f"  Disponibles:    {sum(1 for c in actuales if c['estado']=='Disponible')}",
        f"  No disponibles: {sum(1 for c in actuales if c['estado']=='No disponible')}",
        f"  Retirados:      {sum(1 for c in actuales if c['estado']=='Retirado')}",
        f"  SEAT:           {sum(1 for c in actuales if 'SEAT' in c['modelo'])}",
        f"  CUPRA:          {sum(1 for c in actuales if 'CUPRA' in c['modelo'])}",
        f"  Volkswagen:     {sum(1 for c in actuales if 'Volkswagen' in c['modelo'])}",
        "=" * 60,
    ]
    return "\n".join(lines)

def lectura_fiable(anteriores_dwa: list, vivos: list) -> bool:
    """¿La lectura de Das WeltAuto es creíble? Vacía, o con menos de la mitad de los coches que había, es un
    fallo de la página o de la conexión, no una venta masiva (25/12/2026: devolvió 0 coches dos veces seguidas
    y todos pasaron a «Retirado»)."""
    if not vivos:
        return False
    publicados = [c for c in anteriores_dwa if c.get("estado") != "Retirado"]
    return len(publicados) < 10 or len(vivos) * 2 >= len(publicados)

def recuperar_fotos_archivadas(coches: list) -> int:
    """Devuelve a su sitio las carpetas de coches que SIGUEN publicados y que una lectura fallida archivó como
    « · RETIRADO». Solo si falta la carpeta del coche; entre varias copias, la última archivada."""
    archivo, n = PHOTOS_DIR / "_archivo_carpetas_viejas", 0
    if not archivo.is_dir():
        return 0
    for c in coches:
        if c.get("estado") not in ("Disponible", "No disponible"):
            continue
        destino = PHOTOS_DIR / nombre_carpeta(c["n"], c["modelo"], c.get("precio", ""), c["estado"])
        if destino.exists():
            continue
        base = nombre_carpeta(c["n"], c["modelo"], c.get("precio", ""), "Retirado")
        copias = []
        for d in archivo.iterdir():
            m = re.fullmatch(re.escape(base) + r"(?: \((\d{4}-\d{2}-\d{2}) #(\d+)\))?", d.name)
            if m and d.is_dir():
                copias.append(((m[1] or "", int(m[2] or 0)), d))
        if copias:
            shutil.move(str(max(copias, key=lambda x: x[0])[1]), str(destino))
            n += 1
    return n

def parar_por_lectura_fallida(leidos: int, antes: int):
    motivo = (f"Das WeltAuto ha devuelto {leidos} coches y antes había {antes}. No se ha tocado nada: "
              "la web sigue con los datos de la última lectura buena.")
    print(f"::error::{motivo}")
    if os.environ.get("GITHUB_ENV"):
        with open(os.environ["GITHUB_ENV"], "a", encoding="utf-8") as f:
            f.write(f"MOTIVO_FALLO={motivo}\n")
    raise SystemExit(1)

async def main():
    print()
    print("=" * 60)
    print("  AUTOMÓVILES RUEDA — Actualización automática")
    print(f"  {datetime.now().strftime('%d/%m/%Y %H:%M')}")
    print("=" * 60)

    # 1) Cargar datos anteriores (última actualización)
    anteriores = []
    if CACHE.exists():
        anteriores = json.loads(CACHE.read_text(encoding="utf-8"))
        shutil.copy(CACHE, CACHE_BAK)
        print(f"\n  Datos anteriores cargados: {len(anteriores)} coches")

    # 1b) Gestionar snapshot diario
    ayer, n_actualizacion = gestionar_snapshot_diario(anteriores, CACHE_BAK)

    # 2) Scraping en vivo
    print("\n  Conectando a Das WeltAuto...")
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        ctx     = await browser.new_context(
            viewport   ={"width":1400,"height":900},
            user_agent =("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
                         "AppleWebKit/537.36 Chrome/120 Safari/537.36")
        )
        page = await ctx.new_page()
        _antes_dwa = [c for c in anteriores if c.get("fuente") != "motorflash"]
        for _intento in range(3):
            actuales_vivos = await obtener_coches_del_listado(page)
            if lectura_fiable(_antes_dwa, actuales_vivos):
                break
            print(f"  ⚠️  Lectura no fiable ({len(actuales_vivos)} coches), intento {_intento + 1} de 3")
            if _intento < 2:
                await page.wait_for_timeout(30000)
        else:
            parar_por_lectura_fallida(len(actuales_vivos),
                                      len([c for c in _antes_dwa if c.get("estado") != "Retirado"]))
        _rec = recuperar_fotos_archivadas(_antes_dwa)
        if _rec:
            print(f"  🗂  {_rec} carpeta(s) de fotos recuperadas del archivo")
        total    = len(actuales_vivos)
        for c in actuales_vivos:
            c["_total"] = total

        # Das WeltAuto muestra «VENDIDO» (coche entregado) distinto de «Reservado»: lo vendido NO se publica (página «vendido + similares»), solo lo reservado se muestra como RESERVADO.
        for c in actuales_vivos:
            if c.get("estado") == "Vendido":
                c["estado"] = "Retirado"
                c["motivo_retiro"] = "Marcado como VENDIDO en Das WeltAuto"

        # Los coches "fuente=motorflash" no tienen URL de DWA, así que nunca
        # coinciden con actuales_vivos (scrapeados de DWA) → integrar_motorflash.py
        # (paso 5c) gestiona su ciclo de vida de forma independiente. Se excluyen
        # aquí para que no aparezcan como "vendidos" en cada actualización.
        anteriores_dwa = [c for c in anteriores if c.get("fuente") != "motorflash"]

        # 3a) Comparar SOLO coches vivos (detección de nuevos/cambios/vendidos reales)
        nuevos, vendidos, cambios = comparar(anteriores_dwa, actuales_vivos)
        registrar_historial_cambios_precio(cambios)

        # Construir lista completa: vivos + anteriores que desaparecieron → No disponible
        # Se preservan en JSON para mostrarse como RESERVADO en la web
        vivos_ids = {id_coche(c) for c in actuales_vivos}

        # Identidad física del coche (independiente del URL): misma versión, km y precio
        # DWA a veces re-publica el mismo coche físico con un nuevo anuncio (nuevo URL/ID).
        # Si el coche "desaparecido" coincide en identidad física con uno vivo, NO se preserva.
        def _id_fisico(c):
            return (c.get("modelo",""), c.get("version",""), c.get("km",""), c.get("precio",""))

        vivos_fisicos = {_id_fisico(c) for c in actuales_vivos}

        # Caducidad: un coche "No disponible" se muestra máximo 2 días, luego desaparece
        from datetime import date, timedelta
        hoy_str   = date.today().isoformat()
        limite_str = (date.today() - timedelta(days=2)).isoformat()

        preservados = []
        preservados_vistos = set()  # deduplicar preservados por identidad física
        expirados = 0
        # "vendidos" (de comparar(), más abajo) compara contra el scrapeo en
        # vivo de ESTA corrida — un fallo transitorio de carga en Das
        # WeltAuto (p.ej. "Ver más" no termina de cargar todos los coches a
        # tiempo) hace que ESE scrapeo devuelva menos coches de los reales,
        # y "vendidos" confundiría eso con una venta masiva. retirados_confirmados
        # es la lista real de coches que la web/PDF/email deben reportar como
        # vendidos: solo los que el margen de 2 intentos de abajo confirma
        # genuinamente ausentes, no cualquier desaparición de un solo scrapeo.
        retirados_confirmados = []
        for ant in anteriores_dwa:
            if id_coche(ant) in vivos_ids:
                continue  # URL aún activo, ya está en actuales_vivos
            fis = _id_fisico(ant)
            if fis in vivos_fisicos:
                continue  # mismo coche físico re-publicado con nuevo URL
            if fis in preservados_vistos:
                continue  # evitar preservados duplicados entre sí

            copia = dict(ant)

            # Margen de seguridad: la primera vez que un coche no aparece en
            # el scraping puede ser un fallo transitorio de carga de Das
            # WeltAuto (el botón "Ver más" no terminó de cargar todos los
            # anuncios). No lo marcamos "No disponible"/Reservado todavía —
            # solo si sigue desaparecido en la SIGUIENTE actualización se
            # considera vendido de verdad. Si el coche reaparece en
            # actuales_vivos, este contador no se copia (parte de cero).
            intentos = copia.get("_intentos_desaparecido", 0) + 1
            copia["_intentos_desaparecido"] = intentos
            if intentos < 2:
                preservados_vistos.add(fis)
                preservados.append(copia)
                continue

            # Ya no aparece publicado en DWA (ni siquiera como "Reservado") →
            # estado "Retirado": no se publica en la web ni se muestra como
            # RESERVADO en el PDF, solo se reporta como "Retirado de la venta"
            # en los cambios del informe.
            if copia.get("estado") in ("Disponible", "No disponible"):
                copia["estado"] = "Retirado"
                retirados_confirmados.append(copia)

            # Registrar cuándo desapareció de DWA (solo la primera vez)
            if not copia.get("fecha_reservado"):
                copia["fecha_reservado"] = hoy_str

            # Expirar coches que llevan más de 2 días sin aparecer en DWA
            if copia["fecha_reservado"] < limite_str:
                expirados += 1
                continue

            preservados_vistos.add(fis)
            preservados.append(copia)

        if expirados:
            print(f"  🗑️  {expirados} coche(s) expirado(s) eliminados (>2 días sin aparecer en DWA)")

        actuales = actuales_vivos + preservados

        # Lista manual de coches que NO deben estar en la web aunque Das WeltAuto aún los muestre (p. ej. comprobado que no están en el stock). Ver ocultos.json
        _oc = BASE_OCULTOS.read_text(encoding="utf-8") if BASE_OCULTOS.exists() else "{}"
        _ocultos = json.loads(_oc).get("ids", {})
        _ocultados = []
        for c in actuales:
            _idn = (c.get("url") or "").rstrip("/").split("/")[-1]
            if _idn in _ocultos:
                c["sigue_en_dwa"] = _idn in {(v.get("url") or "").rstrip("/").split("/")[-1] for v in actuales_vivos}   # ¿DWA todavía lo muestra? (para avisar de que lo quiten allí)
                if c.get("estado") != "Retirado":
                    c["estado"] = "Retirado"
                    c["motivo_retiro"] = _ocultos[_idn]
                    _ocultados.append(c)
        if _ocultados:
            print(f"  🙈 {len(_ocultados)} coche(s) ocultado(s) de la web por ocultos.json")
        coches_a_regenerar = {id_coche(c) for c in nuevos}
        coches_a_regenerar |= {id_coche(e["coche"]) for e in cambios}
        coches_a_regenerar |= {id_coche(c) for c in _ocultados}

        hay_cambios = bool(nuevos or vendidos or cambios)

        # Añadir a regenerar cualquier coche que no tenga foto_01.jpg
        # (foto principal puede haberse borrado o no haberse descargado correctamente)
        for _car in actuales:
            _key = id_coche(_car)
            if _key not in coches_a_regenerar:
                _n, _modelo = _car['n'], _car['modelo']
                _prefijo = f"{_n:02d} - {_modelo}"
                for _carp in PHOTOS_DIR.iterdir():
                    if _carp.is_dir() and _carp.name.startswith(_prefijo):
                        if not (_carp / 'foto_01.jpg').exists():
                            coches_a_regenerar.add(_key)
                        break

        # 3b) Comparar contra el snapshot de AYER (para acumular historial diario)
        ayer_dwa = [c for c in ayer if c.get("fuente") != "motorflash"]
        nuevos_vs_ayer, vendidos_vs_ayer, cambios_vs_ayer = comparar(ayer_dwa, actuales)
        cambios_hoy_acum = acumular_cambios_hoy(
            nuevos_vs_ayer, vendidos_vs_ayer, cambios_vs_ayer
        )

        # Informe rápido en consola
        print(f"\n  Comparacion completada:")
        print(f"     Nuevos vs ultima actualiz.:    {len(nuevos)}")
        print(f"     Desaparecidos vs ultima:       {len(vendidos)}")
        print(f"     Con cambios vs ultima:         {len(cambios)}")
        print(f"     Cambios acumulados hoy:        "
              f"{len(cambios_hoy_acum.get('cambios',[]))} precios / "
              f"{len(cambios_hoy_acum.get('nuevos',[]))} nuevos / "
              f"{len(cambios_hoy_acum.get('vendidos',[]))} vendidos")

        if not hay_cambios:
            print("\n  OK El catalogo no ha cambiado desde la ultima actualizacion.")

        # 3c) Sincronizar nombres de carpetas con el estado actual de cada coche
        # Renombra: 'SEAT Arona - 22.900€' ↔ 'SEAT Arona - 22.900€ · RESERVADO'
        renombradas = 0
        for car in actuales:
            resultado = sincronizar_estado_carpeta(
                car["n"], car["modelo"], car.get("precio", ""), car.get("estado", "Disponible")
            )
            if resultado:
                nombre_esperado = resultado.name
                # Solo reportar si cambió el estado
                key = id_coche(car)
                if key in {id_coche(c) for c in anteriores}:
                    ant = next((c for c in anteriores if id_coche(c) == key), {})
                    if ant.get("estado") != car.get("estado"):
                        sufijo = " · RESERVADO" if car["estado"] != "Disponible" else " (vuelve a disponible)"
                        print(f"  🔴 [{car['n']:02d}] {car['modelo']} {car.get('precio','')}€{sufijo}")
                        renombradas += 1
        if renombradas:
            print(f"  → {renombradas} carpeta(s) renombrada(s) por cambio de estado")

        # 4) Enriquecer: foto + equipamiento
        ant_map = {id_coche(c): c for c in anteriores}

        print(f"\n  Visitando fichas ({total} coches vivos)...")
        for car in actuales_vivos:
            key = id_coche(car)
            fin_ant = ant_map.get(key, {}).get("financiacion")
            # 'cuota' es el dato real de financiación (siempre presente si la extracción
            # funcionó). 'tipo' NO sirve como señal: solo vale 'Autocredit'/'Lineal' si el
            # texto de DWA contiene esas palabras literales, y la campaña actual no las usa
            # — quedaba '' para TODOS los coches, forzando "necesita_financiacion=True"
            # siempre y por tanto una revisita completa (con redescarga de fotos) en cada
            # ejecución aunque nada hubiera cambiado.
            necesita_financiacion = not fin_ant or not fin_ant.get('cuota')

            if key not in coches_a_regenerar and key in ant_map and not necesita_financiacion:
                # Reutilizar equipamiento y financiación anteriores
                car["equipamiento"] = ant_map[key].get("equipamiento", [])
                car["fotos"]        = ant_map[key].get("fotos", [])
                car["financiacion"] = fin_ant

                # Renombrar carpeta si el número cambió
                n_ant   = ant_map[key]["n"]
                n_new   = car["n"]
                modelo  = car["modelo"]
                if n_ant != n_new:
                    nombre_nuevo = nombre_carpeta(n_new, modelo, car.get("precio", ""), car.get("estado", "Disponible"))
                    dir_new = PHOTOS_DIR / nombre_nuevo
                    prefijo_modelo = f"{n_ant:02d} - {modelo}"
                    for candidata in PHOTOS_DIR.iterdir():
                        if candidata.is_dir() and candidata.name.startswith(prefijo_modelo):
                            if not dir_new.exists():
                                candidata.rename(dir_new)
                                # Actualizar rutas de fotos al nuevo nombre de carpeta
                                car["fotos"] = sorted(
                                    str(f) for f in dir_new.glob("foto_*.jpg")
                                )
                            else:
                                # La carpeta destino ya existe — usar sus fotos
                                car["fotos"] = sorted(
                                    str(f) for f in dir_new.glob("foto_*.jpg")
                                )
                            break
            else:
                # Visitar ficha: coche nuevo, con cambios, o sin financiación aún
                if key not in ant_map:
                    tag = "NUEVO"
                elif key in coches_a_regenerar:
                    tag = "CAMBIO"
                else:
                    tag = "FIN"  # solo falta la financiación
                print(f"  [{tag}] [{car['n']:02d}/{total}] {car['modelo']} {car['version'][:40]}")
                await enriquecer_coche(page, car)

        await browser.close()

    # Snapshot ANTES de integrar MotorFlash: integrar_motorflash.py renumera
    # TODOS los coches 1..N (puede desplazar el "n" de coches DWA si se
    # añaden/quitan coches exclusivos de MotorFlash). Las carpetas de fotos
    # ya están sincronizadas (pasos 3c/4) con este "n" ANTERIOR — este
    # snapshot permite re-sincronizarlas con el "n" FINAL más abajo.
    actuales_pre_mf = copy.deepcopy(actuales)

    # Respaldo de los coches MotorFlash de la corrida anterior: el paso 5
    # reescribe datos_coches.json solo con DWA, así que si el scraping de
    # MotorFlash falla, integrar_motorflash.py los recupera de acá en vez de
    # borrarlos de la web (el 22/09 un fallo puntual quitó el Nissan Qashqai).
    _mf_previos = [c for c in anteriores if c.get("fuente") == "motorflash"]
    (OUTPUT_DIR / "motorflash").mkdir(exist_ok=True)
    (OUTPUT_DIR / "motorflash" / "mf_previos.json").write_text(
        json.dumps(_mf_previos, ensure_ascii=False, indent=2), encoding="utf-8")

    # 5) Guardar JSON actualizado
    CACHE.write_text(json.dumps(actuales, ensure_ascii=False, indent=2), encoding="utf-8")

    # 5c) Integrar coches exclusivos de MotorFlash
    print("\n" + "─" * 60)
    try:
        import subprocess, sys as _sys
        _base = Path(__file__).parent
        result = subprocess.run(
            [_sys.executable, str(_base / "integrar_motorflash.py")],
            check=False, capture_output=False
        )
        if result.returncode != 0:
            print("  ⚠️  integrar_motorflash.py terminó con error — continuando sin MF")
    except Exception as _e:
        print(f"  ⚠️  Error al integrar MotorFlash: {_e} — continuando sin MF")
    print("─" * 60)

    # 5d) Recargar actuales desde disco: integrar_motorflash.py puede haber
    # añadido/renumerado coches (fuente=motorflash) que no estaban en el
    # `actuales` en memoria. El PDF debe reflejar el estado final en disco.
    actuales = json.loads(CACHE.read_text(encoding="utf-8"))
    # Historial de precios para la web — DESPUÉS de integrar MotorFlash, para
    # que incluya también sus coches (antes se registraba solo DWA).
    actualizar_historial_precios(actuales)

    # 5d-bis) Novedades / ventas / cambios de precio de MotorFlash → informe y correo.
    # La comparación de arriba (paso 3) es solo de Das WeltAuto, así que los coches
    # de MotorFlash nunca salían como NUEVOS en el correo (pasó con el CUPRA Raval el
    # 14/10). Se comparan los de MotorFlash de esta corrida con los de la anterior.
    # Si el scraping de MotorFlash falla, integrar_motorflash.py recupera los previos,
    # así que no aparecen como "vendidos" falsos.
    try:
        mf_ahora = [c for c in actuales if c.get("fuente") == "motorflash"]
        mf_nuevos, mf_vendidos, mf_cambios = comparar(_mf_previos, mf_ahora)
        # Mismo coche que cambia de anuncio (MotorFlash → DWA o DWA → MotorFlash):
        # ni es nuevo ni se ha vendido.
        mf_vendidos, nuevos, pares_a_dwa = emparejar_cambio_de_anuncio(mf_vendidos, list(nuevos))
        retirados_confirmados, mf_nuevos, pares_a_mf = emparejar_cambio_de_anuncio(
            list(retirados_confirmados), mf_nuevos)
        pares = pares_a_dwa + pares_a_mf
        if pares:
            for r, n in pares:
                print(f"  ↔ Mismo coche, cambia de anuncio (no es nuevo ni vendido): "
                      f"{n.get('modelo', '')} {n.get('version', '')} | {n.get('precio', '')}€")
            acum2 = quitar_de_cambios_hoy([n for _, n in pares], [r for r, _ in pares])
            if acum2 is not None:
                cambios_hoy_acum = acum2
        if mf_nuevos or mf_vendidos or mf_cambios:
            print(f"  MotorFlash: {len(mf_nuevos)} nuevo(s) · {len(mf_vendidos)} retirado(s) · "
                  f"{len(mf_cambios)} cambio(s)")
            nuevos = list(nuevos) + mf_nuevos
            cambios = list(cambios) + mf_cambios
            retirados_mf = mf_vendidos
            cambios_hoy_acum = acumular_cambios_hoy(mf_nuevos, mf_vendidos, mf_cambios, contar=False)
        else:
            retirados_mf = []
    except Exception as _e:
        print(f"  ⚠️  No se pudo comparar MotorFlash para el informe: {_e}")
        retirados_mf = []

    # 5e) Re-sincronizar carpetas de fotos tras la renumeración de MotorFlash.
    # integrar_motorflash.py puede haber cambiado el "n" de coches DWA (al
    # insertar/quitar coches exclusivos de MotorFlash y renumerar 1..N). Sus
    # carpetas en fotos/ todavía tienen el nombre con el "n" ANTERIOR
    # (sincronizado en los pasos 3c/4) → hay que renombrarlas al "n" NUEVO
    # ANTES de que el paso 7b las archive como "huérfanas".
    pre_mf_por_fisico = {_id_fisico(c): c for c in actuales_pre_mf}
    _resincronizadas = 0
    for car in actuales:
        if car.get("fuente") == "motorflash":
            continue
        pre = pre_mf_por_fisico.get(_id_fisico(car))
        if not pre:
            continue
        n_pre, n_new = pre["n"], car["n"]
        if n_pre == n_new:
            continue
        estado = car.get("estado", "Disponible")
        nombre_actual = nombre_carpeta(n_pre, car["modelo"], car.get("precio", ""), estado)
        nombre_final  = nombre_carpeta(n_new, car["modelo"], car.get("precio", ""), estado)
        if nombre_actual == nombre_final:
            continue
        origen  = PHOTOS_DIR / nombre_actual
        destino = PHOTOS_DIR / nombre_final
        if origen.is_dir() and not destino.exists():
            origen.rename(destino)
            car["fotos"] = sorted(str(f) for f in destino.glob("foto_*.jpg"))
            _resincronizadas += 1
    if _resincronizadas:
        print(f"  🔄 {_resincronizadas} carpeta(s) re-sincronizada(s) tras renumeración de MotorFlash")
        CACHE.write_text(json.dumps(actuales, ensure_ascii=False, indent=2), encoding="utf-8")

    # 5b) Verificar integridad de fotos SIEMPRE y ANTES del PDF
    # Esto garantiza que el PDF y la web nunca usen fotos de otro coche,
    # independientemente de si hubo cambios en el catálogo o no.
    import subprocess, sys
    base = Path(__file__).parent
    print("\n  Verificando integridad de fotos (siempre, antes del PDF)...")
    subprocess.run([sys.executable, str(base / "reparar_fotos_contaminadas.py")], check=False)

    # 6) Regenerar PDF completo con resumen de cambios del día
    # "vendidos" (crudo, comparado contra el scrapeo en vivo de ESTA corrida)
    # NO se usa para informar al usuario: un fallo transitorio de carga en
    # Das WeltAuto (p.ej. "Ver más" no termina de cargar todos los coches a
    # tiempo) hace que el scrapeo devuelva menos coches de los reales, y eso
    # se confundiría con ventas masivas. Para reportar (PDF/email) usamos
    # vendidos_vs_ayer, que compara contra "actuales" — la lista YA protegida
    # por el margen de 2 intentos antes de dar un coche por retirado — así
    # que solo cuenta coches genuinamente confirmados como vendidos.
    resumen = {
        "nuevos":   nuevos,
        "vendidos": vendidos_vs_ayer,
        "cambios":  cambios,
        "cambios_hoy": cambios_hoy_acum,   # historial acumulado del día
        "n_actualizacion": n_actualizacion,
        "totales": {
            "actual":      sum(1 for c in actuales if c["estado"] != "Retirado"),
            "disponibles": sum(1 for c in actuales if c["estado"] == "Disponible"),
            "no_disp":     sum(1 for c in actuales if c["estado"] == "No disponible"),
        }
    }
    crear_pdf(actuales, resumen)
    crear_pdf(actuales, resumen, liviano=True)

    resumen_path = Path(__file__).parent / "resumen_hoy.json"
    resumen_serializable = {
        "nuevos":   [{"n": c["n"], "modelo": c["modelo"]} for c in nuevos],
        "vendidos": [{"n": c["n"], "modelo": c["modelo"]} for c in vendidos_vs_ayer],
        "totales":  resumen["totales"],
    }
    resumen_path.write_text(
        json.dumps(resumen_serializable, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    # Copiar PDF a la carpeta de ejecutables
    ejecutables_dir = Path.home() / "Desktop" / "ejecutable redes"
    if ejecutables_dir.exists():
        shutil.copy2(PDF_PATH, ejecutables_dir / "catalogo_automoviles_rueda.pdf")
        print(f"  PDF copiado -> ejecutable redes/catalogo_automoviles_rueda.pdf")

    # 7) Regenerar todos los prompts y archivos de contenido
    if hay_cambios:
        print("\n  Regenerando prompts y textos...")
        subprocess.run([sys.executable, str(base / "generar_prompts_gemini.py")],     check=False)
        subprocess.run([sys.executable, str(base / "generar_textos_redes.py")],       check=False)
        subprocess.run([sys.executable, str(base / "generar_prompts_video.py")],      check=False)
        subprocess.run([sys.executable, str(base / "generar_prompts_storyboard.py")], check=False)
        subprocess.run([sys.executable, str(base / "generar_prompts_estilos.py")],    check=False)

    # Siempre regenerar archivos Freepik Spaces (actualizados con cada cambio de catálogo)
    print("  Actualizando archivos Freepik Spaces...")
    subprocess.run([sys.executable, str(base / "generar_spaces_freepik.py")], check=False)

    # 7b) Limpiar carpetas huérfanas (siempre — evita mezcla de fotos tras cambio de números)
    import shutil as _shutil
    _archivo = PHOTOS_DIR / "_archivo_carpetas_viejas"
    _archivo.mkdir(exist_ok=True)
    _valid = set()
    for _c in actuales:
        _n  = _c["n"]; _p = _c.get("precio", "")
        _nm = f"{_n:02d} - {_c['modelo']} - {_p}€" if _p else f"{_n:02d} - {_c['modelo']}"
        _estado_c = _c.get("estado", "Disponible")
        # Solo añadir la versión correcta según el estado (no ambas).
        # "Retirado" (vendido / ya no publicado en DWA) NO se añade a _valid
        # a propósito — su carpeta debe archivarse, no conservarse como si
        # fuera un "Reservado" (No disponible) más.
        if _estado_c == "Disponible":
            _valid.add(_nm)               # disponible → carpeta sin RESERVADO
        elif _estado_c == "No disponible":
            _valid.add(_nm + " · RESERVADO")  # reservado → carpeta con RESERVADO
    _archivadas = 0
    for _d in list(PHOTOS_DIR.iterdir()):
        if _d.is_dir() and not _d.name.startswith("_") and _d.name not in _valid:
            # Nombre libre en el archivo: con varias corridas el mismo día, la
            # carpeta "<nombre> (fecha)" ya puede existir, y mover encima de
            # una carpeta existente la mete DENTRO y falla (pasó el 24/09).
            _destino = _archivo / _d.name
            _k = 1
            while _destino.exists():
                _destino = _archivo / f"{_d.name} ({datetime.now().strftime('%Y-%m-%d')} #{_k})"
                _k += 1
            _shutil.move(str(_d), str(_destino))
            _archivadas += 1
    if _archivadas:
        print(f"  🗂  {_archivadas} carpeta(s) huérfana(s) archivadas automáticamente")

    # 7c) Confirmar contra el catálogo final y preparar el aviso del móvil con LAS MISMAS novedades que el correo
    nuevos, cambios = confirmar_con_catalogo(list(nuevos), list(cambios), anteriores, actuales)
    try:
        escribir_aviso(construir_aviso(nuevos, cambios, list(retirados_confirmados) + list(retirados_mf), anteriores, actuales))
    except Exception as _e:
        print(f"  ⚠️  No se pudo preparar el aviso del móvil: {_e}")

    # 8) Escribir informe
    # Usa retirados_confirmados en vez de vendidos (crudo): vendidos compara
    # contra el scrapeo en vivo de ESTA sola corrida, así que un fallo
    # transitorio de carga de Das WeltAuto reporta una "venta masiva" falsa.
    # retirados_confirmados son los que el margen de 2 intentos confirmó
    # genuinamente ausentes — lo mismo que ya se usa para el email/PDF.
    informe_txt = generar_informe(
        nuevos, list(retirados_confirmados) + retirados_mf, cambios, anteriores, actuales,
        cambios_hoy_acum=cambios_hoy_acum,
        n_actualizacion=n_actualizacion
    )
    INFORME.write_text(informe_txt, encoding="utf-8")
    print()
    print(informe_txt)
    print(f"\n  Informe guardado en: {INFORME}")

    print()

if __name__ == "__main__":
    asyncio.run(main())
