#!/usr/bin/env python3
"""
Automóviles Rueda — Generador de Catálogo Web
==============================================
Lee datos_coches.json, copia fotos a web_fotos/ y genera index.html
"""

import functools, hashlib, html, json, os, shutil, sys, unicodedata, urllib.parse
from datetime import datetime
from zoneinfo import ZoneInfo
from pathlib import Path
import requests

from catalogo_rueda_v2 import _es_foto_exterior, nombre_carpeta
import comparador
import confianza_dwa
import ficha_tecnica
import aleman
import prensa
import vendidos   # registro de coches vendidos + 404.html «vendido + similares»
import pruebas
import quienes_somos
import precio_fin   # precio financiando (variante B): contado menos la mayor bonificación de financiación
import recortar_portadas
import subprocess

BASE_DIR   = Path(__file__).parent
JSON_PATH  = BASE_DIR / "datos_coches.json"
FOTOS_DIR  = BASE_DIR / "fotos"
WEB_FOTOS  = BASE_DIR / "web_fotos"
HTML_PATH  = BASE_DIR / "index.html"

DASWELTAUTO = "https://www.dasweltauto.es"

# Perfiles de asesor — cada uno genera su propia copia del sitio (mismos
# coches y fotos, compartidos) en su propia carpeta de salida.
# "carpeta": "" => se genera en la raíz del repo (BASE_DIR).
PERFILES = [
    {
        "id": "andres",
        "carpeta": "",
        "nombre": "Andrés Vázquez",
        "telefono": "610 02 90 56",
        "email": "andres.vazquez@automovilesrueda.com",
        "avatar": "/assets/asesor-andres.jpg",
        "redes": [
            ("instagram", "https://www.instagram.com/seat_cupra_velezmalaga_ar/"),
            ("facebook", "https://www.facebook.com/profile.php?id=61560676831246"),
            ("tiktok", "https://www.tiktok.com/@automoviles.rueda"),
        ],
        # DasWeltAuto - Automóviles Rueda, Av. del Rey Juan Carlos I, 27, Vélez-Málaga
        "maps_url": "https://www.google.com/maps/dir/?api=1&destination=36.7643057,-4.0985743",
        "direccion": {"calle": "Av. del Rey Juan Carlos I, 27", "cp": "29700", "localidad": "Vélez-Málaga",
                      "lat": 36.7643057, "lng": -4.0985743},
    },
    {
        "id": "alejandro",
        "carpeta": "alejandro",
        "nombre": "Alejandro Morales Pájaro",
        "telefono": "685 90 77 41",
        "email": "alejandro.morales@automovilesrueda.com",
        "avatar": "/assets/asesor-alejandro.jpg",
        "redes": [
            ("facebook", "https://www.facebook.com/alejandroautomovilesrueda"),
            ("instagram", "https://www.instagram.com/alejandroautomovilesrueda/"),
        ],
        # Automóviles Rueda Ocasión | Das WeltAuto, Av. de Velázquez, 103, Málaga
        "maps_url": "https://www.google.com/maps/dir/?api=1&destination=36.6913379,-4.455824",
        "direccion": {"calle": "Av. de Velázquez, 103", "cp": "29004", "localidad": "Málaga",
                      "lat": 36.6913379, "lng": -4.455824},
    },
    {
        "id": "eva",
        "carpeta": "eva",
        "nombre": "Eva Marín",
        "telefono": "665 93 28 60",
        "email": "eva.marin@automovilesrueda.com",
        "avatar": "/assets/asesor-eva.jpg",
        "redes": [],                      # sin redes propias: la cabecera no lleva iconos
        "destacados_de": "alejandro",     # usa los destacados que elige Alejandro en /admin/
        # Misma sede que Alejandro: Automóviles Rueda Ocasión | Das WeltAuto, Av. de Velázquez, 103, Málaga
        "maps_url": "https://www.google.com/maps/dir/?api=1&destination=36.6913379,-4.455824",
        "direccion": {"calle": "Av. de Velázquez, 103", "cp": "29004", "localidad": "Málaga",
                      "lat": 36.6913379, "lng": -4.455824},
    },
]

def datos_perfil(perfil: dict) -> dict:
    """Deriva los valores calculados (nombre corto, teléfono en formatos
    wa.me/tel:, carpeta de salida, dominio de la página) a partir de un
    perfil de PERFILES. Centraliza el cálculo para no repetirlo en cada
    función que necesita estos datos."""
    telefono_digits = perfil["telefono"].replace(" ", "")
    telefono_wa = "34" + telefono_digits
    out_dir = BASE_DIR / perfil["carpeta"] if perfil["carpeta"] else BASE_DIR
    dominio_pagina = f"{DOMINIO_BASE}/{perfil['carpeta']}" if perfil["carpeta"] else DOMINIO_BASE
    return {
        "nombre": perfil["nombre"],
        "nombre_corto": perfil["nombre"].split()[0],
        "telefono": perfil["telefono"],
        "telefono_wa": telefono_wa,
        "telefono_tel_href": "+" + telefono_wa,
        "email": perfil["email"],
        "out_dir": out_dir,
        "dominio_pagina": dominio_pagina,
    }

# ── URL foto principal Das WeltAuto (siempre exterior) ───────────────────────

def dwa_foto_url(url_relativa: str) -> str:
    """Construye URL de foto exterior principal desde URL relativa del anuncio.
    Formato: ID del anuncio → rellenado a 11 dígitos → partido en pares de 2."""
    if not url_relativa:
        return ""
    listing_id = url_relativa.rstrip('/').split('/')[-1]
    padded = listing_id.zfill(11)
    path = '/'.join(padded[i:i+2] for i in range(0, len(padded), 2))
    return f"{DASWELTAUTO}/esp/fotos_anuncios/{path}/x01.jpg"

def archivo_ficha(car: dict) -> str:
    """Nombre ESTABLE del archivo de la ficha: modelo + número del anuncio
    (p.ej. "cupra-formentor-193600528.html"). Nunca usa "n", que cambia en
    cada actualización: Google (y quien guardó el enlace) tiene que encontrar
    siempre el mismo coche en la misma dirección."""
    ident = id_estable_coche(car)
    slug = slug_coche(car["modelo"])
    if ident.startswith("dwa-"):
        return f"{slug}-{ident[4:]}.html"
    if ident.startswith("mf-"):
        return f"{slug}-mf{ident[3:]}.html"
    return f"{car['n']:02d}-{slug}.html"

def archivo_ficha_antiguo(car: dict) -> str:
    """Nombre antiguo, por posición en la lista (hasta 09/2026). Se sigue
    generando como redirección para no romper enlaces ya compartidos."""
    return f"{car['n']:02d}-{slug_coche(car['modelo'])}.html"

def _num(texto) -> int:
    digitos = "".join(ch for ch in str(texto or "") if ch.isdigit())
    return int(digitos) if digitos else 0

def jsonld_concesionario(perfil: dict) -> dict:
    d = perfil.get("direccion", {})
    datos = datos_perfil(perfil)
    return {
        "@type": "AutoDealer",
        "name": "Automóviles Rueda",
        "url": datos["dominio_pagina"] + "/",
        "telephone": "+" + datos["telefono_wa"],
        "address": {"@type": "PostalAddress", "streetAddress": d.get("calle", ""),
                    "postalCode": d.get("cp", ""), "addressLocality": d.get("localidad", ""),
                    "addressRegion": "Málaga", "addressCountry": "ES"},
        "geo": {"@type": "GeoCoordinates", "latitude": d.get("lat"), "longitude": d.get("lng")},
        "sameAs": [u for _, u in perfil.get("redes", [])],
        "areaServed": [{"@type": "AdministrativeArea", "name": "Axarquía"}, {"@type": "City", "name": "Vélez-Málaga"}, {"@type": "City", "name": "Málaga"}],
        "description": "Concesionario oficial SEAT, CUPRA y Das WeltAuto: coches de ocasión y seminuevos con garantía en Vélez-Málaga y Málaga.",
    }

def jsonld_coche(car: dict, perfil: dict, url: str, imagen: str) -> str:
    """Datos estructurados schema.org/Car: Google entiende que la página es un
    coche en venta, con precio, km, año... (resultados enriquecidos)."""
    estado = car.get("estado", "")
    disponibilidad = {"Disponible": "InStock", "No disponible": "LimitedAvailability"}.get(estado, "SoldOut")
    anio = "".join(ch for ch in str(car.get("fecha", ""))[-4:] if ch.isdigit())
    marca = car["modelo"].split()[0]
    datos = {
        "@context": "https://schema.org",
        "@type": "Car",
        "name": f'{car["modelo"]} {car["version"]}',
        "brand": {"@type": "Brand", "name": marca},
        "model": " ".join(car["modelo"].split()[1:]) or car["modelo"],
        "vehicleConfiguration": car.get("version", ""),
        "url": url,
        "itemCondition": "https://schema.org/UsedCondition",
        "mileageFromOdometer": {"@type": "QuantitativeValue", "value": _num(car.get("km")), "unitCode": "KMT"},
        "fuelType": car.get("combustible", ""),
        "vehicleTransmission": car.get("cambio", ""),
        "offers": {
            "@type": "Offer",
            "price": _num(car.get("precio")),
            "priceCurrency": "EUR",
            "availability": f"https://schema.org/{disponibilidad}",
            "url": url,
            "seller": jsonld_concesionario(perfil),
        },
    }
    if anio:
        datos["vehicleModelDate"] = anio
    if car.get("color"):
        datos["color"] = car["color"]
    if imagen:
        datos["image"] = imagen
    return ('<script type="application/ld+json">'
            + json.dumps(datos, ensure_ascii=False).replace("</", "<\\/") + "</script>")

def id_estable_coche(car: dict) -> str:
    """Identificador que NO cambia entre corridas — a diferencia de "n",
    que es solo la posición del coche en la lista y se reasigna cada vez
    que se vuelve a scrapear el catálogo (ahora dos veces al día, vía la
    automatización en la nube). Se usa para que /admin y los destacados
    sigan apuntando al mismo coche real aunque el catálogo se reordene.
    Confirmado en producción: un "n" reciclado hizo que un BMW heredara la
    etiqueta de destacado — y la carpeta de fotos — de otro coche."""
    if car.get("motorflash_id"):
        return f"mf-{car['motorflash_id']}"
    url = car.get("url", "")
    if url:
        listing_id = url.rstrip("/").split("/")[-1]
        if listing_id.isdigit():
            return f"dwa-{listing_id}"
    return f"n-{car['n']}"

# ── Traducción ES/EN — texto libre cacheado, vocabulario fijo por diccionario ─

CONFIG_PATH = BASE_DIR / "config.txt"
TRADUCCIONES_PATH = BASE_DIR / "traducciones_cache.json"

def _leer_google_api_key() -> "str | None":
    """Misma convención que generar_imagenes_gemini.py: GOOGLE_API_KEY=... en config.txt."""
    if not CONFIG_PATH.exists():
        return None
    for linea in CONFIG_PATH.read_text(encoding="utf-8").splitlines():
        if linea.strip().startswith("GOOGLE_API_KEY="):
            key = linea.split("=", 1)[1].strip()
            return key or None
    return None

def _cliente_gemini_o_none():
    """Cliente de Gemini para traducir texto libre, o None si no hay API key
    o falta el paquete — en ese caso el texto libre se queda en español (el
    toggle de idioma sigue funcionando para el resto de la página, solo no
    traduce ese texto ese día)."""
    key = _leer_google_api_key()
    if not key:
        print("  ⚠️  Sin GOOGLE_API_KEY en config.txt — el texto libre no se traduce hoy.")
        return None
    try:
        from google import genai
        return genai.Client(api_key=key)
    except ImportError:
        print("  ⚠️  Falta el paquete google-genai — el texto libre no se traduce hoy.")
        return None

def _cargar_cache_traducciones() -> dict:
    if TRADUCCIONES_PATH.exists():
        return json.loads(TRADUCCIONES_PATH.read_text(encoding="utf-8"))
    return {}

def _guardar_cache_traducciones(cache: dict) -> None:
    TRADUCCIONES_PATH.write_text(
        json.dumps(cache, ensure_ascii=False, indent=2, sort_keys=True), encoding="utf-8"
    )

def i18n_span(es: str, en: str, cls: str = "") -> str:
    """Envuelve un texto para el toggle de idioma del header: se ve el
    español por defecto, con el inglés en data-en y el alemán en data-de
    para cuando el visitante toca la bandera 🇬🇧 / 🇩🇪 (ver assets/idioma.js).
    El alemán sale del diccionario de aleman.py (traducido con Gemini una vez)."""
    es_attr = html.escape(es, quote=True)
    en_attr = html.escape(en, quote=True)
    de_attr = html.escape(aleman.de(es, en), quote=True)
    extra = f" {cls}" if cls else ""
    return f'<span class="rd-i18n{extra}" data-es="{es_attr}" data-en="{en_attr}" data-de="{de_attr}">{html.escape(es)}</span>'

def i18n_span3(es: str, en: str, de: str, cls: str = "") -> str:
    """Como i18n_span pero con el alemán escrito a mano — para textos con
    datos que cambian (fecha, nombre del asesor) que no deben ir al
    diccionario de aleman.py (se llenaría de variantes)."""
    extra = f" {cls}" if cls else ""
    a = lambda t: html.escape(t, quote=True)
    return (f'<span class="rd-i18n{extra}" data-es="{a(es)}" data-en="{a(en)}" data-de="{a(de)}">'
            f'{html.escape(es)}</span>')

COMBUSTIBLE_EN = {
    "Gasolina": "Petrol", "Diésel": "Diesel", "Diesel": "Diesel",
    "Híbrido": "Hybrid", "Hibrido": "Hybrid", "Eléctrico": "Electric", "Electrico": "Electric",
}
CAMBIO_EN = {"Manual": "Manual", "Automático": "Automatic", "Automatico": "Automatic"}
ESTADO_EN = {"Disponible": "Available", "Reservado": "Reserved"}

def _hash_coche_traducible(car: dict) -> str:
    contenido = (car.get("version", "") + "\n" +
                 "\n".join(car.get("equipamiento", [])) + "\n" +
                 car.get("color", ""))
    return hashlib.sha256(contenido.encode("utf-8")).hexdigest()[:16]

def traducir_coche(car: dict, cache: dict, client) -> dict:
    """Traduce version + equipamiento + color de un coche al inglés en una
    sola llamada a Gemini, cacheada por hash del contenido combinado — si
    nada de eso cambió desde la corrida anterior, no se vuelve a llamar a
    la API. Si falla la API (o no hay client), devuelve los mismos textos
    en español: el toggle de idioma sigue funcionando, solo no traduce ese
    texto libre ese día."""
    version = car.get("version", "")
    equipamiento = car.get("equipamiento", [])
    color = car.get("color", "")
    h = _hash_coche_traducible(car)
    if h in cache:
        return cache[h]
    fallback = {"version_en": version, "equipamiento_en": list(equipamiento), "color_en": color}
    if client is None:
        return fallback
    payload = {"version": version, "equipamiento": equipamiento, "color": color}
    prompt = (
        "Traduce al inglés este JSON de una ficha de coche usado (concesionario "
        "en España), tono comercial y natural para un comprador angloparlante. "
        "Devuelve SOLO un JSON con las mismas claves (version, equipamiento "
        "como lista en el mismo orden, color), sin explicaciones ni markdown:\n\n"
        + json.dumps(payload, ensure_ascii=False)
    )
    try:
        response = client.models.generate_content(model="gemini-3.6-flash", contents=prompt)
        texto = (response.text or "").strip()
        texto = texto.removeprefix("```json").removeprefix("```").removesuffix("```").strip()
        datos = json.loads(texto)
        resultado = {
            "version_en": datos.get("version") or version,
            "equipamiento_en": datos.get("equipamiento") or list(equipamiento),
            "color_en": datos.get("color") or color,
        }
        if len(resultado["equipamiento_en"]) != len(equipamiento):
            resultado["equipamiento_en"] = list(equipamiento)  # desalineado → mejor español que roto
        cache[h] = resultado
        return resultado
    except Exception as e:
        print(f"  ⚠️  Traducción falló para coche #{car.get('n')}: {e}")
        return fallback

_ICONO_INSTAGRAM = '''<svg width="22" height="22" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="igGrad" x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="#FED576"/>
          <stop offset="26%" stop-color="#F47133"/>
          <stop offset="61%" stop-color="#BC3081"/>
          <stop offset="100%" stop-color="#4F5BD5"/>
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="22" height="22" rx="6" fill="url(#igGrad)"/>
      <rect x="6.5" y="6.5" width="11" height="11" rx="3.5" fill="none" stroke="#fff" stroke-width="1.6"/>
      <circle cx="12" cy="12" r="3.1" fill="none" stroke="#fff" stroke-width="1.6"/>
      <circle cx="16" cy="8" r="1.05" fill="#fff"/>
    </svg>'''

_ICONO_FACEBOOK = '''<svg width="22" height="22" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
      <circle cx="12" cy="12" r="11" fill="#1877F2"/>
      <path d="M15.4 12.5h-2.2V20h-3v-7.5H8.6v-2.6h1.6V8.3c0-1.7 1-2.9 3.1-2.9h2.1v2.6h-1.3c-.7 0-.9.3-.9.9v1.4h2.3l-.3 2.6z" fill="#fff"/>
    </svg>'''

_ICONO_TIKTOK = '''<svg width="22" height="22" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
      <rect x="1" y="1" width="22" height="22" rx="6" fill="#010101"/>
      <g transform="translate(0.6,-0.4)">
        <path d="M15.6 5.5c.5 1.4 1.6 2.5 3.1 2.8v2.4c-1.1 0-2.1-.3-3-1v5.1c0 2.6-2.1 4.7-4.7 4.7S6.3 17 6.3 14.4s2.1-4.7 4.7-4.7c.2 0 .4 0 .6.1v2.5c-.2-.1-.4-.1-.6-.1-1.2 0-2.2 1-2.2 2.2s1 2.2 2.2 2.2 2.2-1 2.2-2.2V4h2.4c.1.5.2 1 .4 1.5z" fill="#25F4EE"/>
      </g>
      <g transform="translate(-0.6,0.4)">
        <path d="M15.6 5.5c.5 1.4 1.6 2.5 3.1 2.8v2.4c-1.1 0-2.1-.3-3-1v5.1c0 2.6-2.1 4.7-4.7 4.7S6.3 17 6.3 14.4s2.1-4.7 4.7-4.7c.2 0 .4 0 .6.1v2.5c-.2-.1-.4-.1-.6-.1-1.2 0-2.2 1-2.2 2.2s1 2.2 2.2 2.2 2.2-1 2.2-2.2V4h2.4c.1.5.2 1 .4 1.5z" fill="#FE2C55"/>
      </g>
      <path d="M15.6 5.5c.5 1.4 1.6 2.5 3.1 2.8v2.4c-1.1 0-2.1-.3-3-1v5.1c0 2.6-2.1 4.7-4.7 4.7S6.3 17 6.3 14.4s2.1-4.7 4.7-4.7c.2 0 .4 0 .6.1v2.5c-.2-.1-.4-.1-.6-.1-1.2 0-2.2 1-2.2 2.2s1 2.2 2.2 2.2 2.2-1 2.2-2.2V4h2.4c.1.5.2 1 .4 1.5z" fill="#fff"/>
    </svg>'''

_ICONOS_REDES = {
    "instagram": ("Instagram", _ICONO_INSTAGRAM),
    "facebook": ("Facebook", _ICONO_FACEBOOK),
    "tiktok": ("TikTok", _ICONO_TIKTOK),
}

def header_social_html(redes: list) -> str:
    """Iconos de redes sociales del header (con leyenda debajo) — compartida
    entre index.html y las fichas de coche, pero las redes en sí son propias
    de cada perfil (`perfil["redes"]`, lista de tuplas (tipo, url)). Sin redes → nada."""
    if not redes:
        return ""
    enlaces = "\n    ".join(
        f'<a href="{url}" target="_blank" rel="noopener" aria-label="{_ICONOS_REDES[tipo][0]}">\n      {_ICONOS_REDES[tipo][1]}\n    </a>'
        for tipo, url in redes
    )
    return f'''<div class="rd-header-social-wrap">
  <div class="rd-header-social">
    {enlaces}
  </div>
  <span class="rd-header-social-caption">Síguenos en nuestras redes sociales</span>
</div>'''

def base_perfil(perfil: dict) -> str:
    """Prefijo de URL del perfil: '' para Andrés (raíz), '/alejandro' para Alejandro."""
    return f"/{perfil['carpeta']}" if perfil["carpeta"] else ""


def nav_perfil_html(perfil: dict, activo: str) -> str:
    """Botones Coches / Quiénes somos del encabezado (ver confianza_dwa.nav_html)."""
    return confianza_dwa.nav_html(i18n_span, base_perfil(perfil), activo)


def maps_button_html(maps_url: str) -> str:
    """Botón 'Cómo llegar' del header — enlace directo a indicaciones de
    Google Maps hacia el local de este perfil. En mobile se colapsa a solo
    el ícono (ver CSS .rd-maps-btn-label) para no saturar el header."""
    return f'''<a class="rd-maps-btn" href="{maps_url}" target="_blank" rel="noopener" aria-label="Cómo llegar">
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
    <span class="rd-maps-btn-label">Cómo llegar</span>
  </a>'''

_BANDERA_ES = '''<svg width="20" height="14" viewBox="0 0 20 14" xmlns="http://www.w3.org/2000/svg">
      <rect width="20" height="14" fill="#AA151B"/>
      <rect y="3.5" width="20" height="7" fill="#F1BF00"/>
    </svg>'''

_BANDERA_GB = '''<svg width="20" height="14" viewBox="0 0 20 14" xmlns="http://www.w3.org/2000/svg">
      <rect width="20" height="14" fill="#012169"/>
      <path d="M0 0 L20 14 M20 0 L0 14" stroke="#FFFFFF" stroke-width="2.8"/>
      <path d="M0 0 L20 14 M20 0 L0 14" stroke="#C8102E" stroke-width="1.4"/>
      <path d="M10 0 V14 M0 7 H20" stroke="#FFFFFF" stroke-width="4.6"/>
      <path d="M10 0 V14 M0 7 H20" stroke="#C8102E" stroke-width="2.6"/>
    </svg>'''

_BANDERA_DE = '''<svg width="20" height="14" viewBox="0 0 20 14" xmlns="http://www.w3.org/2000/svg">
      <rect width="20" height="14.01" fill="#000000"/>
      <rect y="4.67" width="20" height="4.67" fill="#DD0000"/>
      <rect y="9.34" width="20" height="4.67" fill="#FFCE00"/>
    </svg>'''

def lang_toggle_html() -> str:
    """Botones de bandera para cambiar el idioma visible — comparten el
    mismo assets/idioma.js en index.html y en cada ficha de coche.
    Banderas como SVG inline (no emoji): Windows/Edge no renderiza los
    emoji de bandera regional-indicator como banderas — se ven como texto
    o un cuadro vacío. SVG evita depender de la fuente de emoji del SO."""
    return f'''<div class="rd-lang-toggle">
    <button type="button" class="rd-lang-btn activo" data-lang="es" aria-label="Ver en español">{_BANDERA_ES}</button>
    <button type="button" class="rd-lang-btn" data-lang="en" aria-label="View in English">{_BANDERA_GB}</button>
    <button type="button" class="rd-lang-btn" data-lang="de" aria-label="Auf Deutsch ansehen">{_BANDERA_DE}</button>
  </div>'''


def accesos_ocultos_html() -> str:
    """Dos puntitos casi invisibles al final del pie (solo en el index de
    Andrés): el primero abre el historial de precios interno, el segundo
    lanza la actualización del catálogo en GitHub Actions al momento. Usa el
    mismo token que guarda /admin/ en este dispositivo (localStorage) — el
    token nunca va en el código de la página."""
    return '''
  <p class="rd-footer-priv">
    <a href="historial-precios/" aria-label="Historial" rel="nofollow">·</a>
    <a href="#" id="rd-priv-upd" aria-label="Actualizar" rel="nofollow">·</a>
  </p>
<script>
(function() {
  var b = document.getElementById('rd-priv-upd');
  if (!b) return;
  b.addEventListener('click', async function(e) {
    e.preventDefault();
    var token = null;
    try { token = localStorage.getItem('rd_admin_token'); } catch (_) {}
    if (!token) {
      if (confirm('Este dispositivo no tiene el token guardado. ¿Ir a /admin/ para ponerlo?')) location.href = '/admin/';
      return;
    }
    if (!confirm('¿Actualizar el catálogo ahora?\\n\\nTarda unos 12-15 min y te llega el correo al terminar.')) return;
    try {
      var r = await fetch('https://api.github.com/repos/andresvazquez11/automoviles-rueda-catalogo/actions/workflows/actualizar-catalogo.yml/dispatches', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' },
        body: JSON.stringify({ ref: 'main' })
      });
      if (r.status === 204) alert('✅ Actualización lanzada. En unos 15 min la web se refresca y te llega el correo.');
      else if (r.status === 401 || r.status === 403 || r.status === 404) alert('❌ El token no tiene permiso para lanzar la actualización (falta "Actions: Read and write"). Código ' + r.status);
      else alert('❌ No se pudo lanzar la actualización. Código ' + r.status);
    } catch (err) {
      alert('❌ Error de conexión: ' + err.message);
    }
  });
})();
</script>'''


def footer_whatsapp_html(perfil: dict, link_dwa: str = "https://www.dasweltauto.es/esp/concesionario-seat-automoviles-rueda", accesos_ocultos: bool = False) -> str:
    """Pie de página (contacto + enlace DWA + última actualización) y botón
    flotante de WhatsApp — compartidos entre index.html y las fichas de coche.
    `perfil` trae los datos de contacto del asesor de PERFILES.
    `accesos_ocultos` añade los dos puntitos privados (ver accesos_ocultos_html)."""
    # datetime.now() sin tz da la hora UTC del runner de GitHub Actions, no la
    # de Madrid — por eso el pie mostraba 2h menos que el correo (que sí usa
    # TZ=Europe/Madrid). Mismo huso horario acá para que coincidan.
    ahora = datetime.now(ZoneInfo("Europe/Madrid")).strftime('%d/%m/%Y — %H:%M')
    nombre = perfil["nombre"]
    telefono = perfil["telefono"]
    email = perfil["email"]
    telefono_wa = "34" + telefono.replace(" ", "")
    # Mensaje con el que se abre WhatsApp, en el idioma de la web (el script de
    # abajo cambia el enlace al pulsar según el idioma elegido).
    mensajes_wa = {
        "es": f"Hola {nombre.split()[0]}, te escribo desde el catálogo de coches. Me interesa uno de los vehículos.",
        "en": f"Hi {nombre.split()[0]}, I'm writing from your car catalogue. I'm interested in one of the vehicles.",
        "de": f"Hallo {nombre.split()[0]}, ich schreibe Ihnen über Ihren Fahrzeugkatalog. Ich interessiere mich für eines der Fahrzeuge.",
    }
    mensaje_wa = urllib.parse.quote(mensajes_wa["es"])
    attrs_wa = " ".join(f'data-msg-{k}="{html.escape(urllib.parse.quote(v), quote=True)}"' for k, v in mensajes_wa.items())
    nombre_corto = nombre.split()[0]
    inicial = nombre_corto[0]
    avatar_url = perfil.get("avatar", "")
    avatar_html = (f'<img src="{avatar_url}" alt="{nombre}">' if avatar_url else inicial)
    return f'''
<footer class="rd-footer">
  <p>
    <strong>Automóviles Rueda</strong> · {nombre} ·
    <a href="tel:{telefono.replace(' ', '')}">{telefono}</a> ·
    <a href="mailto:{email}">{email}</a>
  </p>
  <p class="rd-footer-dwa">
    <a href="{link_dwa}" target="_blank" rel="noopener">{i18n_span3("Ver todos los coches en Das WeltAuto ↗", "See all cars on Das WeltAuto ↗", "Alle Fahrzeuge bei Das WeltAuto ansehen ↗")}</a>
  </p>
  <p class="rd-footer-updated">🔄 {i18n_span3(f"Última actualización: {ahora} h", f"Last updated: {ahora}", f"Letzte Aktualisierung: {ahora} Uhr")}</p>{accesos_ocultos_html() if accesos_ocultos else ""}
</footer>

<div class="rd-wa-popup" id="rd-wa-popup">
  <div class="rd-wa-popup-header">
    <div class="rd-wa-popup-avatar">{avatar_html}</div>
    <div class="rd-wa-popup-info">
      <strong>{nombre}</strong>
      <span>Automóviles Rueda</span>
    </div>
    <button type="button" class="rd-wa-popup-close" onclick="document.getElementById('rd-wa-popup').classList.remove('activo')" aria-label="Cerrar chat">&times;</button>
  </div>
  <div class="rd-wa-popup-body">
    <div class="rd-wa-popup-bubble">{i18n_span3(f"¡Hola! Soy {nombre_corto}. ¿En qué puedo ayudarte? 😊", f"Hi! I'm {nombre_corto}. How can I help you? 😊", f"Hallo! Ich bin {nombre_corto}. Wie kann ich Ihnen helfen? 😊")}</div>
  </div>
  <a class="rd-wa-popup-cta" id="rd-wa-popup-cta" href="https://wa.me/{telefono_wa}?text={mensaje_wa}" {attrs_wa} target="_blank" rel="noopener">
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413z"/></svg>
    {i18n_span3("Iniciar conversación", "Start chat", "Chat starten")}
  </a>
</div>

<button type="button" class="rd-whatsapp-float" onclick="document.getElementById('rd-wa-popup').classList.toggle('activo')" aria-label="Chatear por WhatsApp con {nombre}">
  <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413z"/></svg>
  <span class="rd-wa-label">WhatsApp</span>
</button>

<script>
(function() {{
  // El mensaje de WhatsApp sale en el idioma elegido en la web.
  var cta = document.getElementById('rd-wa-popup-cta');
  if (cta) cta.addEventListener('click', function() {{
    var l = (window.rdIdiomaActual && window.rdIdiomaActual()) || 'es';
    var msg = cta.getAttribute('data-msg-' + l) || cta.getAttribute('data-msg-es');
    cta.href = cta.href.split('?')[0] + '?text=' + msg;
  }});
  // Mini chat de bienvenida, poco invasivo:
  //  · en modo asesor (5 toques en el nombre, ver assets/enviar.js) nunca se abre solo;
  //  · al cliente NO le sale al entrar: una sola vez por visita, cuando empieza a
  //    navegar (baja media pantalla), y se cierra solo a los 5 s salvo que lo toque.
  //  La burbuja verde y la ✕ siguen funcionando a mano como siempre.
  var popup = document.getElementById('rd-wa-popup');
  if (!popup) return;
  function esAsesor() {{ try {{ return localStorage.getItem('rd_asesor') === '1'; }} catch (e) {{ return false; }} }}
  function yaVisto() {{ try {{ return sessionStorage.getItem('rd_wa_visto') === '1'; }} catch (e) {{ return false; }} }}
  function marcarVisto() {{ try {{ sessionStorage.setItem('rd_wa_visto', '1'); }} catch (e) {{}} }}
  var tocado = false;
  ['pointerenter', 'touchstart', 'focusin'].forEach(function(ev) {{
    popup.addEventListener(ev, function() {{ tocado = true; }}, {{ passive: true }});
  }});
  var flotante = document.querySelector('.rd-whatsapp-float');
  if (flotante) flotante.addEventListener('click', function() {{ tocado = true; marcarVisto(); }});
  function abrirPopupWa() {{
    if (esAsesor() || yaVisto() || popup.classList.contains('activo')) return;
    marcarVisto();
    popup.classList.add('activo');
    setTimeout(function() {{ if (!tocado) popup.classList.remove('activo'); }}, 5000);
  }}
  if (esAsesor() || yaVisto()) return;
  function alNavegar() {{
    if (window.scrollY < window.innerHeight * 0.5) return;
    window.removeEventListener('scroll', alNavegar);
    if (document.visibilityState === 'visible') {{ setTimeout(abrirPopupWa, 600); return; }}
    // pestaña en segundo plano: esperar a que vuelva a verse
    document.addEventListener('visibilitychange', function onVis() {{
      if (document.visibilityState !== 'visible') return;
      document.removeEventListener('visibilitychange', onVis);
      setTimeout(abrirPopupWa, 600);
    }});
  }}
  window.addEventListener('scroll', alNavegar, {{ passive: true }});
}})();
</script>
'''

def goatcounter_script_html() -> str:
    """Contador de visitas GoatCounter — compartido entre index.html y cada
    ficha de coche, para que cada página cuente sus propias visitas.
    (Se añadió a mano en index.html el 18/05/2026, pero se perdió al pasar a
    fichas individuales generadas por script — ahora vive aquí para que
    sobreviva a cada regeneración.)"""
    return '<script data-goatcounter="https://andresvazquez11.goatcounter.com/count" async src="//gc.zgo.at/count.js"></script>'

def obtener_portada_dwa_bytes(url_relativa: str) -> "bytes | None":
    """Descarga la foto de portada (x01.jpg) directamente de DWA por la URL
    del anuncio — identidad segura (no depende de "n" ni de si la carpeta
    local tiene el nombre "correcto"). DWA sigue sirviendo esta foto aunque
    el coche ya esté reservado/no disponible, mientras el anuncio siga
    publicado (solo deja de existir cuando pasa a "Retirado")."""
    foto_url = dwa_foto_url(url_relativa)
    if not foto_url:
        return None
    try:
        r = requests.get(foto_url, timeout=15, headers={"User-Agent": "Mozilla/5.0"})
        if r.status_code == 200 and len(r.content) > 20000:
            return r.content
    except Exception:
        pass
    return None

def obtener_galeria_dwa_bytes(url_relativa: str, max_fotos: int = 8) -> list[bytes]:
    """Descarga hasta max_fotos fotos (x01, x02, ...) directamente de DWA por
    la URL del anuncio — misma identidad segura que obtener_portada_dwa_bytes,
    pero trayendo la galería completa en vez de solo la portada. Se usa cuando
    la carpeta local no puede confiarse (la portada guardada no coincide con
    la real de DWA), para no perder todas las fotos por ese motivo — antes se
    descartaba la carpeta entera y quedaba solo 1 foto publicada."""
    if not url_relativa:
        return []
    listing_id = str(url_relativa).rstrip("/").split("/")[-1]
    padded = listing_id.zfill(11)
    path = "/".join(padded[i:i+2] for i in range(0, len(padded), 2))
    fotos: list[bytes] = []
    for i in range(1, max_fotos + 1):
        foto_url = f"{DASWELTAUTO}/esp/fotos_anuncios/{path}/x{i:02d}.jpg"
        try:
            r = requests.get(foto_url, timeout=15, headers={"User-Agent": "Mozilla/5.0"})
            if r.status_code == 200 and len(r.content) > 20000:
                fotos.append(r.content)
            else:
                break  # la galería de DWA es secuencial sin huecos
        except Exception:
            break
    return fotos

def _guardar_galeria_en_cache(coche: dict, galeria_dwa: list[bytes]) -> None:
    """Guarda la galería verificada también en fotos/ — la carpeta que se
    restaura como caché entre corridas del workflow en la nube (GitHub
    Actions cache), no una carpeta en la computadora de nadie. Si esto no se
    guarda acá, la comparación de portada de la próxima actualización vuelve
    a fallar contra la misma carpeta vieja, y cada actualización repetiría la
    descarga completa de 8 fotos por coche en vez de reusar la caché."""
    try:
        nombre = nombre_carpeta(coche["n"], coche["modelo"], coche.get("precio", ""),
                                 coche.get("estado", "Disponible"))
        carpeta_cache = FOTOS_DIR / nombre
        carpeta_cache.mkdir(parents=True, exist_ok=True)
        for _viejo in carpeta_cache.glob("foto_*.jpg"):
            _viejo.unlink()
        for i, contenido in enumerate(galeria_dwa, start=1):
            (carpeta_cache / f"foto_{i:02d}.jpg").write_bytes(contenido)
    except Exception:
        pass  # la caché es una optimización — si falla, no debe romper la publicación

# ── Utilidades de carpeta ────────────────────────────────────────────────────

def find_car_folder(n: int, modelo: str, precio: str = ""):
    """Busca carpeta por número+modelo+precio. Funciona con o sin · RESERVADO."""
    if not FOTOS_DIR.exists():
        return None
    prefijo_modelo = f"{n:02d} - {modelo}"
    precio_str = str(precio).replace(",", ".")

    # 1. Exacto: número + modelo + precio (con o sin RESERVADO)
    if precio:
        for candidata in sorted(FOTOS_DIR.iterdir()):
            if (candidata.is_dir()
                    and candidata.name.startswith(prefijo_modelo)
                    and precio_str in candidata.name):
                return candidata

    # 2. Número + modelo (sin precio, por si cambió)
    for candidata in sorted(FOTOS_DIR.iterdir()):
        if candidata.is_dir() and candidata.name.startswith(prefijo_modelo):
            return candidata

    return None

# ── Copiar fotos ─────────────────────────────────────────────────────────────

def copiar_fotos(coches: list[dict]) -> dict[int, list[str]]:
    WEB_FOTOS.mkdir(exist_ok=True)
    rutas: dict[int, list[str]] = {}
    for coche in coches:
        n = coche["n"]
        if coche.get("fuente") == "motorflash":
            # Los coches de MotorFlash no tienen carpeta en fotos/ (esa es solo
            # para lo scrapeado de DWA) — sus fotos ya están en web_fotos/{n:02d}/
            # puestas por integrar_motorflash.py, con su propio control de
            # identidad por motorflash_id. No tocar esa carpeta aquí.
            continue
        if n in rutas:
            print(f"  ⚠️  n={n} duplicado en la lista de coches activos — {coche['modelo']} "
                  f"pisaría las fotos de otro coche con el mismo número, se omite")
            continue
        carpeta = find_car_folder(coche["n"], coche["modelo"], coche.get("precio", ""))
        dest = WEB_FOTOS / f"{n:02d}"
        dest.mkdir(exist_ok=True)
        urls: list[str] = []
        fotos_src = sorted(carpeta.glob("foto_*.jpg")) if (carpeta and carpeta.exists()) else []

        # Una carpeta con el NOMBRE correcto (número+modelo+precio) no garantiza
        # que el CONTENIDO sea del coche correcto — puede haber quedado
        # contaminada en una descarga antigua (otro coche con el mismo
        # modelo+precio en algún momento, misma carpeta). Confirmado: un CUPRA
        # Formentor reservado a 22.900€ tenía fotos de OTRO Formentor (negro en
        # vez de blanco) guardadas así desde hacía días. Por eso, si hay URL de
        # DWA, se verifica SIEMPRE la portada contra la foto real de DWA antes
        # de confiar en la carpeta local, en vez de solo cuando falta.
        portada_dwa = obtener_portada_dwa_bytes(coche.get("url", "")) if coche.get("url") else None

        if fotos_src and portada_dwa and hashlib.sha256(fotos_src[0].read_bytes()).digest() != hashlib.sha256(portada_dwa).digest():
            # La carpeta local no es confiable (portada no coincide — puede
            # estar contaminada, o simplemente desactualizada/desordenada).
            # En vez de descartarla y quedarnos con 1 sola foto, se trae la
            # galería completa directo de DWA por la URL del anuncio (misma
            # identidad segura que la portada, x01.jpg, x02.jpg...).
            for _viejo in dest.glob("foto_*.jpg"):
                _viejo.unlink()
            galeria_dwa = obtener_galeria_dwa_bytes(coche.get("url", ""))
            if galeria_dwa:
                print(f"  ⚠️  n={n} {coche['modelo']}: la carpeta local NO coincide con la foto real de DWA "
                      f"— descartada, se descarga la galería completa directo de DWA ({len(galeria_dwa)} fotos)")
                _guardar_galeria_en_cache(coche, galeria_dwa)
                for i, contenido in enumerate(galeria_dwa, start=1):
                    dst = dest / f"foto_{i:02d}.jpg"
                    dst.write_bytes(contenido)
                    urls.append(f"/web_fotos/{n:02d}/foto_{i:02d}.jpg")
                rutas[n] = urls
                continue
            print(f"  ⚠️  n={n} {coche['modelo']}: la carpeta local NO coincide con la foto real de DWA "
                  f"— descartada, se usa solo la portada verificada")
            fotos_src = []

        if fotos_src:
            # Carpeta local verificada (coincide con DWA, o no hay URL para
            # verificar pero es el mejor dato disponible) — usar la galería completa.
            # La PORTADA debe ser exterior (fondo claro de showroom), pero el
            # resto de la galería se conserva igual aunque incluya interiores:
            # descartarlas dejaba a muchos coches con 1 sola foto publicada,
            # porque DWA suele intercalar interiores entre las primeras 8 fotos.
            # Solo se reordena para que las exteriores vayan primero.
            candidatas = fotos_src[:8]
            exteriores = [f for f in candidatas if _es_foto_exterior(f)]
            interiores = [f for f in candidatas if f not in exteriores]
            ordenadas = exteriores + interiores if exteriores else candidatas
            for i, foto in enumerate(ordenadas, start=1):
                dst = dest / f"foto_{i:02d}.jpg"
                shutil.copy2(foto, dst)
                urls.append(f"/web_fotos/{n:02d}/foto_{i:02d}.jpg")
        elif portada_dwa:
            # Sin carpeta local válida (coche nuevo o carpeta no encontrada),
            # pero DWA sigue publicando el anuncio (identidad segura: por
            # URL, no por "n") — coches reservados incluidos, mientras el
            # anuncio siga activo. Se trae la galería completa, no solo la
            # portada, para no publicar el coche con 1 sola foto.
            galeria_dwa = obtener_galeria_dwa_bytes(coche.get("url", ""))
            if not galeria_dwa:
                galeria_dwa = [portada_dwa]
            _guardar_galeria_en_cache(coche, galeria_dwa)
            for i, contenido in enumerate(galeria_dwa, start=1):
                (dest / f"foto_{i:02d}.jpg").write_bytes(contenido)
                urls.append(f"/web_fotos/{n:02d}/foto_{i:02d}.jpg")
            print(f"  📸 n={n} {coche['modelo']}: galería verificada de DWA ({len(galeria_dwa)} fotos)")
        else:
            for _viejo in dest.glob("foto_*.jpg"):
                _viejo.unlink()
            print(f"  ⛔ n={n} {coche['modelo']}: sin ninguna foto verificable — no se publica")
        rutas[n] = urls
    return rutas

# ── Generar HTML ─────────────────────────────────────────────────────────────

import re as _re

HISTORIAL_PRECIOS = BASE_DIR / "historial_precios.json"

@functools.lru_cache(maxsize=None)
def _sin_acentos(t) -> str:
    """Minúsculas y sin acentos, para que «león» encuentre también «Leon»."""
    return ''.join(c for c in unicodedata.normalize('NFD', str(t or '').lower()) if unicodedata.category(c) != 'Mn')


def asset(nombre: str) -> str:
    """URL de assets/<nombre> con ?v=<hash del contenido>. GitHub Pages y los
    móviles cachean los .css/.js; sin esto, tras cambiar un archivo el
    visitante seguía viendo la versión vieja (pasó con el "🔥 OFERTA")."""
    ruta = BASE_DIR / "assets" / nombre
    v = hashlib.md5(ruta.read_bytes()).hexdigest()[:8] if ruta.exists() else "0"
    return f"/assets/{nombre}?v={v}"

# Identificador de ESTA generación de la web. Se publica en /version.json y va
# dentro del index: si un ordenador se quedó con una portada vieja (pestaña abierta
# días, caché del navegador), el script de abajo lo detecta y recarga solo.
BUILD_ID = datetime.now(ZoneInfo("Europe/Madrid")).strftime("%Y%m%d%H%M%S")

def _hash_foto(ruta_web: str) -> str:
    f = BASE_DIR / ruta_web.lstrip("/")
    try:
        return hashlib.md5(f.read_bytes()).hexdigest()[:8]
    except OSError:
        return ""

def versionar_fotos(texto: str) -> str:
    """Añade ?v=<hash del contenido> a cada /web_fotos/…jpg|png|webp del texto.
    Las carpetas web_fotos/NN se reutilizan: cuando un coche sale, su número lo
    ocupa otro y la MISMA URL pasa a tener OTRA foto; los navegadores (y GitHub
    Pages, 10 min) seguían enseñando la foto vieja → fotos "confundidas".
    Con el hash en la URL, foto distinta = URL distinta."""
    import re
    cache: dict[str, str] = {}
    def _sub(m):
        ruta = m.group(1)
        if ruta not in cache:
            h = _hash_foto(ruta)
            cache[ruta] = f"{ruta}?v={h}" if h else ruta
        return cache[ruta]
    return re.sub(r'(?<![\w/.])(/?web_fotos/[^"\'\s?)<>\\,]+?\.(?:jpe?g|png|webp))(?=["\'\s)<>\\,])', _sub, texto)

SCRIPT_VERSION_WEB = """<script>
// Si este ordenador tiene una portada vieja, se recarga sola (una vez por versión).
(function () {
  var BUILD = "__BUILD__";
  function comprobar() {
    fetch('/version.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j || !j.build || j.build === BUILD) return;
        var k = 'rd_recarga_' + j.build;
        try { if (sessionStorage.getItem(k)) return; sessionStorage.setItem(k, '1'); } catch (e) { return; }
        location.reload();
      })
      .catch(function () {});
  }
  comprobar();
  document.addEventListener('visibilitychange', function () { if (!document.hidden) comprobar(); });
})();
</script>""".replace("__BUILD__", BUILD_ID)

ASSET_ESTILOS     = asset("estilos.css")
ASSET_IDIOMA      = asset("idioma.js")
ASSET_CALCULADORA = asset("calculadora.js")
ASSET_NUEVO_CMP = asset("nuevo_cmp.js")
ASSET_GESTION = asset("gestion.js")
ASSET_ASESOR = asset("asesor.js")
ASSET_PORTADA = asset("portada.js")
ASSET_AVISOS = asset("avisos.js")
ASSET_IMPRIMIR    = asset("imprimir.js")
ASSET_FOLLETO     = asset("folleto.js")   # folleto A4 de todos los coches (solo asesor, portada)
ASSET_LEADS       = asset("leads.js")   # leads del asesor (guardados cifrados)
ASSET_ENVIAR      = asset("enviar.js")   # enviar al cliente por WhatsApp (solo asesores) + vista del enlace
ASSET_REBAJAS     = asset("rebajas.js")
ASSET_COMPARADOR  = asset("comparador.js")
ASSET_CONFIANZA   = asset("confianza.js")
ASSET_MOVIMIENTO  = asset("movimiento.js")   # cabecera compacta + foto tarjeta→ficha (todas las páginas con cabecera)
ASSET_EFECTOS     = asset("efectos.js")      # estilo Aurora: zoom al abrir, arrastrar para volver y dock del asesor
ASSET_PERSONAJE   = asset("personaje.js")    # muñeco de palitos (solo catálogo)
COMPARADOR_JSON   = BASE_DIR / "comparador.json"   # lo escribe main(); lo lee assets/comparador.js

@functools.lru_cache(maxsize=1)
def _cargar_historial_precios() -> dict:
    if not HISTORIAL_PRECIOS.exists():
        return {}
    try:
        return json.loads(HISTORIAL_PRECIOS.read_text(encoding="utf-8"))
    except Exception:
        return {}

DIAS_MOSTRAR_BAJADA = 30

def precio_antes_auto(car: dict, hist: dict) -> int:
    """Precio "Antes" de una bajada REAL de precio, o 0 si no corresponde.

    Regla (art. 20 Ley de Ordenación del Comercio Minorista): el precio
    anterior anunciado es el MÁS BAJO que tuvo el coche en los 30 días
    previos a la bajada. Se muestra durante DIAS_MOSTRAR_BAJADA días desde
    la bajada, y solo si el último cambio de precio fue a la baja.
    `hist` es historial_precios.json: {id_estable: [{fecha, precio}, ...]}
    con un registro por cada cambio de precio."""
    from datetime import date, timedelta
    registros = hist.get(id_estable_coche(car)) or hist.get(car.get("url") or "", [])
    registros = sorted(registros, key=lambda r: r["fecha"])
    if len(registros) < 2:
        return 0
    try:
        precio_actual = int(str(car["precio"]).replace(".", "").replace(",", "").split()[0])
    except Exception:
        return 0
    ultimo, previo = registros[-1], registros[-2]
    if ultimo["precio"] != precio_actual or ultimo["precio"] >= previo["precio"]:
        return 0
    f_bajada = date.fromisoformat(ultimo["fecha"])
    if (date.today() - f_bajada).days > DIAS_MOSTRAR_BAJADA:
        return 0
    inicio = (f_bajada - timedelta(days=30)).isoformat()
    # Precios vigentes en los 30 días previos: el que regía al empezar la
    # ventana (último registro anterior a `inicio`) + los cambios dentro.
    antes_ventana = [r for r in registros[:-1] if r["fecha"] < inicio]
    en_ventana = [r["precio"] for r in registros[:-1] if r["fecha"] >= inicio]
    vigentes = ([antes_ventana[-1]["precio"]] if antes_ventana else []) + en_ventana
    minimo = min(vigentes) if vigentes else 0
    return minimo if minimo > precio_actual else 0

def extract_vr_eur(ejemplo: str) -> float:
    """Extrae el valor residual (cuota final) en EUR del texto verbatim de DWA."""
    if not ejemplo:
        return 0.0
    m = _re.search(r'cuota final en el mes \d+ de ([0-9.,]+)', ejemplo, _re.I)
    if m:
        try:
            return round(float(m.group(1).replace('.', '').replace(',', '.')), 2)
        except Exception:
            pass
    return 0.0

def extract_seguro_eur(ejemplo: str, precio: int) -> float:
    """Extrae el Seguro de Protección Plus en EUR del texto verbatim de DWA.
    Fórmula: importe_total_financiado - precio - comision_apertura.
    Fallback: 6,15% del precio (valor real verificado en todos los coches DWA)."""
    fallback = round(precio * 0.0615, 2)
    if not ejemplo:
        return fallback
    comision_m = _re.search(r'Comisi[oó]n de apertura financiada[:\s]+([0-9.,]+)', ejemplo)
    importe_m  = _re.search(r'Importe total financiado[:\s]+([0-9.,]+)', ejemplo)
    if comision_m and importe_m:
        try:
            comision = float(comision_m.group(1).replace('.', '').replace(',', '.'))
            importe  = float(importe_m.group(1).replace('.', '').replace(',', '.'))
            val = round(importe - precio - comision, 2)
            if 0 < val < precio * 0.15:   # sanity check: entre 0 y 15% del precio
                return val
        except Exception:
            pass
    return fallback

def etiqueta_dgt(combustible: str) -> str:
    """Etiqueta medioambiental DGT según combustible (coches modernos DWA).
    - CERO: Eléctrico + e-Hybrid PHEV (los que llevan pegatina 0 en el coche)
    - ECO:  Mild Hybrid
    - C:    Gasolina / Diésel Euro 6
    """
    c = combustible.lower()
    if "eléctrico" in c or "electrico" in c:
        return "CERO"
    elif "mild" in c:
        return "ECO"   # Mild Hybrid → ECO
    elif "híbrido" in c or "hibrido" in c:
        return "CERO"  # e-Hybrid PHEV → etiqueta 0 (igual que eléctrico)
    else:
        return "C"   # Gasolina / Diésel modernos Euro 6 en DWA

def _cuota_display(c: dict) -> float:
    """Devuelve la cuota a mostrar con 2 decimales: primero la de DWA, si no la calculada."""
    dwa = c.get("financiacion", {}).get("cuota")
    if dwa:
        try:
            return round(float(str(dwa).replace(",", ".")), 2)
        except Exception:
            pass
    return calcular_cuota(c["precio"])

def calcular_cuota(precio) -> float:
    """Cuota mensual estimada — TIN 7,5%, 48 meses, sin entrada (VW Financial Services)."""
    try:
        p = int(str(precio).replace(".", "").replace(",", "").split()[0])
    except Exception:
        return 0.0
    TIN, MESES = 0.075, 48
    r = TIN / 12
    return round(p * r * (1 + r) ** MESES / ((1 + r) ** MESES - 1), 2)

import re as _re_slug

def slug_coche(modelo: str) -> str:
    s = modelo.lower()
    for a, b in [('á','a'),('é','e'),('í','i'),('ó','o'),('ú','u'),('ñ','n')]:
        s = s.replace(a, b)
    s = _re_slug.sub(r'[^a-z0-9]+', '-', s).strip('-')
    return s

DOMINIO_BASE = "https://automovilesruedaocasion.com"

CALCULADORA_CSS = '''/* Puente de variables: la calculadora (portada de generar_web.py) usa nombres
   de variable "cortos" (--surface, --text, --red, ...) definidos originalmente
   en el <style> del index.html antiguo. Este archivo solo carga assets/estilos.css,
   que expone las mismas variables con prefijo --rd-. Este bloque las alía para
   que el CSS pegado abajo (verbatim) resuelva a la misma paleta sin modificar
   ni una línea de ese CSS. */
:root {
  --surface: var(--rd-surface);
  --surface2: var(--rd-bg);
  --border: var(--rd-border);
  --text: var(--rd-ink);
  --muted: var(--rd-muted);
  --red: var(--rd-red);
  --red-dark: var(--rd-red-dark);
  --green: var(--rd-green);
}

  /* ── Calculadora de Financiación v2 (full port) ── */
  .modal-financiacion {
    background: #0d1120;
    border-top: 2px solid rgba(200,35,43,0.3);
    color: #f0f4ff;
    overflow: hidden;
  }
  /* Car info bar */
  .cv2-car-bar {
    padding: 14px 20px 12px;
    border-bottom: 1px solid rgba(255,255,255,0.07);
    display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px;
  }
  .cv2-car-modelo { font-weight: 700; font-size: 14px; color: #fff; line-height: 1.25; }
  .cv2-car-precio { font-size: 14px; font-weight: 800; color: #C8232B; font-variant-numeric: tabular-nums; }
  .cv2-cat-badge {
    display: inline-block; font-size: 10px; font-weight: 700;
    letter-spacing: 1px; padding: 3px 9px; border: 1px solid;
    vertical-align: middle;
  }
  .cv2-cat-badge.vs { color:#22C55E; border-color:#22C55E; background:rgba(34,197,94,.1); }
  .cv2-cat-badge.vo { color:#F59E0B; border-color:#F59E0B; background:rgba(245,158,11,.1); }
  .cv2-cat-badge.vu { color:rgba(240,244,255,.45); border-color:rgba(255,255,255,.2); background:rgba(255,255,255,.05); }
  /* Panel (inputs area) */
  .cv2-panel { padding: 16px 20px; border-bottom: 1px solid rgba(255,255,255,0.06); }
  /* Section label */
  .cv2-slbl {
    font-size: 10px; font-weight: 700; letter-spacing: 2.5px;
    text-transform: uppercase; color: #C8232B; margin-bottom: 10px;
    display: flex; align-items: center; gap: 8px;
  }
  .cv2-slbl::after { content:''; flex:1; height:1px; background:rgba(200,35,43,.2); }
  /* Mode tabs LINEAL / FLEX */
  .cv2-mode-tabs {
    display: grid; grid-template-columns: 1fr 1fr;
    border: 1px solid rgba(255,255,255,0.1); margin-bottom: 8px;
  }
  .cv2-mode-tab {
    background: transparent; border: none; cursor: pointer;
    padding: 10px 8px; font-family: inherit;
    font-size: 13px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase;
    color: rgba(240,244,255,0.4); transition: all 0.15s; position: relative;
  }
  .cv2-mode-tab.active { background:rgba(200,35,43,.12); color:#C8232B; }
  .cv2-mode-tab.active::after {
    content:''; position:absolute; bottom:0; left:10%; right:10%; height:2px; background:#C8232B;
  }
  .cv2-mode-tab:hover:not(.active):not(:disabled) { color:#fff; background:rgba(255,255,255,.04); }
  .cv2-mode-tab:disabled { opacity:.3; cursor:not-allowed; }
  .cv2-flex-note { display:none; font-size:11px; color:#F59E0B; margin-bottom:8px; }
  .cv2-flex-note.visible { display:block; }
  /* Campaign pills */
  .cv2-camp-pills { display:flex; gap:6px; }
  .cv2-camp-pill {
    flex:1; text-align:center;
    background:transparent; border:1px solid rgba(255,255,255,.1);
    color:rgba(240,244,255,.45); cursor:pointer;
    font-family:inherit; font-size:12px; font-weight:700;
    padding:8px 10px; letter-spacing:.3px; transition:all .15s;
  }
  .cv2-camp-pill.active { background:rgba(34,197,94,.1); border-color:#22C55E; color:#22C55E; }
  .cv2-camp-pill:hover:not(.active):not(:disabled) { border-color:rgba(255,255,255,.25); color:#fff; }
  .cv2-camp-pill:disabled { opacity:.3; cursor:not-allowed; pointer-events:none; }
  .cv2-camp-auto {
    font-size:12px; color:rgba(240,244,255,.45);
    padding:8px 12px; border:1px solid rgba(255,255,255,.1); font-family:inherit;
  }
  /* TIN block */
  .cv2-tin-block {
    display:flex; align-items:center; gap:12px;
    border:1px solid rgba(255,255,255,.1); padding:10px 14px;
    background:rgba(34,197,94,.04); margin-bottom:4px;
  }
  .cv2-tin-val { font-size:24px; font-weight:800; color:#22C55E; line-height:1; font-variant-numeric:tabular-nums; }
  .cv2-tin-sfx { font-size:13px; color:rgba(240,244,255,.35); }
  .cv2-tin-lbl { flex:1; font-size:11px; color:rgba(240,244,255,.4); line-height:1.4; }
  .cv2-tin-link {
    background:none; border:none; cursor:pointer; font-family:inherit;
    font-size:11px; color:rgba(240,244,255,.28); text-decoration:underline; padding:0;
  }
  .cv2-tin-link:hover { color:#fff; }
  .cv2-tin-manual {
    display:none; border:1px solid #C8232B; padding:10px 14px;
    align-items:center; gap:8px; margin-bottom:4px;
  }
  .cv2-tin-manual.visible { display:flex; }
  .cv2-tin-manual input {
    background:transparent; border:none; outline:none;
    font-family:inherit; font-size:20px; font-weight:700;
    color:#fff; width:6ch; text-align:right; -moz-appearance:textfield;
  }
  .cv2-tin-manual input::-webkit-outer-spin-button,
  .cv2-tin-manual input::-webkit-inner-spin-button { -webkit-appearance:none; }
  .cv2-tin-restore {
    background:none; border:none; cursor:pointer; font-family:inherit;
    font-size:11px; color:#F59E0B; text-decoration:underline; padding:0; display:none;
  }
  /* Field label */
  .cv2-flbl {
    font-size:11px; font-weight:600; letter-spacing:1.5px; text-transform:uppercase;
    color:rgba(240,244,255,.35); margin-bottom:8px;
    display:flex; justify-content:space-between; align-items:center;
  }
  .cv2-flbl span { font-size:13px; font-weight:700; color:#fff; letter-spacing:0; text-transform:none; }
  /* Pills (plazo & km) */
  .cv2-pills { display:flex; gap:5px; flex-wrap:wrap; }
  .cv2-pill {
    background:transparent; border:1px solid rgba(255,255,255,.1);
    color:rgba(240,244,255,.45); cursor:pointer;
    font-family:inherit; font-size:12px; font-weight:700;
    padding:6px 10px; transition:all .15s;
    flex:1; min-width:0; text-align:center;
  }
  .cv2-pill.active { background:#C8232B; border-color:#C8232B; color:#fff; }
  .cv2-pill:hover:not(.active):not(:disabled) { border-color:rgba(255,255,255,.3); color:#fff; }
  .cv2-pill:disabled { opacity:.25; cursor:not-allowed; pointer-events:none; }
  .cv2-pill-yr { display:block; font-size:9px; font-weight:500; letter-spacing:0; text-transform:none; opacity:.55; margin-top:2px; }
  /* Slider */
  .cv2-slider-row {
    display:flex; justify-content:space-between;
    font-size:11px; color:rgba(240,244,255,.3); margin-top:6px;
  }
  input[type=range].cv2-slider {
    -webkit-appearance:none; appearance:none;
    width:100%; height:4px; outline:none; cursor:pointer; border-radius:0;
    background:linear-gradient(90deg, #C8232B var(--pct,0%), rgba(255,255,255,.1) var(--pct,0%));
  }
  input[type=range].cv2-slider::-webkit-slider-thumb {
    -webkit-appearance:none;
    width:18px; height:18px; background:#C8232B;
    clip-path:polygon(50% 0%,100% 50%,50% 100%,0% 50%);
    cursor:pointer; border:none; transition:transform .1s;
  }
  input[type=range].cv2-slider::-webkit-slider-thumb:hover { transform:scale(1.3); }
  input[type=range].cv2-slider::-moz-range-thumb {
    width:18px; height:18px; background:#C8232B; border:none; border-radius:0; cursor:pointer;
  }
  /* Maintenance */
  .cv2-mant-badge {
    display:none; font-size:12px; font-weight:700; color:#22C55E;
    padding:6px 10px; border:1px solid rgba(34,197,94,.3);
    background:rgba(34,197,94,.08); letter-spacing:.3px; margin-bottom:8px;
  }
  .cv2-mant-badge.visible { display:block; }
  .cv2-mant-info {
    display:none; font-size:11px; color:rgba(240,244,255,.4);
    margin-top:8px; line-height:1.6;
    border-left:2px solid rgba(255,255,255,.1); padding-left:10px;
  }
  .cv2-mant-info.visible { display:block; }
  .cv2-mant-unavail {
    display:none; font-size:11px; color:rgba(240,244,255,.3); margin-top:6px;
  }
  .cv2-mant-unavail.visible { display:block; }
  /* Info chips row */
  .cv2-info-chips {
    padding:8px 20px; border-bottom:1px solid rgba(255,255,255,.06);
    display:flex; gap:6px; flex-wrap:wrap; align-items:center;
  }
  .cv2-chip {
    font-size:11px; font-weight:600; letter-spacing:.5px;
    padding:3px 9px; border:1px solid rgba(255,255,255,.12); color:rgba(240,244,255,.45);
  }
  .cv2-chip.green { color:#22C55E; border-color:rgba(34,197,94,.35); background:rgba(34,197,94,.08); }
  .cv2-chip.amber { color:#F59E0B; border-color:rgba(245,158,11,.35); background:rgba(245,158,11,.08); }
  .cv2-chip.red   { color:#C8232B; border-color:rgba(200,35,43,.35);  background:rgba(200,35,43,.08); }
  /* Credit warning */
  .cv2-credit-warn {
    display:none; margin:0 20px 8px; padding:10px 14px;
    background:rgba(245,158,11,.08); border:1px solid rgba(245,158,11,.3);
    font-size:12px; color:#F59E0B; line-height:1.5;
  }
  .cv2-credit-warn.visible { display:block; }
  /* Arona BB/REMA toggle */
  .cv2-arona-wrap { display:none; margin-top:10px; }
  .cv2-arona-wrap.visible { display:flex; align-items:center; gap:8px; }
  .cv2-arona-btn {
    display:inline-flex; align-items:center; gap:5px;
    padding:5px 10px; border-radius:4px; border:1px dashed rgba(34,197,94,.35);
    background:rgba(34,197,94,.05); color:rgba(240,244,255,.45);
    font-size:11px; font-weight:600; letter-spacing:.4px; cursor:pointer; transition:all .15s;
  }
  .cv2-arona-btn:hover { border-color:rgba(34,197,94,.6); color:rgba(240,244,255,.8); }
  .cv2-arona-btn.active { border-style:solid; border-color:#22C55E; background:rgba(34,197,94,.12); color:#22C55E; }
  .cv2-arona-lbl { font-size:10px; color:rgba(240,244,255,.28); }
  /* Tarjetas de campañas (modo asesor) */
  .cv2-camps { display:flex; flex-direction:column; gap:6px; }
  .cv2-cc {
    display:block; width:100%; text-align:left; font:inherit; cursor:pointer;
    padding:8px 10px; border-radius:6px; border:1px solid rgba(255,255,255,.1);
    background:rgba(255,255,255,.02); color:rgba(240,244,255,.75); transition:all .15s;
  }
  .cv2-cc:hover { border-color:rgba(255,255,255,.25); }
  .cv2-cc.fija { cursor:default; }
  .cv2-cc.active { border-color:#22C55E; background:rgba(34,197,94,.08); }
  .cv2-cc-top { display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:3px; }
  .cv2-cc-nom { font-size:12px; font-weight:700; letter-spacing:.3px; color:#fff; }
  .cv2-cc.active .cv2-cc-nom { color:#22C55E; }
  .cv2-cc-nota2 { font-size:10px; color:#F59E0B; }
  .cv2-cc.nollega { opacity:.45; }
  .cv2-cc-nota3 { font-size:10px; color:#F87171; }
  .cv2-cc-cod, .cv2-cc-cod2 {
    font-family:ui-monospace,Menlo,Consolas,monospace; font-weight:700; color:#F59E0B; letter-spacing:.5px;
  }
  .cv2-cc-cod { margin-left:auto; font-size:12px; }
  .cv2-cc-txt { font-size:11px; line-height:1.5; color:rgba(240,244,255,.55); margin-top:2px; }
  .cv2-cc-mini { font-size:11px; color:rgba(240,244,255,.6); }
  .cv2-cc { padding:7px 10px; }
  .cv2-cc .cv2-cc-top { margin-bottom:0; }
  .cv2-cc-txt b { color:rgba(240,244,255,.85); font-weight:600; }
  .cv2-cc-nota { font-size:10px; color:rgba(240,244,255,.35); margin-top:2px; }
  /* Clave VWFS de la operación (junto a la cuota) */
  .cv2-codigo {
    display:inline-flex; align-items:center; gap:8px; margin-top:10px; padding:5px 8px 5px 12px;
    border:1px solid rgba(245,158,11,.35); background:rgba(245,158,11,.08); border-radius:6px;
  }
  .cv2-codigo-lbl { font-size:10px; letter-spacing:1.5px; text-transform:uppercase; color:rgba(240,244,255,.5); }
  .cv2-codigo-val { font-family:ui-monospace,Menlo,Consolas,monospace; font-size:16px; font-weight:800; color:#F59E0B; letter-spacing:1px; }
  .cv2-codigo-btn {
    font:inherit; font-size:13px; font-weight:700; padding:6px 14px; border-radius:6px; cursor:pointer;
    border:1px solid #F59E0B; background:#F59E0B; color:#1a1305; min-width:120px;
  }
  .cv2-codigo-btn.copiado { background:#22C55E; border-color:#22C55E; color:#fff; }
  .cv2-codigo-val { cursor:pointer; }
  .cv2-chip-cod { display:inline-block; font-family:ui-monospace,Menlo,Consolas,monospace; font-size:12px; font-weight:800; color:#F59E0B; border:1px solid rgba(245,158,11,.55); border-radius:5px; padding:2px 7px; margin-right:4px; cursor:pointer; }
  .cv2-chip-cod:hover { background:rgba(245,158,11,.18); }
  .cv2-chip-cod.copiado { background:#22C55E; border-color:#22C55E; color:#fff; }
  /* Comparativa con bancos */
  .cv2-comp { margin:0 20px; padding:12px 0 14px; border-bottom:1px solid rgba(255,255,255,.06); }
  .cv2-comp-tit { font-size:10px; font-weight:600; letter-spacing:1.5px; text-transform:uppercase; color:rgba(240,244,255,.45); margin-bottom:8px; }
  .cv2-comp-row {
    display:grid; grid-template-columns:1.6fr .9fr 1fr 1.5fr; gap:8px; align-items:center;
    padding:6px 8px; border-radius:5px; font-size:12px; color:rgba(240,244,255,.75);
    font-variant-numeric:tabular-nums;
  }
  .cv2-comp-row span:not(:first-child) { text-align:right; }
  .cv2-comp-head { font-size:10px; color:rgba(240,244,255,.35); padding-top:0; padding-bottom:2px; }
  .cv2-comp-row.mejor { background:rgba(34,197,94,.1); border:1px solid rgba(34,197,94,.45); color:#fff; }
  .cv2-comp-row.no { opacity:.5; }
  .cv2-comp-row .cv2-comp-na { grid-column:2 / -1; font-size:11px; }
  .cv2-comp-best { margin-top:8px; font-size:12px; color:#22C55E; }
  .cv2-comp-nota { margin-top:4px; font-size:10px; color:rgba(240,244,255,.3); }
  @media (max-width:560px) {
    .cv2-comp-row { grid-template-columns:1fr 1fr; }
    .cv2-comp-row span:first-child { grid-column:1 / -1; font-weight:600; }
    .cv2-comp-head { display:none; }
  }
  /* Herramientas internas plegables */
  .cv2-int-bar {
    display:block; width:100%; text-align:left; font:inherit; cursor:pointer;
    padding:6px 10px; border-radius:5px; border:1px dashed rgba(245,158,11,.35);
    background:rgba(245,158,11,.05); color:#F59E0B; font-size:11px; font-weight:600; letter-spacing:.4px;
  }
  .cv2-comp-box { margin:0 20px; padding:12px 0 14px; border-bottom:1px solid rgba(255,255,255,.06); }
  /* Zona del asesor: fondo ámbar suave para distinguirla de la calculadora del cliente */
  .cv2-zona {
    margin-top:8px; padding:10px; border-radius:8px;
    background:rgba(245,158,11,.06); border:1px dashed rgba(245,158,11,.35);
  }
  .cv2-zona-tit { font-size:10px; font-weight:700; letter-spacing:1.5px; text-transform:uppercase; color:#F59E0B; margin-bottom:8px; }
  /* Cada herramienta en su recuadro */
  .cv2-caja {
    display:block; padding:10px 12px; border-radius:6px; background:#0b1120;
    border:1px solid rgba(255,255,255,.12);
  }
  .cv2-caja + .cv2-caja { margin-top:8px; }
  .cv2-caja > summary { cursor:pointer; list-style:none; display:flex; flex-wrap:wrap; align-items:baseline; gap:4px 10px; }
  .cv2-caja > summary::-webkit-details-marker { display:none; }
  .cv2-caja > summary::before { content:'▸'; color:#F59E0B; font-size:11px; }
  .cv2-caja[open] > summary::before { content:'▾'; }
  .cv2-caja[open] > summary { margin-bottom:8px; }
  .cv2-caja-tit { font-size:11px; font-weight:700; letter-spacing:1.2px; text-transform:uppercase; color:#F59E0B; }
  .cv2-caja-sub { font-weight:500; letter-spacing:.3px; text-transform:none; color:rgba(240,244,255,.45); margin-left:6px; }
  .cv2-caja-res { font-size:11.5px; color:rgba(240,244,255,.6); }
  .cv2-caja-res > span { color:rgba(240,244,255,.4); }
  .cv2-i { display:inline-block; margin-left:4px; color:rgba(240,244,255,.4); cursor:help; font-weight:400; text-transform:none; }
  .cv2-comp-titular { margin-top:6px; font-size:13px; line-height:1.5; color:rgba(240,244,255,.85); }
  .cv2-comp-otras { display:block; font-size:11.5px; color:rgba(240,244,255,.55); }
  .cv2-comp-otras b { color:#F87171; font-weight:600; }
  .cv2-det-mini { margin-top:6px; }
  .cv2-det-mini > summary { cursor:pointer; font-size:11px; color:rgba(240,244,255,.45); margin-bottom:4px; }
  .cv2-int-off-lbl { display:none; }
  html.cv2-int-off .cv2-interno { display:none !important; }
  html.cv2-int-off .cv2-int-on { display:none; }
  html.cv2-int-off .cv2-int-off-lbl { display:inline; }
  html.cv2-int-off .cv2-int-bar { opacity:.35; border-color:rgba(255,255,255,.1); color:rgba(240,244,255,.6); background:transparent; }
  /* Mapa de conveniencia */
  .cv2-mapa-leyenda { display:flex; gap:12px; font-size:11px; color:rgba(240,244,255,.6); margin-bottom:6px; }
  .cv2-mapa-leyenda i { display:inline-block; width:10px; height:10px; border-radius:2px; margin-right:4px; vertical-align:-1px; }
  .cv2-mapa-frase { font-size:11.5px; line-height:1.55; color:rgba(240,244,255,.7); }
  .cv2-mapa-frase > span { color:rgba(240,244,255,.45); }
  .cv2-mapa-wrap { overflow-x:auto; margin-top:8px; }
  .cv2-mapa-tbl { border-collapse:separate; border-spacing:2px; width:100%; font-size:10.5px; font-variant-numeric:tabular-nums; }
  .cv2-mapa-tbl th { font-weight:600; color:rgba(240,244,255,.45); padding:3px 4px; white-space:nowrap; }
  .cv2-mapa-tbl td {
    color:#fff; text-align:center; padding:4px 3px; border-radius:3px; cursor:pointer; line-height:1.25;
    white-space:nowrap; border:2px solid transparent;
  }
  .cv2-mapa-tbl td b, .cv2-mapa-tbl td span, .cv2-mapa-tbl td small { display:block; }
  .cv2-mapa-tbl td small { opacity:.75; font-size:9.5px; }
  .cv2-mapa-tbl td.act { border-color:#fff; box-shadow:0 0 0 1px #000 inset; }
  /* Modo automático de campaña */
  .cv2-auto { display:block; width:100%; text-align:left; font:inherit; font-size:11px; line-height:1.45;
    padding:7px 10px; border-radius:6px; margin-bottom:2px; }
  .cv2-auto.on { border:1px solid rgba(34,197,94,.35); background:rgba(34,197,94,.06); color:rgba(240,244,255,.7); }
  .cv2-auto.on b { color:#22C55E; }
  .cv2-auto.off { border:1px solid rgba(245,158,11,.4); background:rgba(245,158,11,.06); color:rgba(240,244,255,.7); cursor:pointer; }
  .cv2-auto.off b { color:#22C55E; }
  /* Buscar por cuota */
  .cv2-inv-form { display:flex; flex-wrap:wrap; gap:10px 18px; margin-bottom:8px; font-size:12px; color:rgba(240,244,255,.65); }
  .cv2-inv-form input {
    width:90px; margin:0 4px; padding:5px 7px; border-radius:4px; font:inherit; font-weight:700;
    border:1px solid rgba(255,255,255,.18); background:rgba(255,255,255,.05); color:#fff;
  }
  .cv2-inv-reco { font-size:12px; color:#22C55E; margin-bottom:6px; line-height:1.5; }
  .cv2-inv-reco b { color:#fff; }
  .cv2-inv-aviso { font-size:12px; color:#F59E0B; margin-bottom:6px; line-height:1.5; }
  .cv2-inv-fila { cursor:pointer; }
  .cv2-inv-fila.no { cursor:default; }
  .cv2-inv-fila.cerca { border:1px solid rgba(245,158,11,.5); }
  .cv2-inv-ok { color:#22C55E; }
  .cv2-inv-ko { color:#F87171; }
  .cv2-mapa-tbl td.solo-banco { opacity:.4; cursor:default; }
  .cv2-mapa-tbl td.na { background:rgba(255,255,255,.04); color:rgba(240,244,255,.3); cursor:default; }
  @media print { .cv2-codigo, .cv2-camps, .cv2-comp, .cv2-interno, .cv2-int-bar, .cv2-comp-box { display:none !important; } }
  /* Cuota hero */
  .cv2-cuota-hero {
    padding:24px 20px 16px; text-align:center;
    background:linear-gradient(180deg,rgba(200,35,43,.07) 0%,transparent 100%);
    border-bottom:1px solid rgba(255,255,255,.06);
  }
  .cv2-cuota-lbl {
    font-size:10px; font-weight:600; letter-spacing:2.5px; text-transform:uppercase;
    color:rgba(240,244,255,.4); margin-bottom:8px;
  }
  .cv2-cuota-val {
    font-weight:800; font-size:clamp(36px,8vw,52px);
    color:#C8232B; line-height:1; letter-spacing:-1px;
    font-variant-numeric:tabular-nums; transition:opacity .15s;
  }
  .cv2-cuota-unit { font-size:17px; font-weight:400; color:rgba(240,244,255,.4); margin-left:4px; }
  .cv2-cuota-final {
    display:none; margin:10px auto 0; padding:7px 16px;
    background:rgba(245,158,11,.08); border:1px solid rgba(245,158,11,.2);
    max-width:260px; justify-content:space-between; align-items:center; gap:12px;
  }
  .cv2-cuota-final.visible { display:flex; }
  .cv2-cf-lbl { font-size:11px; color:#F59E0B; letter-spacing:.8px; }
  .cv2-cf-val { font-size:14px; font-weight:700; color:#F59E0B; font-variant-numeric:tabular-nums; }
  /* Breakdown */
  .cv2-breakdown { padding:0 20px 4px; }
  .cv2-br-row {
    display:flex; justify-content:space-between; align-items:center;
    padding:9px 0; border-bottom:1px solid rgba(255,255,255,.04); font-size:13px;
  }
  .cv2-br-row:last-child { border-bottom:none; }
  .cv2-br-lbl { color:rgba(240,244,255,.4); font-size:12px; }
  .cv2-br-val { font-weight:600; font-size:13px; color:rgba(240,244,255,.9); font-variant-numeric:tabular-nums; }
  .cv2-br-row.hidden { display:none; }
  .cv2-br-row.bonif .cv2-br-val { color:#22C55E; }
  .cv2-br-row.mant  .cv2-br-val { color:#F59E0B; }
  .cv2-br-row.total {
    background:rgba(200,35,43,.07); margin:6px -20px 0; padding:11px 20px; border-bottom:none;
  }
  .cv2-br-row.total .cv2-br-lbl { color:#fff; font-weight:700; }
  .cv2-br-row.total .cv2-br-val { font-size:15px; font-weight:700; }
  /* CTA */
  .cv2-cta { padding:16px 20px 20px; border-top:1px solid rgba(255,255,255,.07); display:flex; flex-direction:column; gap:10px; }
  .cv2-btn-wa {
    display:flex; align-items:center; justify-content:center; gap:9px;
    width:100%; padding:13px 16px; background:#25D366; color:#fff;
    font-family:inherit; font-size:13px; font-weight:700;
    letter-spacing:.5px; text-transform:uppercase;
    text-decoration:none; border:none; cursor:pointer;
    transition:background .2s, transform .12s;
  }
  .cv2-btn-wa:hover { background:#1ebe57; transform:translateY(-1px); }
  .cv2-legal { font-size:10px; color:rgba(240,244,255,.22); line-height:1.6; }

  .btn-dwa {
    background: none; border: 1px solid var(--border); color: var(--muted);
    font-family: inherit; font-size: 11px; font-weight: 600;
    padding: 6px 11px; border-radius: 7px; cursor: pointer;
    text-decoration: none; display: inline-flex; align-items: center; gap: 3px;
    transition: all 0.15s; white-space: nowrap;
  }
  .btn-dwa:hover { border-color: var(--red); color: var(--red); }
  .btn-mf { border-color: #E87722 !important; color: #E87722 !important; }
  .btn-mf:hover { border-color: #c45e0e !important; color: #c45e0e !important; }

  /* ── Modal ── */
  .modal-gallery { position: relative; aspect-ratio: 16/9; background: var(--surface2); overflow: hidden; }
  .gallery-slides { display: flex; transition: transform 0.35s cubic-bezier(0.4,0,0.2,1); height: 100%; }
  .gallery-slide  { min-width: 100%; height: 100%; }
  .gallery-slide img { width: 100%; height: 100%; object-fit: cover; }
  .gallery-btn {
    position: absolute; top: 50%; transform: translateY(-50%);
    background: rgba(255,255,255,0.85); border: none; color: var(--text);
    font-size: 20px; width: 38px; height: 38px; border-radius: 50%;
    cursor: pointer; display: grid; place-items: center;
    transition: background 0.15s; z-index: 2;
    box-shadow: 0 2px 8px rgba(0,0,0,0.15);
  }
  .gallery-btn:hover { background: var(--red); color: #fff; }
  .gallery-btn.prev { left: 12px; }
  .gallery-btn.next { right: 12px; }
  .gallery-dots {
    position: absolute; bottom: 12px; left: 50%; transform: translateX(-50%);
    display: flex; gap: 6px;
  }
  .gallery-dot {
    width: 7px; height: 7px; border-radius: 50%;
    background: rgba(255,255,255,0.5); cursor: pointer;
    transition: background 0.15s, transform 0.15s;
  }
  .gallery-dot.active { background: #fff; transform: scale(1.3); }

  .equip-section h3 {
    font-size: 13px; font-weight: 700; text-transform: uppercase;
    letter-spacing: 0.5px; color: var(--muted); margin-bottom: 10px;
  }
  .equip-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 6px; }
  .equip-item { display: flex; align-items: flex-start; gap: 7px; font-size: 12px; color: #4a5568; line-height: 1.4; }
  .equip-check { color: var(--green); font-size: 13px; flex-shrink: 0; margin-top: 1px; }

  /* ── Entrada: input numérico manual junto al slider (VWFS + BBVA) ── */
  .cv2-entrada-wrap, .bbva-entrada-wrap { display: inline-flex; align-items: baseline; gap: 3px; }
  .cv2-entrada-input, .bbva-entrada-input {
    background: transparent; border: none; border-bottom: 1px dashed rgba(255,255,255,.25);
    outline: none; font-family: inherit; font-size: 13px; font-weight: 700;
    color: #fff; width: 6ch; text-align: right; -moz-appearance: textfield; padding: 0 0 1px;
  }
  .cv2-entrada-input:focus { border-bottom-color: #C8232B; }
  .bbva-entrada-input:focus { border-bottom-color: #1479C9; }
  .cv2-entrada-input::-webkit-outer-spin-button, .cv2-entrada-input::-webkit-inner-spin-button,
  .bbva-entrada-input::-webkit-outer-spin-button, .bbva-entrada-input::-webkit-inner-spin-button { -webkit-appearance: none; }

  /* ── Selector de financiera (VWFS / BBVA) — dos botones grandes ── */
  .financiera-tabs { display: flex; gap: 10px; margin-bottom: 12px; }
  .financiera-tab {
    flex: 1; background: #0d1120; border: 2px solid rgba(255,255,255,0.1);
    color: rgba(240,244,255,.45); cursor: pointer;
    font-family: inherit; font-size: 19px; font-weight: 800;
    letter-spacing: 1.5px; text-transform: uppercase;
    padding: 18px 12px; text-align: center; transition: all 0.15s;
  }
  .financiera-tab:hover:not(.active) { border-color: rgba(255,255,255,.25); color: #fff; }
  .financiera-tab .fin-sub {
    display: block; font-size: 11px; font-weight: 500; letter-spacing: 0.5px;
    text-transform: none; color: rgba(240,244,255,.3); margin-top: 5px;
  }
  #fin-vwfs.active { background: rgba(200,35,43,.14); border-color: #C8232B; color: #C8232B; }
  #fin-bbva.active { background: rgba(20,121,201,.14); border-color: #1479C9; color: #1479C9; }
  #fin-caixa.active { background: rgba(0,159,227,.14); border-color: #009FE3; color: #009FE3; }
  .caixa-panel { border-top-color: rgba(0,159,227,0.55); }
  @media (max-width: 480px) {
    .financiera-tabs { gap: 6px; }
    .financiera-tab { font-size: 15px; letter-spacing: 1px; padding: 14px 6px; }
  }

  /* ── Panel BBVA (Préstamo Vehículo — TIN 5,75% fijo) ── */
  .bbva-panel { background: #0d1120; border-top: 2px solid rgba(20,121,201,0.5); color: #f0f4ff; overflow: hidden; }
  .bbva-bar {
    padding: 14px 20px 12px; border-bottom: 1px solid rgba(255,255,255,0.07);
    display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px;
  }
  .bbva-bar-title { font-weight: 700; font-size: 14px; color: #fff; }
  .bbva-bar-sub { font-size: 11px; color: rgba(240,244,255,.4); margin-top: 3px; }
  .bbva-tin-pill {
    font-family: inherit; font-size: 18px; font-weight: 800; color: #1479C9;
    background: rgba(20,121,201,.1); border: 1px solid rgba(20,121,201,.35); padding: 6px 12px;
  }
  .bbva-tin-pill span { font-size: 11px; font-weight: 400; color: rgba(240,244,255,.4); margin-left: 3px; }
  .bbva-body { padding: 16px 20px; border-bottom: 1px solid rgba(255,255,255,0.06); }
  .bbva-flbl {
    font-size: 11px; font-weight: 600; letter-spacing: 1.5px; text-transform: uppercase;
    color: rgba(240,244,255,.35); margin-bottom: 8px;
    display: flex; justify-content: space-between; align-items: center;
  }
  .bbva-flbl span { font-size: 13px; font-weight: 700; color: #fff; letter-spacing: 0; text-transform: none; }
  .bbva-pills { display: flex; gap: 5px; flex-wrap: wrap; }
  .bbva-pill {
    background: transparent; border: 1px solid rgba(255,255,255,.1);
    color: rgba(240,244,255,.45); cursor: pointer;
    font-family: inherit; font-size: 12px; font-weight: 700;
    padding: 6px 8px; transition: all 0.15s; flex: 1; min-width: 52px; text-align: center;
  }
  .bbva-pill.active { background: #1479C9; border-color: #1479C9; color: #fff; }
  .bbva-pill:hover:not(.active) { border-color: rgba(255,255,255,.3); color: #fff; }
  .bbva-pill-yr { display: block; font-size: 9px; font-weight: 500; letter-spacing: 0; text-transform: none; opacity: .55; margin-top: 2px; }
  .bbva-slider-row { display: flex; justify-content: space-between; font-size: 11px; color: rgba(240,244,255,.3); margin-top: 6px; }
  input[type=range].bbva-slider {
    -webkit-appearance: none; appearance: none;
    width: 100%; height: 4px; outline: none; cursor: pointer; border-radius: 0;
    background: linear-gradient(90deg, #1479C9 var(--pct,0%), rgba(255,255,255,.1) var(--pct,0%));
    margin-top: 14px;
  }
  input[type=range].bbva-slider::-webkit-slider-thumb {
    -webkit-appearance: none; width: 18px; height: 18px; background: #1479C9; border-radius: 50%;
    cursor: pointer; border: none; transition: transform 0.1s;
  }
  input[type=range].bbva-slider::-webkit-slider-thumb:hover { transform: scale(1.3); }
  input[type=range].bbva-slider::-moz-range-thumb { width: 18px; height: 18px; background: #1479C9; border: none; border-radius: 50%; cursor: pointer; }
  .bbva-cuota-hero {
    padding: 24px 20px 16px; text-align: center;
    background: linear-gradient(180deg, rgba(20,121,201,.09) 0%, transparent 100%);
    border-bottom: 1px solid rgba(255,255,255,.06);
  }
  .bbva-cuota-lbl { font-size: 10px; font-weight: 600; letter-spacing: 2.5px; text-transform: uppercase; color: rgba(240,244,255,.4); margin-bottom: 8px; }
  .bbva-cuota-val { font-weight: 800; font-size: clamp(36px,8vw,52px); color: #1479C9; line-height: 1; letter-spacing: -1px; font-variant-numeric: tabular-nums; }
  .bbva-cuota-unit { font-size: 17px; font-weight: 400; color: rgba(240,244,255,.4); margin-left: 4px; }
  .bbva-breakdown { padding: 0 20px 4px; }
  .bbva-br-row { display: flex; justify-content: space-between; align-items: center; padding: 9px 0; border-bottom: 1px solid rgba(255,255,255,.04); font-size: 13px; }
  .bbva-br-row:last-child { border-bottom: none; }
  .bbva-br-row span:first-child { color: rgba(240,244,255,.4); font-size: 12px; }
  .bbva-br-row span:last-child { font-weight: 600; font-size: 13px; color: rgba(240,244,255,.9); font-variant-numeric: tabular-nums; }
  .bbva-br-row.total { background: rgba(20,121,201,.08); margin: 6px -20px 0; padding: 11px 20px; border-bottom: none; }
  .bbva-br-row.total span:first-child { color: #fff; font-weight: 700; }
  .bbva-br-row.total span:last-child { font-size: 15px; font-weight: 700; color: #1479C9; }
  .bbva-cta { padding: 16px 20px 20px; border-top: 1px solid rgba(255,255,255,.07); display: flex; flex-direction: column; gap: 10px; }
  .bbva-btn-wa {
    display: flex; align-items: center; justify-content: center; gap: 9px;
    width: 100%; padding: 13px 16px; background: #25D366; color: #fff;
    font-family: inherit; font-size: 13px; font-weight: 700;
    letter-spacing: .5px; text-transform: uppercase;
    text-decoration: none; border: none; cursor: pointer;
    transition: background .2s, transform .12s;
  }
  .bbva-btn-wa:hover { background: #1ebe57; transform: translateY(-1px); }
  .bbva-legal { font-size: 10px; color: rgba(240,244,255,.22); line-height: 1.6; }
  .btn-phone {
    display: flex; align-items: center; justify-content: center; gap: 10px;
    padding: 13px 20px; font-family: inherit;
    font-size: 13px; font-weight: 700; letter-spacing: 1.5px;
    text-transform: uppercase; text-decoration: none; cursor: pointer;
    background: transparent; border: 1px solid rgba(255,255,255,.15); color: #fff;
    transition: all 0.15s;
  }
  .btn-phone:hover { border-color: #C8232B; color: #C8232B; }
  button.btn-print { width: 100%; }'''

CALCULADORA_HTML_INTERIOR = '''      <!-- Car info bar (auto-populated) -->
      <div class="cv2-car-bar">
        <div>
          <div class="cv2-car-modelo" id="cv2-modelo">—</div>
          <div style="display:flex;align-items:center;gap:8px;margin-top:4px;">
            <span class="cv2-car-precio" id="cv2-precio">—</span>
            <span class="cv2-cat-badge" id="cv2-cat-badge"></span>
          </div>
        </div>
        <div style="font-size:10px;color:rgba(240,244,255,0.28);text-align:right;line-height:1.6;letter-spacing:.5px;text-transform:uppercase;">Calculadora<br>Financiación VWFS</div>
      </div>

      <!-- Inputs panel -->
      <div class="cv2-panel">
        <!-- Modalidad -->
        <div class="cv2-slbl">Modalidad de pago</div>
        <div class="cv2-mode-tabs">
          <button class="cv2-mode-tab active" id="cv2-tab-lineal" onclick="cv2SetMode('lineal')">LINEAL</button>
          <button class="cv2-mode-tab" id="cv2-tab-flex" onclick="cv2SetMode('flex')">FLEX</button>
        </div>
        <div class="cv2-flex-note" id="cv2-flex-note">⚠ FLEX no disponible para vehículos VU (&gt;60 meses)</div>

        <!-- Campaña: tarjetas con las campañas a las que puede optar el coche y su
             clave VWFS (la calculadora solo se ve en modo asesor). Al pinchar una,
             la calculadora queda fija en esa campaña. -->
        <button type="button" class="cv2-int-bar" onclick="cv2ToggleInterno()" style="margin-top:16px;">
          <span class="cv2-int-on">▾ Herramientas del asesor · ocultar</span><span class="cv2-int-off-lbl">▸ Herramientas del asesor</span>
        </button>
        <div class="cv2-interno cv2-zona">
          <label class="rd-sinseg"><input type="checkbox" class="rd-sinseg-chk" onchange="rdSetSinSeg(this.checked)"><span class="rd-sinseg-txt"><b>Sin seguro de protección</b><small>Quita el seguro en VWFS, BBVA y CaixaBank, y también en la comparación con el nuevo</small></span></label>
          <div class="cv2-zona-tit">Campañas VW para este coche</div>
          <div class="cv2-camps" id="cv2-camps"></div>
        </div>
        <!-- Selectores antiguos: se mantienen ocultos porque la lógica los sigue usando -->
        <div style="display:none">
        <div class="cv2-camp-pills" id="cv2-camp-seat" style="display:none">
          <button class="cv2-camp-pill active" id="cv2-entry" onclick="cv2SetCampana('ENTRY')">ENTRY · 7,99%</button>
          <button class="cv2-camp-pill" id="cv2-gama-seat" onclick="cv2SetCampana('GAMA')">GAMA · 8,99%</button>
        </div>
        <div class="cv2-camp-pills" id="cv2-camp-cupra" style="display:none">
          <button class="cv2-camp-pill active" id="cv2-gama-cupra" onclick="cv2SetCampana('GAMA')">GAMA · 8,99%</button>
          <button class="cv2-camp-pill" id="cv2-approved" onclick="cv2SetCampana('APPROVED')">APPROVED · 6,45%</button>
        </div>
        <div id="cv2-camp-otra" style="display:none">
          <div class="cv2-camp-auto" id="cv2-otra-label">Automático según importe financiado</div>
        </div>

        <!-- Campaña especial SEAT VS DEMOS + REMA (Noviembre 2026; sustituye a Arona BB/REMA).
             Visible solo en SEAT VS, activación manual -->
        <div class="cv2-arona-wrap" id="cv2-arona-wrap">
          <button class="cv2-arona-btn" id="cv2-arona-btn" onclick="cv2ToggleDemosRema()">
            ⬡ DEMOS + REMA
          </button>
          <span class="cv2-arona-lbl" id="cv2-arona-lbl">solo si el coche es demo o REMA</span>
        </div>
        <!-- Comisión de apertura 0% (Noviembre 2026): +1,25 p.p. de TIN, activación manual -->
        <div class="cv2-arona-wrap" id="cv2-ca0-wrap">
          <button class="cv2-arona-btn" id="cv2-ca0-btn" onclick="cv2ToggleCa0()">
            ⬡ COMISIÓN 0%
          </button>
          <span class="cv2-arona-lbl" id="cv2-ca0-lbl">sin comisión de apertura (+1,25 p.p. de TIN)</span>
        </div>
        <!-- Campaña SALONES VO (Noviembre 2026): solo SEAT Arona, activación manual -->
        <div class="cv2-arona-wrap" id="cv2-salones-wrap">
          <button class="cv2-arona-btn" id="cv2-salones-btn" onclick="cv2ToggleSalones()">
            ⬡ SALONES · ARONA
          </button>
          <span class="cv2-arona-lbl" id="cv2-salones-lbl">campaña Salones VO para Arona</span>
        </div>
        </div>

        <!-- TIN -->
        <div style="margin-top:14px;">
          <div class="cv2-tin-block">
            <div>
              <span class="cv2-tin-val" id="cv2-tin-val">7,5</span>
              <span class="cv2-tin-sfx"> % TIN</span>
            </div>
            <div class="cv2-tin-lbl" id="cv2-tin-lbl">ENTRY · SEAT</div>
          </div>
          <button class="cv2-tin-link" id="cv2-tin-btn" onclick="cv2ToggleTin()">✎ personalizar TIN</button>
          <div class="cv2-tin-manual" id="cv2-tin-manual">
            <input type="number" id="cv2-tin-input" value="7.5" min="0" max="30" step="0.01"
              inputmode="decimal" oninput="cv2TinInput(this.value)">
            <span class="cv2-tin-sfx">% TIN</span>
          </div>
          <button class="cv2-tin-restore" id="cv2-tin-restore" onclick="cv2RestoreTin()">↩ restaurar TIN automático</button>
        </div>

        <!-- Entrada -->
        <div style="margin-top:18px;">
          <div class="cv2-flbl">Entrada inicial
            <span class="cv2-entrada-wrap">
              <input type="number" id="cv2-entrada-input" class="cv2-entrada-input" value="0" min="0" step="100" inputmode="numeric" oninput="cv2EntradaInput(this.value)">
              <span>€</span>
            </span>
          </div>
          <input type="range" class="cv2-slider" id="cv2-sl-entrada"
            min="0" max="0" step="100" value="0" oninput="cv2SliderMove(this.value)">
          <div class="cv2-slider-row">
            <span>0 €</span>
            <span id="cv2-lbl-max">máx. — €</span>
          </div>
        </div>

        <!-- Plazo -->
        <div style="margin-top:16px;">
          <div class="cv2-flbl">Plazo <span id="cv2-disp-meses">60 meses</span></div>
          <div class="cv2-pills" id="cv2-pills-meses">
            <button class="cv2-pill" id="cv2-pl-24" onclick="cv2SetMeses(24)">24m<span class="cv2-pill-yr">2 años</span></button>
            <button class="cv2-pill" id="cv2-pl-36" onclick="cv2SetMeses(36)">36m<span class="cv2-pill-yr">3 años</span></button>
            <button class="cv2-pill" id="cv2-pl-48" onclick="cv2SetMeses(48)">48m<span class="cv2-pill-yr">4 años</span></button>
            <button class="cv2-pill active" id="cv2-pl-60" onclick="cv2SetMeses(60)">60m<span class="cv2-pill-yr">5 años</span></button>
            <button class="cv2-pill" id="cv2-pl-72" onclick="cv2SetMeses(72)">72m<span class="cv2-pill-yr">6 años</span></button>
            <button class="cv2-pill" id="cv2-pl-84" onclick="cv2SetMeses(84)">84m<span class="cv2-pill-yr">7 años</span></button>
            <button class="cv2-pill" id="cv2-pl-96" onclick="cv2SetMeses(96)">96m<span class="cv2-pill-yr">8 años</span></button>
            <button class="cv2-pill" id="cv2-pl-108" onclick="cv2SetMeses(108)">108m<span class="cv2-pill-yr">9 años</span></button>
            <button class="cv2-pill" id="cv2-pl-120" onclick="cv2SetMeses(120)">120m<span class="cv2-pill-yr">10 años</span></button>
          </div>
        </div>

        <!-- Km (FLEX only) -->
        <div id="cv2-field-km" style="display:none;margin-top:16px;">
          <div class="cv2-flbl">Km / año <span id="cv2-disp-km">15.000 km</span></div>
          <div class="cv2-pills" id="cv2-pills-km">
            <button class="cv2-pill" onclick="cv2SetKm(10000)">10k</button>
            <button class="cv2-pill active" onclick="cv2SetKm(15000)">15k</button>
            <button class="cv2-pill" onclick="cv2SetKm(20000)">20k</button>
            <button class="cv2-pill" onclick="cv2SetKm(25000)">25k</button>
            <button class="cv2-pill" onclick="cv2SetKm(30000)">30k</button>
          </div>
        </div>

        <!-- Mantenimiento -->
        <div style="margin-top:16px;" id="cv2-field-mant">
          <div class="cv2-flbl">
            Mantenimiento VWFS
            <span id="cv2-disp-mant" style="font-size:12px;color:#F59E0B;font-weight:700;letter-spacing:0;text-transform:none;"></span>
          </div>
          <div id="cv2-cupra-tipo-wrap" style="display:none;margin-bottom:10px;">
            <div style="font-size:10px;letter-spacing:1px;text-transform:uppercase;color:rgba(240,244,255,0.35);margin-bottom:6px;">Tipo motor CUPRA</div>
            <div class="cv2-pills" id="cv2-pills-cupra-tipo">
              <button class="cv2-pill active" id="cv2-ct-termico" onclick="cv2SetCupraTipo('TERMICO')">Térmico / Híbrido</button>
              <button class="cv2-pill" id="cv2-ct-electrico" onclick="cv2SetCupraTipo('ELECTRICO')">Eléctrico</button>
            </div>
          </div>
          <div class="cv2-mant-badge" id="cv2-mant-badge">
            ✓ 2 años / 40.000 km incluidos gratis (APPROVED) + Coche de sustitución
          </div>
          <div class="cv2-pills" id="cv2-pills-mant">
            <button class="cv2-pill active" id="cv2-mt-0" onclick="cv2SetMant(0)">Sin mant.</button>
            <button class="cv2-pill" id="cv2-mt-2" onclick="cv2SetMant(2)">2 años</button>
            <button class="cv2-pill" id="cv2-mt-4" onclick="cv2SetMant(4)">4 años</button>
          </div>
          <div class="cv2-mant-info" id="cv2-mant-info"></div>
          <div class="cv2-mant-unavail" id="cv2-mant-unavail">⚠ Mantenimiento no disponible para VU o marcas ajenas al grupo</div>
        </div>
      </div>

      <!-- Info chips -->
      <div class="cv2-info-chips">
        <span class="cv2-chip" id="cv2-chip-cat" style="display:none"></span>
        <span class="cv2-chip green" id="cv2-chip-camp"></span>
        <span class="cv2-chip red" id="cv2-chip-tin"></span>
      </div>

      <!-- Credit warning -->
      <div class="cv2-credit-warn" id="cv2-credit-warn"></div>

      <!-- Cuota hero -->
      <div class="cv2-cuota-hero">
        <div class="cv2-cuota-lbl" id="cv2-cuota-lbl">Cuota mensual estimada</div>
        <div>
          <span class="cv2-cuota-val" id="cv2-cuota-val">—</span>
          <span class="cv2-cuota-unit">€ / mes</span>
        </div>
        <div class="cv2-codigo cv2-interno" id="cv2-codigo" style="display:none">
          <span class="cv2-codigo-lbl">Clave VWFS</span>
          <span class="cv2-codigo-val" id="cv2-codigo-val" title="Pulsa para copiar" onclick="cv2CopiarCodigo()"></span>
          <button type="button" class="cv2-codigo-btn" id="cv2-codigo-btn" onclick="cv2CopiarCodigo()">📋 Copiar clave</button>
        </div>
        <div class="cv2-cuota-final" id="cv2-cuota-final">
          <span class="cv2-cf-lbl" id="cv2-cf-lbl">Cuota final</span>
          <span class="cv2-cf-val" id="cv2-cf-val">—</span>
        </div>
      </div>

      <!-- Comparativa VW / BBVA / CaixaBank (modo asesor, solo Lineal) -->
      <div class="cv2-comp-box">
        <button type="button" class="cv2-int-bar" onclick="cv2ToggleInterno()">
          <span class="cv2-int-on">▾ Herramientas del asesor · ocultar</span><span class="cv2-int-off-lbl">▸ Herramientas del asesor</span>
        </button>
        <!-- Zona interna (fondo distinto): cada herramienta en su recuadro -->
        <div class="cv2-interno cv2-zona">
          <div class="cv2-caja" id="cv2-comp" style="display:none"></div>
          <div class="cv2-caja cv2-comp-nota" id="cv2-comp-flex" style="display:none">En Flex no hay comparativa con bancos (los bancos solo financian en lineal).</div>
          <details class="cv2-caja" id="cv2-det-mapa" data-k="mapa" ontoggle="cv2UiDet(this)">
            <summary><span class="cv2-caja-tit">Mapa de conveniencia</span><span class="cv2-caja-res" id="cv2-mapa-res"></span></summary>
            <div id="cv2-mapa"></div>
          </details>
          <details class="cv2-caja" id="cv2-det-inv" data-k="inv" ontoggle="cv2UiDet(this)">
            <summary><span class="cv2-caja-tit">Buscar por cuota</span><span class="cv2-caja-res">el cliente dice cuánto quiere pagar al mes</span></summary>
            <div class="cv2-inv-form">
              <label>Cuota que quiere <input type="number" id="cv2-inv-cuota" min="0" step="10" placeholder="ej. 250" oninput="cv2RenderInversa()"> €/mes</label>
              <label>Entrada <input type="number" id="cv2-inv-entrada" min="0" step="500" value="0" oninput="cv2RenderInversa()"> €</label>
            </div>
            <div id="cv2-inv-res"></div>
          </details>
        </div>
      </div>

      <!-- Breakdown -->
      <div class="cv2-breakdown">
        <div class="cv2-br-row">
          <span class="cv2-br-lbl">Precio al contado</span>
          <span class="cv2-br-val" id="cv2-br-precio">—</span>
        </div>
        <div class="cv2-br-row bonif hidden" id="cv2-br-bonif-row">
          <span class="cv2-br-lbl">Bonificación VWFS</span>
          <span class="cv2-br-val" id="cv2-br-bonif">—</span>
        </div>
        <div class="cv2-br-row">
          <span class="cv2-br-lbl">Entrada inicial</span>
          <span class="cv2-br-val" id="cv2-br-entrada">—</span>
        </div>
        <div class="cv2-br-row">
          <span class="cv2-br-lbl">T.I.N.</span>
          <span class="cv2-br-val" id="cv2-br-tin">—</span>
        </div>
        <div class="cv2-br-row">
          <span class="cv2-br-lbl">Nº de cuotas</span>
          <span class="cv2-br-val" id="cv2-br-ncuotas">—</span>
        </div>
        <div class="cv2-br-row mant hidden" id="cv2-br-mant-row">
          <span class="cv2-br-lbl" id="cv2-br-mant-lbl">Mantenimiento</span>
          <span class="cv2-br-val" id="cv2-br-mant-v">—</span>
        </div>
        <div class="cv2-br-row total">
          <span class="cv2-br-lbl">Precio total a plazos</span>
          <span class="cv2-br-val" id="cv2-br-total">—</span>
        </div>
      </div>

      <!-- CTA -->
      <div class="cv2-cta">
        <a class="cv2-btn-wa" id="cv2-btn-wa" href="#" target="_blank" rel="noopener">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>
          Solicitar financiación · WhatsApp
        </a>
        <a class="btn-phone" href="tel:__TEL_HREF__">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07A19.5 19.5 0 013.07 10.8a19.79 19.79 0 01-3.07-8.68A2 2 0 012 0h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L6.91 7.91a16 16 0 006.72 6.72l1.28-1.27a2 2 0 012.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0122 16.92z"/></svg>
          __TEL_DISPLAY__ · __NOMBRE_CORTO__
        </a>
        <button type="button" class="btn-phone btn-print" onclick="rdImprimirSimulacion('VWFS')">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
          <span class="rd-i18n" data-es="Imprimir simulación · A4" data-en="Print quote · A4" data-de="Finanzierung drucken · A4">Imprimir simulación · A4</span>
        </button>
        <div class="cv2-legal" id="cv2-legal"></div>
      </div>'''

BBVA_HTML_INTERIOR = '''    <div class="cv2-interno rd-sinseg-zona"><label class="rd-sinseg"><input type="checkbox" class="rd-sinseg-chk" onchange="rdSetSinSeg(this.checked)"><span class="rd-sinseg-txt"><b>Sin seguro de protección</b><small>Quita el seguro en VWFS, BBVA y CaixaBank, y también en la comparación con el nuevo</small></span></label></div>
    <div class="bbva-bar">
      <div>
        <div class="bbva-bar-title">BBVA · Préstamo Vehículo</div>
        <div class="bbva-bar-sub">Nuevo / Seminuevo hasta 72 meses de antigüedad</div>
      </div>
      <div class="bbva-tin-pill">5,75<span>% TIN</span></div>
    </div>

    <div class="bbva-body">
      <div class="bbva-flbl">Plazo <span id="bbva-disp-meses">60 meses</span></div>
      <div class="bbva-pills" id="bbva-pills-meses">
        <button class="bbva-pill" id="bbva-pl-24" onclick="bbvaSetMeses(24)">24m<span class="bbva-pill-yr">2 años</span></button>
        <button class="bbva-pill" id="bbva-pl-36" onclick="bbvaSetMeses(36)">36m<span class="bbva-pill-yr">3 años</span></button>
        <button class="bbva-pill" id="bbva-pl-48" onclick="bbvaSetMeses(48)">48m<span class="bbva-pill-yr">4 años</span></button>
        <button class="bbva-pill active" id="bbva-pl-60" onclick="bbvaSetMeses(60)">60m<span class="bbva-pill-yr">5 años</span></button>
        <button class="bbva-pill" id="bbva-pl-72" onclick="bbvaSetMeses(72)">72m<span class="bbva-pill-yr">6 años</span></button>
        <button class="bbva-pill" id="bbva-pl-84" onclick="bbvaSetMeses(84)">84m<span class="bbva-pill-yr">7 años</span></button>
        <button class="bbva-pill" id="bbva-pl-96" onclick="bbvaSetMeses(96)">96m<span class="bbva-pill-yr">8 años</span></button>
        <button class="bbva-pill" id="bbva-pl-108" onclick="bbvaSetMeses(108)">108m<span class="bbva-pill-yr">9 años</span></button>
        <button class="bbva-pill" id="bbva-pl-120" onclick="bbvaSetMeses(120)">120m<span class="bbva-pill-yr">10 años</span></button>
      </div>

      <div class="bbva-flbl" style="margin-top:18px;">Entrada inicial
        <span class="bbva-entrada-wrap">
          <input type="number" id="bbva-entrada-input" class="bbva-entrada-input" value="0" min="0" step="100" inputmode="numeric" oninput="bbvaEntradaInput(this.value)">
          <span>€</span>
        </span>
      </div>
      <input type="range" class="bbva-slider" id="bbva-sl-entrada"
        min="0" max="0" step="100" value="0" oninput="bbvaSliderMove(this.value)">
      <div class="bbva-slider-row">
        <span>0 €</span>
        <span id="bbva-lbl-max">máx. — €</span>
      </div>
    </div>

    <div class="bbva-cuota-hero">
      <div class="bbva-cuota-lbl">Cuota mensual estimada</div>
      <div>
        <span class="bbva-cuota-val" id="bbva-cuota-val">—</span>
        <span class="bbva-cuota-unit">€ / mes</span>
      </div>
    </div>

    <div class="bbva-breakdown">
      <div class="bbva-br-row"><span>Precio al contado</span><span id="bbva-br-precio">—</span></div>
      <div class="bbva-br-row"><span>Entrada inicial</span><span id="bbva-br-entrada">—</span></div>
      <div class="bbva-br-row"><span>Importe financiado</span><span id="bbva-br-importe">—</span></div>
      <div class="bbva-br-row"><span>T.I.N.</span><span>5,75 %</span></div>
      <div class="bbva-br-row"><span>Nº de cuotas</span><span id="bbva-br-ncuotas">—</span></div>
      <div class="bbva-br-row total"><span>Precio total a plazos</span><span id="bbva-br-total">—</span></div>
    </div>

    <div class="bbva-cta">
      <a class="bbva-btn-wa" id="bbva-btn-wa" href="#" target="_blank" rel="noopener">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>
        Solicitar financiación BBVA · WhatsApp
      </a>
      <a class="btn-phone" href="tel:__TEL_HREF__">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07A19.5 19.5 0 013.07 10.8a19.79 19.79 0 01-3.07-8.68A2 2 0 012 0h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L6.91 7.91a16 16 0 006.72 6.72l1.28-1.27a2 2 0 012.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0122 16.92z"/></svg>
        __TEL_DISPLAY__ · __NOMBRE_CORTO__
      </a>
      <button type="button" class="btn-phone btn-print" onclick="rdImprimirSimulacion('BBVA')">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
        <span class="rd-i18n" data-es="Imprimir simulación · A4" data-en="Print quote · A4" data-de="Finanzierung drucken · A4">Imprimir simulación · A4</span>
      </button>
      <div class="bbva-legal" id="bbva-legal"></div>
    </div>'''

# CaixaBank (Payments & Consumer) — Préstamo Vehículo, tarifa COM 07 26 AND RMN (TIN 6,25%,
# con Pack Vida). Mismo panel que BBVA (mismas clases CSS), con sus propios ids y funciones
# (caixa*) en assets/calculadora.js.
CAIXA_HTML_INTERIOR = (BBVA_HTML_INTERIOR
    .replace('id="bbva-', 'id="caixa-')
    .replace("bbvaSetMeses(", "caixaSetMeses(")
    .replace("bbvaEntradaInput(", "caixaEntradaInput(")
    .replace("bbvaSliderMove(", "caixaSliderMove(")
    .replace("rdImprimirSimulacion('BBVA')", "rdImprimirSimulacion('CAIXA')")
    .replace("BBVA · Préstamo Vehículo", "CaixaBank · Préstamo Vehículo")
    .replace("Nuevo / Seminuevo hasta 72 meses de antigüedad", "Nuevo / Ocasión hasta 96 meses de antigüedad · con Pack Vida")
    .replace('5,75<span>% TIN</span>', '6,25<span>% TIN</span>')
    .replace("<span>T.I.N.</span><span>5,75 %</span>", "<span>T.I.N.</span><span>6,25 %</span>")
    .replace("Solicitar financiación BBVA · WhatsApp", "Solicitar financiación CaixaBank · WhatsApp"))

def datos_impresion(ficha: "dict | None") -> dict:
    """Datos extra para la hoja A4 de "Imprimir simulación" (assets/imprimir.js):
    potencia, consumo, pintura... y los extras opcionales de la ficha técnica."""
    if not ficha:
        return {}
    gen = ficha.get("gen") or {}
    dims = ficha.get("dims") or {}
    grupos = {g: list(v) for g, v in (ficha.get("extras") or {}).items() if v}
    extras = [e for grupo in grupos.values() for e in grupo]
    # Equipamiento de serie completo: va en el reverso de las hojas A4
    serie = {g: list(v) for g, v in (ficha.get("serie") or {}).items() if v}
    en = ficha.get("en") or {}

    # Traducciones para imprimir la hoja en el idioma elegido: {es: [en, de]}
    def par(es: str) -> list:
        en_ = en.get(es, es)
        return [en_, aleman.de(es, en_)]
    textos = set(v for v in gen.values() if isinstance(v, str)) | set(dims.values()) | set(extras)
    textos |= {e for v in serie.values() for e in v}
    textos |= {ficha.get("pintura", ""), ficha.get("tapizado", "")}
    tr = {t: par(t) for t in textos if t}
    etiquetas = {k: [es, en_, aleman.de(es, en_)] for k, (es, en_) in ficha_tecnica._ETIQUETAS.items()}
    nombres_grupo = {g: [g, ficha_tecnica._GRUPOS_EN.get(g, g), aleman.de(g, ficha_tecnica._GRUPOS_EN.get(g, g))]
                     for g in list(grupos) + list(serie)}
    return {
        "potencia": gen.get("potencia", ""), "consumo": gen.get("consumo", ""),
        "co2": gen.get("co2", ""), "traccion": gen.get("traccion", ""),
        "puertas": gen.get("puertas", ""), "garantia": gen.get("garantia", ""),
        "autonomia": gen.get("autonomia_electrica", ""),
        "pintura": ficha.get("pintura", ""), "tapizado": ficha.get("tapizado", ""),
        "extras": extras[:12],
        # Para la hoja "Imprimir ficha · A4" (completa y traducible)
        "gen": gen, "dims": dims, "grupos": grupos, "serie": serie,
        "etq": etiquetas, "grp": nombres_grupo, "tr": tr,
    }

def _eur(valor, decimales: int = 0) -> str:
    """'4380.00' → '4.380 €' · decimales=2 → '205,00 €' (formato español)."""
    try:
        v = float(str(valor).replace(",", "."))
    except (TypeError, ValueError):
        return ""
    txt = f"{v:,.{decimales}f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return txt + " €"

ICONO_WA_FE = ('<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.04 2C6.58 2 '
               '2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38a9.9 9.9 0 004.74 1.21h.01c5.46 0 9.91-4.45 '
               '9.91-9.91A9.85 9.85 0 0012.04 2z"/></svg>')

def bloque_ejemplo_financiacion(car: dict, datos: dict) -> str:
    """Bloque PÚBLICO de financiación de la ficha (las calculadoras VWFS/BBVA/CaixaBank
    solo se ven en modo asesor, ver estilos.css). Con ejemplo oficial de Das WeltAuto
    (car["financiacion"], texto legal verbatim con TIN/TAE) → ese ejemplo, fijo.
    Sin ejemplo → "Pídeme tu cuota". En los dos casos, botones que abren WhatsApp con
    la petición ya escrita (pagar menos al mes / sin cuota final / con más entrada)."""
    fin = car.get("financiacion") or {}
    modelo = f'{car["modelo"]} {car.get("version", "")}'.strip()
    base_msg = f'Hola {datos["nombre_corto"]}, me interesa el {modelo} ({car["precio"]} €). '

    def wa(texto, clase, evento, contenido):
        url = f'https://wa.me/{datos["telefono_wa"]}?text=' + urllib.parse.quote(base_msg + texto)
        return (f'<a class="{clase}" href="{url}" target="_blank" rel="noopener" '
                f'data-goatcounter-click="{evento}">{contenido}</a>')

    opciones = "".join([
        wa("¿Cómo podría pagar menos al mes?", "rd-fe-op", "fin-menos-al-mes",
           i18n_span("Pagar menos al mes", "Lower monthly payment")),
        wa("Me gustaría una financiación sin cuota final. ¿Qué cuota me quedaría?", "rd-fe-op", "fin-sin-cuota-final",
           i18n_span("Sin cuota final", "No final payment")),
        wa("Podría dar más entrada. ¿Cuánto me quedaría al mes?", "rd-fe-op", "fin-mas-entrada",
           i18n_span("Con más entrada", "Bigger down payment")),
    ])
    boton_wa = wa("¿Me ayudas con la financiación?", "rd-fe-wa", "fin-whatsapp",
                  ICONO_WA_FE + i18n_span(f'Escríbeme por WhatsApp · {datos["nombre_corto"]}',
                                          f'Message me on WhatsApp · {datos["nombre_corto"]}'))
    cuota = _eur(fin.get("cuota"), 2) if fin.get("cuota") else ""
    titulo_opc = (i18n_span("¿Quieres otra cuota? Te la calculo a medida", "Want a different payment? I will tailor it for you")
                  if cuota else i18n_span("¿Cómo la prefieres? Te la calculo a medida", "How would you like it? I will tailor it for you"))
    # El precio financiando sale de la mejor campaña con descuento; el ejemplo oficial de Das WeltAuto suele ser OTRA campaña
    # (sin descuento y con menos TIN). Si no es la misma, se enseñan por separado: esa cuota no vale para ese precio.
    pf = precio_fin.calcular(car)
    otra_camp = bool(pf and pf["origen"] == "campana")
    con_dto = legal_dto = ""
    if otra_camp:
        con_dto = (
            f'<div class="rd-fe-dto"><b class="rd-fe-dto-tit">{i18n_span("Con descuento por financiar", "With financing discount")}</b>'
            '<div class="rd-fe-datos">'
            f'<div><span>{i18n_span("Precio del coche", "Car price")}</span><b>{_eur(pf["pf"])}</b></div>'
            f'<div><span>{i18n_span("Descuento", "Discount")}</span><b>−{_eur(pf["bonif"])}</b></div>'
            f'<div><span>TIN</span><b>{pf["tin"].replace(".", ",")} %</b></div>'
            f'<div><span>{i18n_span("Plazo", "Term")}</span><b>{pf["plazos"].replace("-", " a ").split(" meses")[0]} {i18n_span("meses", "months")}</b></div></div>'
            + (f'<p class="rd-fe-dto-n">{i18n_span("Es otra campaña: la cuota del ejemplo de arriba no lleva este descuento.", "This is a different offer: the payment in the example above does not include this discount.")}</p>' if cuota else '')
            + wa(f'Me interesa con el descuento por financiar ({_eur(pf["pf"])}). ¿Qué cuota me quedaría?', "rd-fe-op", "fin-con-descuento",
                 i18n_span("Pídeme la cuota con descuento", "Ask me for the discounted payment")) + '</div>')
        legal_dto = (
            f'<p>Precio financiando de {_eur(pf["pf"])}: precio al contado de {_eur(pf["contado"])} menos la bonificación de {_eur(pf["bonif"])} de {pf["financiera"]} (IVA incluido). '
            f'Para particulares y autónomos que financien con {pf["financiera"]} (según condiciones contractuales). Capital mínimo a financiar: {_eur(pf["cap_min"])}. '
            f'Producto {pf["producto"]}, {pf["plazos"].replace("-", " a ")}. TIN {pf["tin"].replace(".", ",")} %. Comisión de apertura 2,99 %. '
            + (f'Permanencia mínima: {pf["perm"]} meses. ' if pf.get("perm") else '')
            + 'La TAE y la cuota dependen de la entrada, el plazo y el seguro, y se dan en el presupuesto.'
            + (' No es la campaña del ejemplo de financiación, que tiene sus propias condiciones.' if cuota else '') + '</p>')
    otra_cuota = con_dto + (
        '<div class="rd-fe-otra">'
        f'<div class="rd-fe-otra-tit">{titulo_opc}</div>'
        f'<div class="rd-fe-opc">{opciones}</div>{boton_wa}</div>')
    def condiciones(parrafos):
        if not parrafos:
            return ''
        return (f'<a class="rd-fe-con" href="#legal-fin">{i18n_span("* Ver condiciones", "* See conditions")}</a>'
                f'<div class="rd-fe-legal" id="legal-fin"><b>{i18n_span("Condiciones de la financiación", "Financing conditions")}</b>'
                f'{parrafos}<a class="chip" href="#rd-fin-ejemplo">{i18n_span("Volver a la cuota", "Back to the payment")}</a></div>')

    if not cuota:
        return (
            '\n  <section class="rd-fin-ejemplo rd-fe-sin" id="rd-fin-ejemplo">'
            f'<div class="rd-fe-cab"><span class="rd-fe-etq">{i18n_span("Financiación a tu medida", "Tailored financing")}</span></div>'
            f'<div class="rd-fe-pide">{i18n_span("Pídeme tu cuota", "Ask me for your monthly payment")}</div>'
            f'<p class="rd-fe-txt">{i18n_span("Te calculo la cuota de este coche a tu medida: plazo, entrada y con o sin cuota final. Sin compromiso.", "I will work out the monthly payment for this car to suit you: term, down payment and with or without a final payment. No obligation.")}</p>'
            f'{otra_cuota}{condiciones(legal_dto)}</section>')

    meses = str(fin.get("meses") or "").strip()
    try:
        cuota_final = float(str(fin.get("cuota_final") or 0).replace(",", "."))
    except ValueError:
        cuota_final = 0
    pct = lambda v: (str(v).replace(".", ",") + " %") if v else ""
    pe = _re.search(r"Precio financiando:\s*([\d.]+),\d\d", fin.get("ejemplo") or "")
    filas = [
        (i18n_span("Precio del coche", "Car price") if otra_camp or not pf else i18n_span("Precio financiando", "Financed price"), pe.group(1) + " €" if pe else ""),
        (i18n_span("Plazo", "Term"), f'{meses} {i18n_span("meses", "months")}' if meses else ""),
        (i18n_span("Entrada", "Down payment"), _eur(fin.get("entrada") or 0)),
    ]
    if cuota_final > 0:
        filas.append((i18n_span(f"Cuota final (mes {meses})", f"Final payment (month {meses})"), _eur(cuota_final, 2)))
    if fin.get("tin") or fin.get("tae"):
        filas.append(("TIN / TAE", f'{pct(fin.get("tin"))} / {pct(fin.get("tae"))}'))
    celdas = "".join(f'<div><span>{l}</span><b>{v}</b></div>' for l, v in filas if v)
    flex = ''
    if cuota_final > 0:
        flex = ('<p class="rd-fe-flex">' + i18n_span(
            f"Al terminar los {meses} meses puedes cambiarlo por otro coche, devolverlo o quedártelo pagando la cuota final.",
            f"At the end of the {meses} months you can swap it for another car, hand it back or keep it by paying the final instalment.")
            + '</p>')
    legal = html.escape(fin.get("ejemplo", "").strip())
    # Llamada (*) junto a la cuota; en la ficha nueva el texto legal baja al final de la página (mas.js, completa)
    llamada = '<a class="rd-fe-ast" href="#legal-fin" aria-label="Condiciones de la financiación">*</a>' if legal else ''
    return (
        '\n  <section class="rd-fin-ejemplo" id="rd-fin-ejemplo">'
        '<div class="rd-fe-cab">'
        f'<span class="rd-fe-etq">{i18n_span("Ejemplo de financiación", "Financing example")}</span>'
        '<span class="rd-fe-ent">Das WeltAuto · Volkswagen Financial Services</span></div>'
        f'<div class="rd-fe-cuota"><span class="rd-fe-desde">{i18n_span("Desde", "From")}</span> '
        f'<strong>{cuota}</strong><span class="rd-fe-mes">{i18n_span("/mes", "/month")}</span>{llamada}</div>'
        f'<div class="rd-fe-datos">{celdas}</div>{flex}{condiciones((f"<p>{legal}</p>" if legal else "") + legal_dto)}'
        + f'{otra_cuota}</section>')

# Opiniones de Google del concesionario. Se muestran solo con datos REALES:
# p.ej. {"nota": 4.8, "total": 215, "url": "https://g.page/r/..."}. None = no se muestra.
RESENAS_GOOGLE = None


def resenas_html() -> str:
    r = RESENAS_GOOGLE
    if not r:
        return ""
    nota = f'{r["nota"]:.1f}'.replace(".", ",")
    return (f'<a class="rd-resenas" href="{r["url"]}" target="_blank" rel="noopener">'
            f'<span class="rd-resenas-estrellas" aria-hidden="true">★★★★★</span>'
            f'<strong>{nota}</strong> {i18n_span("en Google", "on Google")} · {r["total"]} {i18n_span("opiniones", "reviews")} ↗</a>')


def bajada_reciente(car: dict, hist: dict, dias: int = 30):
    """(importe, 'dd/mm') de la última bajada de precio si fue en los últimos `dias` días."""
    from datetime import date, timedelta
    regs = sorted(hist.get(id_estable_coche(car)) or [], key=lambda r: r["fecha"])
    for i in range(len(regs) - 1, 0, -1):
        if regs[i]["precio"] != regs[i - 1]["precio"]:
            if regs[i]["precio"] < regs[i - 1]["precio"] and regs[i]["fecha"] >= (date.today() - timedelta(days=dias)).isoformat():
                a, m, d = regs[i]["fecha"].split("-")
                return regs[i - 1]["precio"] - regs[i]["precio"], f"{d}/{m}"
            return None
    return None


def datos_clave_html(car: dict) -> str:
    """Fila con lo primero que mira el comprador, justo debajo del precio."""
    items = [
        (ICO_KM, i18n_span("Kilómetros", "Mileage"), f'{car["km"]} km' if car.get("km") else ""),
        (ICO_FECHA, i18n_span("Matriculación", "Registered"), car.get("fecha", "")),
        (ICO_COMB, i18n_span("Combustible", "Fuel"),
         i18n_span(car["combustible"], COMBUSTIBLE_EN.get(car["combustible"], car["combustible"])) if car.get("combustible") else ""),
        (ICO_CAMBIO, i18n_span("Cambio", "Gearbox"),
         i18n_span(car["cambio"], CAMBIO_EN.get(car["cambio"], car["cambio"])) if car.get("cambio") else ""),
        (ICO_POT, i18n_span("Potencia", "Power"), potencia_cv(car)),
    ]
    celdas = "".join(f'<div class="rd-clave">{ico}<span class="lbl">{lbl}</span><span class="val">{val}</span></div>'
                     for ico, lbl, val in items if val)
    return f'<div class="rd-claves">{celdas}</div>'


def similares_html(car: dict, todos: list, fotos_por: dict, excluir: set, maximo: int = 4) -> str:
    """«También te puede interesar»: mismo modelo primero y luego precio parecido
    (±3.000 €), solo disponibles. Para que la ficha no termine sin salida."""
    precio = _num(car.get("precio"))
    disp = [c for c in todos if c is not car and c.get("estado") == "Disponible"
            and c["n"] not in excluir and fotos_por.get(c["n"])]
    dist = lambda c: abs(_num(c.get("precio")) - precio)
    mismo = sorted((c for c in disp if c["modelo"] == car["modelo"]), key=dist)
    cerca = sorted((c for c in disp if c["modelo"] != car["modelo"] and dist(c) <= 3000), key=dist)
    lista = (mismo + cerca)[:maximo]
    if not lista:
        return ""
    tarjetas = "".join(f'''<a class="rd-sim" href="{archivo_ficha(c)}">
      <img src="{miniatura_web(fotos_por[c["n"]][0])}" alt="{c["modelo"]}" loading="lazy">
      <span class="rd-sim-mod">{c["modelo"]}</span>
      <span class="rd-sim-ver">{c["version"]}</span>
      <span class="rd-sim-dat">{c.get("km", "")} km · {c.get("fecha", "")}</span>
      <span class="rd-sim-pre">{c["precio"]} €</span>
    </a>''' for c in lista)
    return f'''<section class="rd-section rd-similares">
    <h3>{i18n_span("También te puede interesar", "You may also like")}</h3>
    <div class="rd-sim-grid">{tarjetas}</div>
    <a class="rd-sim-todos" href="../index.html">{i18n_span("Ver todos los coches →", "See all cars →")}</a>
  </section>'''


def textos_coche(car: dict, perfil: dict) -> tuple[str, str]:
    """Título y descripción de la ficha para Google y WhatsApp (ficha actual y catalogo_nuevo.py)."""
    vendido = car["estado"] == "Retirado"
    localidad = perfil.get("direccion", {}).get("localidad", "Málaga")
    titulo = f'{car["modelo"]} {car["version"]} de ocasión en {localidad} · {car["precio"]} € · Automóviles Rueda' if not vendido \
        else f'{car["modelo"]} — Vendido · Automóviles Rueda'
    descripcion = (f'{car["modelo"]} {car["version"]} de ocasión en {localidad}: {car.get("combustible","")}, {car.get("km","")} km, '
                   f'matriculado {car.get("fecha","")}, cambio {str(car.get("cambio","")).lower()}'
                   + (f', {car["precio"]} €' if not vendido else '')
                   + '. Garantía oficial Das WeltAuto. Automóviles Rueda, Vélez-Málaga y Málaga.')
    return titulo, descripcion

def build_coche_html(car: dict, fotos_urls: list[str], perfil: dict, trad: dict,
                     ficha: "dict | None" = None, similares: str = "") -> str:
    n = car["n"]
    slug = slug_coche(car["modelo"])
    vendido = car["estado"] == "Retirado"
    fotos = fotos_urls   # ya son rutas absolutas desde la raíz del dominio (ver copiar_fotos/main)
    foto_principal_root = fotos_urls[0] if fotos_urls else ""
    url_externa = car.get("url_motorflash") or (f"{DASWELTAUTO}{car['url']}" if car.get("url") else "")

    datos = datos_perfil(perfil)
    nombre = datos["nombre"]
    telefono = datos["telefono"]

    titulo, descripcion = textos_coche(car, perfil)

    coche_json = json.dumps({
        "n": n, "modelo": car["modelo"], "version": car["version"],
        "version_en": trad["version_en"],
        "version_de": aleman.de(car["version"], trad["version_en"]),
        "combustible": car.get("combustible",""), "km": car.get("km",""),
        "fecha": car.get("fecha",""), "fin_fecha_iso":
            (lambda f: f"{f.split('/')[1]}-{f.split('/')[0]}" if f and "/" in f and len(f.split("/"))==2 else "")(car.get("fecha","")),
        "cambio": car.get("cambio",""), "color": car.get("color",""),
        "color_en": trad["color_en"],
        "color_de": aleman.de(car.get("color", ""), trad["color_en"]),
        "precio": car["precio"], "estado": car["estado"], "vendido": vendido,
        "precio_fin": (lambda m: f"{m.group(1)}" if m else "")(_re.search(r"Precio financiando:\s*([\d\.]+),\d\d", (car.get("financiacion") or {}).get("ejemplo", "") or "")),
        "tin_fin": (car.get("financiacion") or {}).get("tin", ""),
        "id": id_estable_coche(car),
        "antes_auto": precio_antes_auto(car, _cargar_historial_precios()),
        "pf": precio_fin.calcular(car),
        "demos_rema": precio_fin.es_demos_rema(car),
        "url": url_externa,
        "equipamiento": car.get("equipamiento", []),
        "equipamiento_en": trad["equipamiento_en"],
        "equipamiento_de": [aleman.de(es, en) for es, en in zip(car.get("equipamiento", []), trad["equipamiento_en"])],
        "fotos": fotos,
        "imprimir": datos_impresion(ficha),
    }, ensure_ascii=False)

    direccion = perfil.get("direccion", {})
    asesor_json = json.dumps({
        "nombreCorto": datos["nombre_corto"],
        "nombre": perfil["nombre"],
        "telefonoDisplay": telefono,
        "telefonoWa": datos["telefono_wa"],
        "email": perfil.get("email", ""),
        "direccion": f'{direccion.get("calle", "")} · {direccion.get("cp", "")} {direccion.get("localidad", "")}'.strip(" ·"),
        "web": f'{datos["dominio_pagina"]}/coches/{archivo_ficha(car)}'.replace("https://", ""),
    }, ensure_ascii=False)

    vendido_banner = '' if not vendido else f'''
  <div class="rd-vendido-banner" id="m-vendido-banner">
    {i18n_span("Este vehículo ya no está disponible.", "This vehicle is no longer available.")}
    <a href="../index.html">{i18n_span("Ver coches disponibles →", "See available cars →")}</a>
  </div>'''

    # Ficha técnica completa (ficha_tecnica.py): si existe, reemplaza a las
    # pastillas de datos y a la lista de equipamiento. Esos dos contenedores se
    # mantienen ocultos porque calculadora.js (cargarFicha) los rellena igual.
    bloque_prensa = prensa.bloque_html(car, prensa.cargar(), i18n_span) if not vendido else ""
    # Final de la ficha (después de la calculadora): pruebas en vídeo del modelo
    # y, cerrando, la tarjeta "Comprando este coche en Das WeltAuto".
    bloque_final = "" if vendido else (pruebas.bloque_html(car, pruebas.cargar(), i18n_span)
                                        + confianza_dwa.tarjeta_ficha_html(ficha, i18n_span))
    if ficha:
        bloque_datos = (bloque_prensa + ficha_tecnica.bloques_html(ficha, car, i18n_span)
                        + '\n  <div hidden><div id="m-specs"></div>'
                          '<div id="equip-section"><div id="m-equip"></div></div></div>')
    else:
        bloque_datos = bloque_prensa + f'''<div class="rd-spec-badges" id="m-specs"></div>

  <div class="rd-section equip-section" id="equip-section">
    <h3>{i18n_span("Equipamiento", "Equipment")}</h3>
    <div class="equip-grid" id="m-equip"></div>
  </div>'''

    from urllib.parse import quote
    url_ficha = f'{datos["dominio_pagina"]}/coches/{archivo_ficha(car)}'
    wa_disponible = ("https://wa.me/" + datos["telefono_wa"] + "?text=" +
                     quote(f'Hola {datos["nombre_corto"]}, ¿sigue disponible el {car["modelo"]} {car["version"]} de {car["precio"]} €? {url_ficha}'))
    bajada = None if vendido else bajada_reciente(car, _cargar_historial_precios())
    bajada_html = (f'<div class="rd-bajada">↓ {i18n_span("Bajado", "Reduced")} {f"{bajada[0]:,}".replace(",", ".")} € '
                   f'{i18n_span("el", "on")} {bajada[1]}</div>') if bajada else ""

    og_image_tag = (f'<meta property="og:image" content="{datos["dominio_pagina"]}{foto_principal_root}">'
                     if foto_principal_root else '')

    html = f'''<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" content="#14110f">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Rueda Ocasión">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<script src="/pwa.js" defer></script>
<title>{titulo}</title>
<meta name="description" content="{descripcion}">

<meta property="og:type" content="product">
<meta property="og:title" content="{titulo}">
<meta property="og:description" content="{descripcion}">
{og_image_tag}
<meta property="og:url" content="{datos["dominio_pagina"]}/coches/{archivo_ficha(car)}">
<link rel="canonical" href="{DOMINIO_BASE}/coches/{archivo_ficha(car)}">
{jsonld_coche(car, perfil, f"{DOMINIO_BASE}/coches/{archivo_ficha(car)}", f"{DOMINIO_BASE}{foto_principal_root}" if foto_principal_root else "")}

<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Oswald:wght@500;600;700&family=Work+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="{ASSET_ESTILOS}">
<script src="{ASSET_IDIOMA}"></script>
<script src="{ASSET_MOVIMIENTO}"></script>
<script src="{ASSET_EFECTOS}"></script>
<script>try{{if(localStorage.getItem('rd_asesor')==='1')document.documentElement.classList.add('rd-asesor')}}catch(e){{}}</script>
<style>
{CALCULADORA_CSS}
</style>
</head>
<body class="rd-has-sticky">

<header class="rd-header">
  <div class="rd-header-brand">
    <div class="rd-marca"><strong>Automóviles Rueda</strong>{confianza_dwa.sello_html(i18n_span)}</div>
    <span class="rd-header-asesor"><em>Asesor comercial</em>{nombre} · <span class="rd-header-tel">{telefono}</span></span>
  </div>
  {header_social_html(perfil["redes"])}
  {maps_button_html(perfil["maps_url"])}
  {nav_perfil_html(perfil, "coches")}
  {lang_toggle_html()}
</header>
<a class="rd-back" href="../index.html">&#8249; {i18n_span("Volver al catálogo", "Back to catalog")}</a>
{vendido_banner}
<div class="rd-gest-banner" id="rd-gest-banner" hidden></div>

<div class="rd-coche-wrap">
  <div class="rd-gallery-frame modal-gallery" id="modal-gallery">
    <div class="gallery-slides" id="gallery-slides"></div>
    <button class="gallery-btn prev" id="gallery-prev">&#8249;</button>
    <button class="gallery-btn next" id="gallery-next">&#8250;</button>
    <div class="gallery-dots" id="gallery-dots"></div>
  </div>

  <div class="rd-price-panel">
    <div>
      <div class="modelo" id="m-modelo"></div>
      <div class="version" id="m-version"></div>
      <div class="estado" id="m-estado-pill"></div>
      <button type="button" class="rd-fav-ficha" id="rd-fav-ficha" aria-pressed="false">{ICO_CORAZON}<span>{i18n_span("Guardar", "Save")}</span></button>
    </div>
    <div class="precio-block">
      <div class="rd-pf" id="m-pf" hidden></div>
      <div class="precio" id="m-precio"></div>
      {bajada_html}
    </div>
  </div>
  {"" if vendido else datos_clave_html(car)}
  {resenas_html()}

  {bloque_datos}

  <button type="button" class="rd-btn-imprimir-ficha" onclick="rdImprimirFicha()">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
    {i18n_span("Imprimir ficha · A4", "Print spec sheet · A4")}
  </button>

  {"" if vendido else bloque_ejemplo_financiacion(car, datos)}

  <div class="financiera-tabs" id="financiera-tabs">
    <button class="financiera-tab active" id="fin-vwfs" onclick="setFinanciera('VWFS', this)">
      VWFS <span class="fin-sub">Volkswagen Finance</span>
    </button>
    <button class="financiera-tab" id="fin-bbva" onclick="setFinanciera('BBVA', this)">
      BBVA <span class="fin-sub">Préstamo Vehículo</span>
    </button>
    <button class="financiera-tab" id="fin-caixa" onclick="setFinanciera('CAIXA', this)">
      CAIXA <span class="fin-sub">CaixaBank</span>
    </button>
  </div>

  <div class="modal-financiacion" id="m-financiacion">
{CALCULADORA_HTML_INTERIOR}
  </div>

  <div class="bbva-panel" id="bbva-financiacion" style="display:none">
{BBVA_HTML_INTERIOR}
  </div>

  <div class="bbva-panel caixa-panel" id="caixa-financiacion" style="display:none">
{CAIXA_HTML_INTERIOR}
  </div>

  <details class="rd-nuevo-cmp rd-gestion" id="rd-gestion">
    <summary><span>💶 Datos de gestión: compra, margen y origen</span><small>solo asesor</small></summary>
    <div id="rd-gestion-cuerpo" class="rd-gest-cuerpo"><p class="rd-gest-nota">Cargando…</p></div>
  </details>

  <details class="rd-nuevo-cmp" id="rd-nuevo-cmp">
    <summary><span>⚖️ Comparar con un nuevo parecido</span><small>solo asesor</small></summary>
    <p class="rd-nuevo-ayuda">Resumen rápido: este ocasión frente a un nuevo de motor parecido, al contado y financiado con campañas.</p>
    <iframe id="rd-nuevo-if" title="Comparación con un coche nuevo"></iframe>
    <div class="rd-nuevo-acc"><a class="rd-nuevo-full" id="rd-nuevo-full" href="/nuevos/" target="_blank" rel="noopener">Ver el nuevo en detalle (simulación completa) ↗</a></div>
  </details>

  {similares}

  {bloque_final}


  <div class="rd-footnote">
    <a id="m-link" href="#" target="_blank" rel="noopener">{i18n_span("Ver ficha original en Das WeltAuto ↗", "See original listing on Das WeltAuto ↗")}</a>
  </div>
</div>

<div class="rd-sticky-mobile" id="m-vendido-sticky" style="display:none">
  <div>{i18n_span("Vendido", "Sold")}</div>
  <a class="rd-btn rd-btn-secondary" href="../index.html">{i18n_span("Ver disponibles", "See available")}</a>
</div>
<div class="rd-sticky-mobile" id="m-sticky-financiacion">
  <div class="rd-sticky-precio">
    <div class="precio" id="m-precio-sticky"></div>
    <a class="rd-sticky-fin" href="#rd-fin-ejemplo">{i18n_span("Ver financiación", "View financing")}</a>
  </div>
  <a class="rd-btn rd-btn-wa" href="{wa_disponible}" target="_blank" rel="noopener">
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.5 14.4c-.3-.1-1.8-.9-2-1s-.5-.1-.7.1-.8 1-1 1.2-.4.2-.7.1a8.2 8.2 0 0 1-4-3.5c-.3-.5.3-.5.9-1.6.1-.2 0-.4 0-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6a1.1 1.1 0 0 0-.8.4 3.4 3.4 0 0 0-1 2.5 5.9 5.9 0 0 0 1.2 3.1 13.5 13.5 0 0 0 5.2 4.6c1.9.8 2.7.9 3.6.8a3.1 3.1 0 0 0 2-1.4 2.5 2.5 0 0 0 .2-1.4c-.1-.1-.3-.2-.7-.4zM12 21.8a9.8 9.8 0 0 1-5-1.4l-.4-.2-3.7 1 1-3.6-.2-.4A9.8 9.8 0 1 1 12 21.8zm0-21.6A11.8 11.8 0 0 0 1.9 18L.2 24l6.2-1.6A11.8 11.8 0 1 0 12 .2z"/></svg>
    {i18n_span("¿Sigue disponible?", "Still available?")}
  </a>
</div>

<script>
const ASESOR = {asesor_json};
</script>
<script src="{ASSET_CALCULADORA}"></script>
<script src="{ASSET_IMPRIMIR}"></script>
<script>
const COCHE = {coche_json};
cargarFicha(COCHE);
window.rdAlCambiarIdioma = function() {{ cargarFicha(COCHE); }};
</script>
<script src="{ASSET_LEADS}"></script>
<script src="{ASSET_ENVIAR}"></script>
<script src="{ASSET_NUEVO_CMP}"></script>
<script src="{ASSET_ASESOR}"></script>
<script src="{ASSET_GESTION}"></script>
<script src="{ASSET_REBAJAS}"></script>
<script>
(function() {{
  const b = document.getElementById('rd-fav-ficha'); if (!b) return;
  let favs = []; try {{ favs = JSON.parse(localStorage.getItem('rd_favs') || '[]'); }} catch (e) {{}}
  const pinta = () => {{ const on = favs.includes(COCHE.id); b.classList.toggle('activo', on); b.setAttribute('aria-pressed', on); }};
  b.addEventListener('click', () => {{
    favs = favs.includes(COCHE.id) ? favs.filter(x => x !== COCHE.id) : favs.concat(COCHE.id);
    try {{ localStorage.setItem('rd_favs', JSON.stringify(favs)); }} catch (e) {{}}
    pinta(); b.classList.remove('latido'); void b.offsetWidth; b.classList.add('latido');
  }});
  pinta();
}})();
</script>
{footer_whatsapp_html(perfil)}
{goatcounter_script_html()}
</body>
</html>
'''
    return (html
            .replace("__TEL_HREF__", datos["telefono_tel_href"])
            .replace("__TEL_DISPLAY__", telefono)
            .replace("__NOMBRE_CORTO__", datos["nombre_corto"]))


def etiqueta_dgt_badge(combustible: str) -> tuple[str, str]:
    c = (combustible or "").lower()
    if "eléctrico" in c or "electrico" in c: return "CERO", "cero"
    if "mild" in c: return "ECO", "eco"
    if "híbrido" in c or "hibrido" in c: return "CERO", "cero"
    return "C", "c"

DGT_URLS = {
    "CERO": "https://commons.wikimedia.org/wiki/Special:FilePath/DistAmbDGT_CeroEmisiones.svg",
    "ECO":  "https://commons.wikimedia.org/wiki/Special:FilePath/DistAmbDGT_ECO.svg",
    "C":    "https://commons.wikimedia.org/wiki/Special:FilePath/DistAmbDGT_C.svg",
}

def build_redireccion_html(html_coche: str, destino: str) -> str:
    """Página en la dirección ANTIGUA (por número) que lleva a la nueva.
    GitHub Pages no permite redirecciones de servidor, así que es una página
    mínima con el mismo <head> que la ficha (WhatsApp sigue mostrando la foto
    del coche al compartir un enlace viejo) + canonical + salto inmediato."""
    head = html_coche.split("<head>", 1)[1].split("</head>", 1)[0]
    # Solo lo necesario del <head>: título, descripción, Open Graph y canonical
    lineas = [l for l in head.splitlines()
              if l.startswith(("<title>", '<meta name="description"', '<meta property="og:', '<link rel="canonical"'))]
    return ('<!DOCTYPE html>\n<html lang="es">\n<head>\n<meta charset="UTF-8">\n'
            '<meta name="robots" content="noindex, follow">\n'
            + "\n".join(lineas)
            + f'\n<meta http-equiv="refresh" content="0; url={destino}">\n'
            f'<script>location.replace("{destino}" + location.search + location.hash);</script>\n'
            f'</head>\n<body><a href="{destino}">Ver el coche</a></body>\n</html>\n')

def escribir_sitemap_y_robots(coches: list[dict]) -> None:
    """sitemap.xml: lista de páginas para Google (portada + fichas con su
    dirección estable). Solo la versión principal (no /alejandro/, que es la
    misma ficha con otro contacto y apunta aquí con canonical)."""
    hoy = datetime.now(ZoneInfo("Europe/Madrid")).strftime("%Y-%m-%d")
    urls = [(f"{DOMINIO_BASE}/", "daily", "1.0")]
    for c in coches:
        if c.get("estado") == "Retirado":
            continue
        urls.append((f"{DOMINIO_BASE}/coches/{archivo_ficha(c)}", "weekly", "0.8"))
    urls.append((f"{DOMINIO_BASE}/quienes-somos/", "monthly", "0.6"))
    import catalogo_nuevo
    if catalogo_nuevo.PRUEBA:
        urls.append((f"{DOMINIO_BASE}/historial-precios/", "weekly", "0.3"))
    xml = ['<?xml version="1.0" encoding="UTF-8"?>',
           '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for loc, freq, prio in urls:
        xml.append(f"  <url><loc>{loc}</loc><lastmod>{hoy}</lastmod>"
                   f"<changefreq>{freq}</changefreq><priority>{prio}</priority></url>")
    xml.append("</urlset>")
    (BASE_DIR / "sitemap.xml").write_text("\n".join(xml) + "\n", encoding="utf-8")
    (BASE_DIR / "robots.txt").write_text(
        "User-agent: *\n"
        "Disallow: /admin/\n"
        "Disallow: /prueba/\n"
        f"\nSitemap: {DOMINIO_BASE}/sitemap.xml\n", encoding="utf-8")
    print(f"  🗺️  sitemap.xml: {len(urls)} páginas")

# Iconos sobrios (trazo) para las tarjetas y la ficha — sustituyen a los emojis.
def _ico(path: str) -> str:
    return (f'<svg class="rd-ico" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" '
            f'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{path}</svg>')
ICO_COMB   = _ico('<path d="M3 22h12M4 9h10M14 22V4a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v18"/><path d="M14 13h2a2 2 0 0 1 2 2v2a2 2 0 0 0 4 0V9.83a2 2 0 0 0-.59-1.42L18 5"/>')
ICO_KM     = _ico('<path d="M12 14l4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>')
ICO_FECHA  = _ico('<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>')
ICO_CAMBIO = _ico('<circle cx="6" cy="6" r="2"/><circle cx="12" cy="6" r="2"/><circle cx="18" cy="6" r="2"/><circle cx="6" cy="18" r="2"/><circle cx="12" cy="18" r="2"/><path d="M6 8v8M12 8v8M18 8v4H6"/>')
ICO_POT    = _ico('<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>')
ICO_FOTO   = _ico('<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>')
ICO_CORAZON = ('<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" '
               'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>')


def grupo_combustible(comb: str) -> str:
    """Grupo para el filtro: gasolina · diesel · hibrido · electrico."""
    c = (comb or "").lower()
    if "eléctr" in c or "electr" in c: return "electrico"
    if "híbr" in c or "hibr" in c or "hybrid" in c: return "hibrido"
    if "diés" in c or "dies" in c: return "diesel"
    return "gasolina"


def anio_coche(car: dict) -> int:
    try:
        return int(str(car.get("fecha", "")).split("/")[-1])
    except ValueError:
        return 0


def potencia_cv(car: dict) -> str:
    import re
    m = re.search(r"\((\d{2,3})\s*CV\)", car.get("version", ""))
    return f"{m.group(1)} CV" if m else ""


def build_card_html(car: dict, hist: dict, fotos: list[str], trad: dict, recorte: str = "",
                    ficha: "dict | None" = None) -> str:
    n = car["n"]
    slug = slug_coche(car["modelo"])
    href = f"coches/{archivo_ficha(car)}"
    # `fotos` la resuelve quien llama (ver Task 4): rutas.get(idx, []) para DWA,
    # car.get("fotos", []) para MotorFlash. NUNCA leer car["fotos"] acá directo
    # (para DWA es una ruta absoluta del disco local, no web) ni reconstruir desde n.

    reservado = car["estado"] == "No disponible"
    estado_cls = "reservado" if reservado else "disponible"
    estado_lbl = "Reservado" if reservado else "Disponible"
    dgt_txt, dgt_cls = etiqueta_dgt_badge(car.get("combustible", ""))
    cuota = _cuota_display(car)
    # Sin ejemplo oficial de DWA no se anuncia cifra (no hay TIN/TAE que la respalde)
    cuota_card = (f'{i18n_span("Desde", "From")} <strong>{cuota:.0f} €/mes</strong>'
                  if (car.get("financiacion") or {}).get("cuota")
                  else f'<strong>{i18n_span("Pide tu cuota", "Ask for your payment")}</strong>')
    p_ant = precio_antes_auto(car, hist)

    fotos_html = "".join(
        f'<img src="{f}" alt="{car["modelo"]}" loading="lazy" class="{"activa" if i==0 else ""}">'
        for i, f in enumerate(fotos)
    )
    dots_html = "".join(f'<span class="rd-card-dot {"activa" if i==0 else ""}"></span>' for i in range(len(fotos))) if len(fotos) > 1 else ""
    nav_html = '<button class="rd-card-nav prev" aria-label="Foto anterior">&#8249;</button><button class="rd-card-nav next" aria-label="Foto siguiente">&#8250;</button>' if len(fotos) > 1 else ""
    # El cartel "X € DESCUENTO" y el "Antes: X €" tachado los pinta
    # assets/rebajas.js — con esta bajada real (data-antes-auto) o con la
    # rebaja manual de /admin/ (rebajas.json), que tiene prioridad.
    precio_row = f'<span class="rd-card-precio">{car["precio"]} €</span>'
    _pf = precio_fin.calcular(car) if not reservado else None
    _pf_precio = f"{_pf['pf']:,}".replace(",", ".") if _pf else ""
    _pf_html = (f'<span class="rd-card-pf-lbl">{i18n_span("Precio financiando", "Financed price")}</span><span class="rd-card-pf">{_pf_precio} €</span>') if _pf else ''

    precio_num = int(str(car["precio"]).replace(".", "").replace(",", "").split()[0])
    km_num = int(str(car.get("km", "0")).replace(".", "").replace(",", "").split()[0] or 0)
    buscar_txt = f'{car["modelo"]} {car["version"]}'.lower()

    id_estable = id_estable_coche(car)
    marca = (car["modelo"].split() or [""])[0]
    cambio_f = "automatico" if "autom" in (car.get("cambio") or "").lower() else "manual"
    return f'''<a class="rd-card" href="{href}" data-n="{n}" data-id="{id_estable}" data-precio="{precio_num}" data-antes-auto="{p_ant}" data-km="{km_num}" data-estado="{estado_lbl}" data-buscar="{buscar_txt}" data-marca="{marca}" data-modelo="{car["modelo"]}" data-comb="{grupo_combustible(car.get("combustible", ""))}" data-cambio="{cambio_f}" data-anio="{anio_coche(car)}" data-llegada="{llegada_coche(car, hist)}">
  <div class="rd-card-media"{recorte}>
    <div class="rd-card-photos">{fotos_html}</div>
    {nav_html}
    <div class="rd-card-dots">{dots_html}</div>
    {'' if reservado else (f'<span class="rd-badge-estado novedad">' + i18n_span3("Novedad", "New arrival", "Neu eingetroffen") + '</span>' if es_novedad(car, hist)
                           else f'<span class="rd-badge-estado {estado_cls}">' + i18n_span(estado_lbl, ESTADO_EN[estado_lbl]) + '</span>')}
    {'<div class="rd-band-reservado"><span>' + i18n_span(estado_lbl, ESTADO_EN[estado_lbl]) + '</span></div>' if reservado else ''}
    <span class="rd-badge-dgt"><img src="{DGT_URLS[dgt_txt]}" alt="Etiqueta {dgt_txt}" loading="lazy"></span>
    {f'<span class="rd-badge-fotos">{ICO_FOTO}<span class="rd-fotos-n">1/{len(fotos)}</span></span>' if len(fotos) > 1 else ''}
    <button type="button" class="rd-fav-btn" aria-pressed="false" aria-label="Guardar en favoritos" title="Guardar en favoritos">{ICO_CORAZON}</button>
  </div>
  <div class="rd-card-body">
    <div class="rd-card-modelo">{car["modelo"]}</div>
    <div class="rd-card-version">{i18n_span(car["version"], trad["version_en"])}</div>
    <div class="rd-card-pills">
      {f'<span class="rd-pill">{ICO_COMB}{i18n_span(car["combustible"], COMBUSTIBLE_EN.get(car["combustible"], car["combustible"]))}</span>' if car.get("combustible") else ''}
      {f'<span class="rd-pill">{ICO_KM}{car["km"]} km</span>' if car.get("km") else ''}
      {f'<span class="rd-pill">{ICO_FECHA}{car["fecha"]}</span>' if car.get("fecha") else ''}
      {f'<span class="rd-pill">{ICO_CAMBIO}{i18n_span(car["cambio"], CAMBIO_EN.get(car["cambio"], car["cambio"]))}</span>' if car.get("cambio") else ''}
    </div>
    {confianza_dwa.pastilla_tarjeta_html(ficha, i18n_span)}
    <div class="rd-card-price-row{' con-pf' if _pf else ''}">
      <div>{_pf_html}{precio_row}</div>
      <div class="rd-card-cuota">{cuota_card}</div>
    </div>
    <button type="button" class="rd-compare-btn">{i18n_span("+ Comparar", "+ Compare")}</button>
  </div>
</a>'''

def build_coches_lista_json(cars: list[dict], rutas: dict[int, list[str]]) -> str:
    """Lista pública resumida de coches disponibles — la usa /admin/ para
    mostrar fotos+modelo+precio al elegir destacados. No expone
    datos_coches.json completo (equipamiento, urls internas de DWA, etc.).
    Solo coches 'Disponible' — no tiene sentido destacar uno ya reservado."""
    items = []
    for car in cars:
        if car["estado"] != "Disponible":
            continue
        n = car["n"]
        fotos = (
            [f"/{f.lstrip('/')}" for f in car.get("fotos", [])]
            if car.get("fuente") == "motorflash" else rutas.get(n, [])
        )
        items.append({
            "id": id_estable_coche(car),
            "modelo": car["modelo"],
            "precio": car["precio"],
            "foto": fotos[0] if fotos else "",
            "antes_auto": precio_antes_auto(car, _cargar_historial_precios()),
        })
    return json.dumps(items, ensure_ascii=False, indent=2)

def recortes_vigentes(cars: list[dict]) -> dict[int, str]:
    """{n: atributos data-recorte/data-proporcion} para el efecto "el coche sale
    de la tarjeta". Solo si el recorte se hizo de la portada ACTUAL (misma
    huella): nunca mostrar el recorte de una foto que ya no es la de portada."""
    registro = recortes_portadas_registro()
    out: dict[int, str] = {}
    for car in cars:
        r = registro.get(recortar_portadas.clave(car))
        foto = recortar_portadas.portada(car)
        if not r or not foto or not foto.exists():
            continue
        if hashlib.sha1(foto.read_bytes()).hexdigest()[:16] != r["hash"]:
            continue
        out[car["n"]] = f' data-recorte="/{r["archivo"]}" data-proporcion="{r["proporcion"]}"'
    return out

def recortes_portadas_registro() -> dict:
    return recortar_portadas.cargar_registro()

def og_portada_html(perfil: dict, total: int) -> str:
    """Previsualización al compartir el enlace de la portada (WhatsApp, estados,
    Facebook...). La imagen la genera generar_og_portada.py, una por asesor."""
    datos = datos_perfil(perfil)
    url = datos["dominio_pagina"] + "/"
    nombre_img = "og-portada-" + perfil["id"] + ".jpg"
    imagen = DOMINIO_BASE + asset(nombre_img)
    titulo = "Automóviles Rueda — Coches seminuevos con garantía"
    desc = (f"{total} coches SEAT, CUPRA y multimarca con garantía Das WeltAuto en Málaga. "
            f"Tu asesor: {datos['nombre']} · {datos['telefono']}")
    return f'''<meta property="og:type" content="website">
<meta property="og:site_name" content="Automóviles Rueda">
<meta property="og:locale" content="es_ES">
<meta property="og:title" content="{html.escape(titulo)}">
<meta property="og:description" content="{html.escape(desc)}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{imagen}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Automóviles Rueda — {html.escape(datos['nombre'])} · {datos['telefono']}">
<meta name="twitter:card" content="summary_large_image">'''

ANCHO_MAX_FOTO = 1600   # px: de sobra para la galería y las hojas A4
ANCHO_MINIATURA = 480   # px: foto pequeña del folleto (2,4 cm en papel)

def reducir_fotos_web() -> int:
    """Desde el 09/10/2026 Das WeltAuto sirve las fotos a 4000 px (≈1,2 MB cada una):
    el catálogo pesaba decenas de MB en el móvil y la vista previa de impresión del
    folleto (40 fotos) se quedaba «Cargando…» en Edge/Chrome. Se reducen en el sitio
    las de web_fotos/ más anchas de ANCHO_MAX_FOTO. Las ya reducidas no se tocan."""
    from PIL import Image
    hechas = 0
    for f in WEB_FOTOS.glob("*/foto_*.jpg"):
        try:
            with Image.open(f) as im:
                if im.width <= ANCHO_MAX_FOTO:
                    continue
                alto = round(im.height * ANCHO_MAX_FOTO / im.width)
                peq = im.convert("RGB").resize((ANCHO_MAX_FOTO, alto), Image.LANCZOS)
            peq.save(f, "JPEG", quality=84, optimize=True, progressive=True)
            hechas += 1
        except Exception as e:
            print(f"    ⚠️  no se pudo reducir {f}: {e}")
    return hechas

def miniatura_web(ruta_web: str) -> str:
    """'/web_fotos/07/foto_01.jpg' → '/web_fotos/07/mini_01.jpg' (ANCHO_MINIATURA px),
    creada si falta o si la foto es más nueva. Si algo falla, la foto normal."""
    from PIL import Image
    origen = BASE_DIR / ruta_web.lstrip("/")
    destino = origen.with_name(origen.name.replace("foto_", "mini_"))
    try:
        if not destino.exists() or destino.stat().st_mtime < origen.stat().st_mtime:
            with Image.open(origen) as im:
                alto = round(im.height * ANCHO_MINIATURA / im.width)
                im.convert("RGB").resize((ANCHO_MINIATURA, alto), Image.LANCZOS).save(
                    destino, "JPEG", quality=80, optimize=True)
        return "/" + str(destino.relative_to(BASE_DIR))
    except Exception:
        return ruta_web

DIAS_ROTACION_DESTACADOS = 1   # los destacados automáticos cambian cada N días
DIAS_RECIEN_LLEGADO = 3   # novedad: llegado hace 3 días o menos; después es coche de stock

def fotos_coche(c: dict, rutas: dict) -> list:
    """Fotos web de un coche. Los de MotorFlash las traen en c["fotos"] (rutas
    web_fotos/mf-…); los de Das WeltAuto, en `rutas` por número. Usar SIEMPRE esto:
    el folleto y los destacados miraban solo `rutas` y dejaban fuera los de
    MotorFlash (el CUPRA Raval y un Arona no salían en el folleto el 14/10)."""
    if c.get("fuente") == "motorflash":
        return [f"/{f.lstrip('/')}" for f in (c.get("fotos") or [])]
    return rutas.get(c["n"], [])

def destacados_automaticos(cars: list[dict], rutas: dict, hist: dict, maximo: int = 6) -> list[dict]:
    """Destacados que se eligen SOLOS en cada actualización (los manuales de /admin/
    van siempre delante; estos rellenan hasta 3, ver el script de la portada):
      1) bajada de precio real (precio_antes_auto) o rebaja manual de rebajas.json,
         de mayor a menor descuento → "Precio rebajado";
      2) recién llegados (primera vez vistos en historial_precios.json en los últimos
         DIAS_RECIEN_LLEGADO días), del más nuevo al más antiguo → "Recién llegado";
      3) el resto: matriculación más reciente y menos km → "Recomendado por el asesor".
    Se evita repetir modelo mientras haya alternativas. Se devuelven `maximo`
    candidatos para cubrir huecos si alguno manual coincide o deja de estar disponible."""
    from datetime import date, timedelta
    try:
        rebajas_manual = json.loads((BASE_DIR / "rebajas.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        rebajas_manual = {}
    limite_llegada = (date.today() - timedelta(days=DIAS_RECIEN_LLEGADO)).isoformat()

    def fecha_mat(c):   # "06/2025" → (2025, 6)
        try:
            m, a = str(c.get("fecha", "")).split("/")
            return int(a), int(m)
        except ValueError:
            return (0, 0)

    rebajados, nuevos, resto = [], [], []
    for c in cars:
        if c.get("estado") != "Disponible" or not fotos_coche(c, rutas):
            continue
        ident = id_estable_coche(c)
        precio = _num(c.get("precio"))
        bajada = max(precio_antes_auto(c, hist) - precio, 0)
        bajada = max(bajada, int((rebajas_manual.get(ident) or {}).get("descuento") or 0))
        registros = hist.get(ident) or []
        llegada = min((r["fecha"] for r in registros), default="")
        if bajada > 0:
            rebajados.append((-bajada, ident, c, "Precio rebajado"))
        elif llegada and llegada >= limite_llegada:
            nuevos.append((llegada, ident, c, "Recién llegado"))
        else:
            a, m = fecha_mat(c)
            resto.append(((-a, -m, _num(c.get("km"))), ident, c, "Recomendado por el asesor"))
    rebajados.sort(key=lambda x: x[0])
    nuevos.sort(key=lambda x: x[0], reverse=True)
    resto.sort(key=lambda x: x[0])
    # ROTACIÓN DIARIA: antes el orden era fijo (mayor rebaja, matrícula más reciente…)
    # y salían SIEMPRE los mismos coches. Ahora cada tipo se baraja con una semilla
    # que cambia cada DIAS_ROTACION_DESTACADOS días (las dos actualizaciones del
    # mismo día dan el mismo resultado). Se mantiene la prioridad: rebajados →
    # recién llegados → resto, pero dentro de cada grupo va cambiando.
    import random
    periodo = date.today().toordinal() // DIAS_ROTACION_DESTACADOS
    for grupo in (rebajados, nuevos, resto):
        random.Random(f"destacados-{periodo}").shuffle(grupo)
    candidatos = rebajados + nuevos + resto

    elegidos, modelos = [], set()
    for paso in (1, 2):          # 1.º sin repetir modelo; 2.º lo que falte
        for _, ident, c, etiqueta in candidatos:
            if len(elegidos) >= maximo:
                break
            if any(e["id"] == ident for e in elegidos) or (paso == 1 and c["modelo"] in modelos):
                continue
            elegidos.append({"id": ident, "etiqueta": etiqueta})
            modelos.add(c["modelo"])
    return elegidos

def datos_folleto_json(cars: list[dict], rutas: dict, perfil: dict) -> str:
    """Datos del folleto imprimible de la portada (assets/folleto.js): coches
    Disponibles (los reservados no se anuncian en la puerta) ordenados por modelo
    y precio, con su primera foto, y el contacto del asesor de este perfil."""
    datos = datos_perfil(perfil)
    d = perfil.get("direccion", {})
    coches = []
    pfs = []
    hist = _cargar_historial_precios()
    for c in cars:
        if c.get("estado") != "Disponible" or not fotos_coche(c, rutas):
            continue
        _p = precio_fin.calcular(c)
        if _p:
            pfs.append(_p)
        coches.append({
            "id": id_estable_coche(c), "antes_auto": precio_antes_auto(c, hist),
            "pf": (precio_fin.calcular(c) or {}).get("pf", 0), "pf_bonif": (precio_fin.calcular(c) or {}).get("bonif", 0),
            "modelo": c["modelo"], "version": c.get("version", ""), "precio": c.get("precio", ""),
            "km": c.get("km", ""), "fecha": c.get("fecha", ""), "combustible": c.get("combustible", ""),
            "cambio": c.get("cambio", ""), "foto": miniatura_web(fotos_coche(c, rutas)[0]),
        })
    # Los más económicos primero (a igual precio, por modelo); los rebajados llevan cartel de descuento (folleto.js)
    coches.sort(key=lambda c: (_num(c["precio"]), c["modelo"]))
    asesor = {
        "nombre": datos["nombre"], "telefono": datos["telefono"], "email": datos["email"],
        "direccion": f'{d.get("calle", "")} · {d.get("cp", "")} {d.get("localidad", "")}'.strip(" ·"),
        "web": datos["dominio_pagina"].replace("https://", "").replace("http://", ""),
        "url": datos["dominio_pagina"] + "/",
    }
    return json.dumps({"asesor": asesor, "coches": coches, "pf_legal": precio_fin.pie_legal(pfs)}, ensure_ascii=False).replace("</", "<\\/")

def llegada_coche(c: dict, hist: dict) -> str:
    """Fecha (ISO) en que el coche se vio por primera vez (historial_precios.json)."""
    return min((r["fecha"] for r in hist.get(id_estable_coche(c)) or []), default="")


def es_novedad(c: dict, hist: dict) -> bool:
    """Disponible y llegado en los últimos DIAS_RECIEN_LLEGADO días."""
    from datetime import date, timedelta
    limite = (date.today() - timedelta(days=DIAS_RECIEN_LLEGADO)).isoformat()
    llegada = llegada_coche(c, hist)
    return c.get("estado") == "Disponible" and bool(llegada) and llegada >= limite


def orden_portada(cars: list[dict], hist: dict) -> list[dict]:
    """Novedades arriba: los coches disponibles que llegaron en los últimos
    DIAS_RECIEN_LLEGADO días (primera vez vistos en historial_precios.json) van
    primero, del más reciente al más antiguo; el resto conserva su orden."""
    novedades = [c for c in cars if es_novedad(c, hist)]
    novedades.sort(key=lambda c: llegada_coche(c, hist), reverse=True)   # sort estable: mismo día → orden de siempre
    ya = {id(c) for c in novedades}
    return novedades + [c for c in cars if id(c) not in ya]


ICO_FILTROS = ('<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" '
               'stroke-linecap="round" aria-hidden="true"><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/>'
               '<circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/></svg>')
NOMBRE_COMB = {"gasolina": ("Gasolina", "Petrol"), "hibrido": ("Híbrido", "Hybrid"),
               "electrico": ("Eléctrico", "Electric"), "diesel": ("Diésel", "Diesel")}


def filtros_panel_html(visibles: list[dict]) -> str:
    """Panel de filtros del catálogo (marca, precio, km, año, combustible, cambio).
    Las opciones salen de los coches publicados; el filtrado lo hace el script de
    la portada sobre los data-* de cada tarjeta."""
    from collections import Counter
    marcas = Counter((c["modelo"].split() or [""])[0] for c in visibles)
    opts_marca = "".join(f'<option value="{m}">{m} ({n})</option>' for m, n in sorted(marcas.items()))
    precios = [_num(c.get("precio")) for c in visibles]
    pasos_p = [p for p in (12000, 15000, 18000, 20000, 22000, 25000, 30000, 35000, 40000)
               if min(precios, default=0) < p < max(precios, default=0) + 1]
    opts_precio = "".join(f'<option value="{p}">{p:,} €</option>'.replace(",", ".") for p in pasos_p)
    opts_km = "".join(f'<option value="{k}">{k:,} km</option>'.replace(",", ".") for k in (10000, 25000, 50000, 75000, 100000))
    anios = sorted({anio_coche(c) for c in visibles if anio_coche(c)}, reverse=True)
    opts_anio = "".join(f'<option value="{a}">{a}</option>' for a in anios[1:])
    combs = Counter(grupo_combustible(c.get("combustible", "")) for c in visibles)
    chips_comb = "".join(
        f'<button type="button" class="rd-f-chip" data-v="{k}">{i18n_span(*NOMBRE_COMB[k])} <small>{combs[k]}</small></button>'
        for k in ("gasolina", "hibrido", "electrico", "diesel") if combs.get(k))
    cambios = Counter("automatico" if "autom" in (c.get("cambio") or "").lower() else "manual" for c in visibles)
    chips_cambio = "".join(
        f'<button type="button" class="rd-f-chip" data-v="{k}">{i18n_span(es, en)} <small>{cambios[k]}</small></button>'
        for k, es, en in (("manual", "Manual", "Manual"), ("automatico", "Automático", "Automatic")) if cambios.get(k))
    todas = '<option value="" class="rd-i18n" data-es="Todas" data-en="All" data-de="Alle">Todas</option>'
    sin = '<option value="" class="rd-i18n" data-es="Sin límite" data-en="No limit" data-de="Ohne Limit">Sin límite</option>'
    return f'''<div class="rd-filtros-velo" id="rd-filtros-velo" hidden></div>
<div class="rd-filtros-panel" id="rd-filtros-panel" hidden role="dialog" aria-modal="true" aria-label="Filtros">
  <div class="rd-filtros-cab"><strong>{i18n_span("Filtros", "Filters")}</strong><button type="button" class="rd-filtros-x" id="rd-filtros-cerrar" aria-label="Cerrar">✕</button></div>
  <div class="rd-filtros-cuerpo">
    <label class="rd-f"><span>{i18n_span("Marca", "Make")}</span><select id="f-marca">{todas}{opts_marca}</select></label>
    <label class="rd-f"><span>{i18n_span("Precio hasta", "Max price")}</span><select id="f-precio">{sin}{opts_precio}</select></label>
    <label class="rd-f"><span>{i18n_span("Kilómetros hasta", "Max mileage")}</span><select id="f-km">{sin}{opts_km}</select></label>
    <label class="rd-f"><span>{i18n_span("Año desde", "Year from")}</span><select id="f-anio">{todas}{opts_anio}</select></label>
    <div class="rd-f rd-f-ancho"><span>{i18n_span("Combustible", "Fuel")}</span><div class="rd-f-chips" data-grupo="comb">{chips_comb}</div></div>
    <div class="rd-f rd-f-ancho"><span>{i18n_span("Cambio", "Gearbox")}</span><div class="rd-f-chips" data-grupo="cambio">{chips_cambio}</div></div>
  </div>
  <div class="rd-filtros-pie">
    <button type="button" class="rd-filtros-borrar" id="rd-filtros-borrar">{i18n_span("Borrar filtros", "Clear filters")}</button>
    <button type="button" class="rd-filtros-ver" id="rd-filtros-ver">{i18n_span("Ver", "Show")} <span id="rd-filtros-ver-n">0</span> {i18n_span("coches", "cars")}</button>
  </div>
</div>'''


def build_index_html(cars: list[dict], rutas: dict[int, list[str]], perfil: dict, traducciones: dict[int, dict]) -> str:
    hist = _cargar_historial_precios()
    cars = orden_portada(cars, hist)
    recortes = recortes_vigentes(cars)
    visibles = [c for c in cars if c.get("estado") != "Retirado"]
    total_disp = sum(1 for c in visibles if c["estado"] == "Disponible")
    total_res  = sum(1 for c in visibles if c["estado"] == "No disponible")
    fichas = ficha_tecnica.cargar_fichas()
    # Versión por contenido (como asset()) para que el móvil no use un comparador.json viejo.
    v_cmp = hashlib.md5(COMPARADOR_JSON.read_bytes()).hexdigest()[:8] if COMPARADOR_JSON.exists() else "0"
    url_comparador = f"/comparador.json?v={v_cmp}"
    filtros_html = filtros_panel_html(visibles)
    tarjetas = "\n".join(
        build_card_html(
            car, hist,
            [f"/{f.lstrip('/')}" for f in car.get("fotos", [])] if car.get("fuente") == "motorflash" else rutas.get(car["n"], []),
            traducciones[car["n"]],
            recortes.get(car["n"], ""),
            fichas.get(ficha_tecnica.clave_ficha(car)),
        )
        for car in cars
        if car.get("estado") != "Retirado"
    )

    return f'''<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" content="#14110f">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Rueda Ocasión">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<script src="/pwa.js" defer></script>
<title>Coches de ocasión en Vélez-Málaga y Málaga · SEAT, CUPRA y multimarca · Automóviles Rueda</title>
<meta name="description" content="{len(visibles)} coches de ocasión y seminuevos con garantía oficial Das WeltAuto en Vélez-Málaga y Málaga (Axarquía). SEAT, CUPRA y multimarca, financiación y entrega. Automóviles Rueda.">
{og_portada_html(perfil, len(visibles))}
<link rel="canonical" href="{DOMINIO_BASE}/">
<script type="application/ld+json">{json.dumps({"@context": "https://schema.org", **jsonld_concesionario(perfil)}, ensure_ascii=False)}</script>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Oswald:wght@500;600;700&family=Work+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="{ASSET_ESTILOS}">
<script src="{ASSET_IDIOMA}"></script>
<script src="{ASSET_MOVIMIENTO}"></script>
<script src="{ASSET_EFECTOS}"></script>
</head>
<body>
<header class="rd-header">
  <div class="rd-header-brand">
    <div class="rd-marca"><strong>Automóviles Rueda</strong>{confianza_dwa.sello_html(i18n_span)}</div>
    <span class="rd-header-asesor"><em>Asesor comercial</em>{perfil["nombre"]} · <span class="rd-header-tel">{perfil["telefono"]}</span></span>
  </div>
  {header_social_html(perfil["redes"])}
  {maps_button_html(perfil["maps_url"])}
  {nav_perfil_html(perfil, "coches")}
  {lang_toggle_html()}
  <button id="rd-dark-toggle" class="rd-dark-toggle" type="button"><span id="rd-dark-label">🌙 {i18n_span("Modo oscuro", "Dark mode")}</span></button>
</header>

<div class="rd-hero">
  <div class="rd-hero-overlay"></div>
  <div class="rd-hero-copy">
    <div class="rd-hero-eyebrow">{i18n_span("Seminuevos con garantía oficial", "Certified pre-owned")}</div>
    <h1>{i18n_span("Encuentra tu", "Find your")}<br>{i18n_span("próximo coche", "next car")}</h1>
    <p>{i18n_span("Seminuevos SEAT, CUPRA y Multimarca en Vélez-Málaga, revisados, con garantía oficial y financiación a medida.", "Certified pre-owned SEAT, CUPRA and multi-brand cars in Vélez-Málaga, inspected, with official warranty and tailored financing.")}</p>
  </div>
  <div class="rd-hero-bar">
    <div class="rd-hero-count">{total_disp + total_res} {i18n_span("coches disponibles ahora", "cars available now")}</div>
    <a href="#rd-catalogo-inicio" class="rd-hero-cta">{i18n_span("Ver catálogo completo", "See full catalog")}</a>
  </div>
</div>

{resenas_html()}
<div class="rd-asesor-barra" id="rd-asesor-barra"></div>
<div class="rd-controls" id="rd-catalogo-inicio">
  <div class="rd-controls-top">
    <div class="rd-search-wrap">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
      <input class="rd-search-input" id="rd-search" type="search" placeholder="Buscar modelo..." data-es-placeholder="Buscar modelo..." data-en-placeholder="Search model..." data-de-placeholder="Modell suchen..." autocomplete="off">
    </div>
    <button type="button" class="rd-filtros-btn" id="rd-filtros-btn" aria-expanded="false" aria-controls="rd-filtros-panel">{ICO_FILTROS}{i18n_span("Filtros", "Filters")}<span class="rd-filtros-n" id="rd-filtros-n" hidden></span></button>
    <select class="rd-sort-select" id="rd-sort" aria-label="Ordenar">
      <option value="default" class="rd-i18n" data-es="Novedades primero" data-en="Newest arrivals first" data-de="Neuheiten zuerst">Novedades primero</option>
      <option value="precio-asc" class="rd-i18n" data-es="Precio: menor primero" data-en="Price: lowest first" data-de="Preis: niedrigster zuerst">Precio: menor primero</option>
      <option value="precio-desc" class="rd-i18n" data-es="Precio: mayor primero" data-en="Price: highest first" data-de="Preis: höchster zuerst">Precio: mayor primero</option>
      <option value="km-asc" class="rd-i18n" data-es="Menos kilómetros" data-en="Lowest mileage" data-de="Wenigste Kilometer">Menos kilómetros</option>
      <option value="anio-desc" class="rd-i18n" data-es="Más nuevo (año)" data-en="Newest (year)" data-de="Neuestes (Jahr)">Más nuevo (año)</option>
    </select>
  </div>
  <div class="rd-filter-tabs">
    <button class="rd-filter-btn activo" data-filter="todos">{i18n_span("Todos", "All")} ({total_disp + total_res})</button>
    <button class="rd-filter-btn" data-filter="Disponible">{i18n_span("Disponible", "Available")} ({total_disp})</button>
    <button class="rd-filter-btn" data-filter="Reservado">{i18n_span("Reservado", "Reserved")} ({total_res})</button>
    <button class="rd-filter-btn rd-filter-oferta" data-filter="oferta" hidden>{i18n_span("Ofertas", "Deals")} (<span id="rd-cnt-oferta">0</span>)</button>
    <button class="rd-filter-btn rd-filter-fav" data-filter="fav" hidden>♥ {i18n_span("Favoritos", "Saved")} (<span id="rd-cnt-fav">0</span>)</button>
  </div>
  <div class="rd-aplicados" id="rd-aplicados" hidden></div>
  <div class="rd-counter">{i18n_span("Mostrando", "Showing")} <strong id="rd-cnt">{total_disp + total_res}</strong> {i18n_span("vehículos", "vehicles")}</div>
</div>
{filtros_html}

<div class="rd-grid" id="rd-grid">
{tarjetas}
</div>
{confianza_dwa.banners_template_html(i18n_span, f"{base_perfil(perfil)}/quienes-somos/")}

<div id="rd-tray" class="rd-tray"></div>
<div id="rd-overlay" class="rd-overlay rd-cx-overlay">
  <div class="rd-cx">
    <div class="rd-cx-top">
      <h2>{i18n_span("Comparar coches · ficha completa", "Compare cars · full specs")}</h2>
      <button id="rd-overlay-close" class="rd-cx-cerrar" type="button" aria-label="Cerrar">✕</button>
    </div>
    <div class="rd-cx-tools">
      <label><input type="checkbox" id="rd-cx-dif" checked> {i18n_span("Mostrar solo lo que cambia", "Show differences only")}</label>
      <label><input type="checkbox" id="rd-cx-eq"> {i18n_span("Mostrar equipamiento completo", "Show full equipment")}</label>
      <span class="rd-cx-leyenda"><i></i>{i18n_span("Mejor dato de la comparación", "Best in comparison")}</span>
    </div>
    <div class="rd-cx-scroll" id="rd-cx-tabla"></div>
  </div>
</div>

<script>
document.addEventListener('click', e => {{
  const btn = e.target.closest('.rd-card-nav');
  if (!btn) return;
  e.preventDefault();
  e.stopPropagation();
  const media = btn.closest('.rd-card-media');
  const imgs  = [...media.querySelectorAll('.rd-card-photos img')];
  const dots  = [...media.querySelectorAll('.rd-card-dot')];
  let idx = imgs.findIndex(img => img.classList.contains('activa'));
  idx = btn.classList.contains('next')
    ? (idx + 1) % imgs.length
    : (idx - 1 + imgs.length) % imgs.length;
  imgs.forEach((img, i) => img.classList.toggle('activa', i === idx));
  dots.forEach((d, i) => d.classList.toggle('activa', i === idx));
  const contador = media.querySelector('.rd-fotos-n');
  if (contador) contador.textContent = (idx + 1) + '/' + imgs.length;
}});

// ── Buscador / filtros / orden / favoritos — opera sobre las tarjetas ya
// generadas (enlaces reales), sin re-renderizar nada por JS. ──────────
(function() {{
  const grid = document.getElementById('rd-grid');
  const cards = [...grid.querySelectorAll('.rd-card')];
  const cntEl = document.getElementById('rd-cnt');
  const emptyMsg = document.createElement('div');
  emptyMsg.className = 'rd-empty-state';
  emptyMsg.innerHTML = '<p class="rd-i18n" data-es="No hay coches con estos filtros." data-en="No cars match these filters." data-de="Keine Fahrzeuge mit diesen Filtern.">No hay coches con estos filtros.</p><button type="button" class="rd-filtros-borrar" data-borrar-todo>Borrar filtros</button>';

  let filtro = 'todos', busqueda = '', orden = 'default';
  const F = {{ marca: '', precio: 0, km: 0, anio: 0, comb: new Set(), cambio: new Set() }};

  // Favoritos: se guardan en este navegador (no hace falta cuenta)
  const FAV_KEY = 'rd_favs';
  let favs = new Set();
  try {{ favs = new Set(JSON.parse(localStorage.getItem(FAV_KEY) || '[]')); }} catch (e) {{}}
  function guardarFavs() {{ try {{ localStorage.setItem(FAV_KEY, JSON.stringify([...favs])); }} catch (e) {{}} }}
  function marcarFavs(raiz) {{
    (raiz || document).querySelectorAll('.rd-card').forEach(c => {{
      const b = c.querySelector('.rd-fav-btn'); if (!b) return;
      const on = favs.has(c.dataset.id);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.classList.toggle('activo', on);
    }});
    const vivos = cards.filter(c => favs.has(c.dataset.id)).length;
    const fb = document.querySelector('.rd-filter-fav');
    document.getElementById('rd-cnt-fav').textContent = vivos;
    fb.hidden = !vivos;
    if (!vivos && filtro === 'fav') {{ filtro = 'todos'; activarTab('todos'); }}
  }}
  window.rdMarcarFavs = marcarFavs;
  document.addEventListener('click', e => {{
    const b = e.target.closest('.rd-fav-btn');
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const id = b.closest('.rd-card').dataset.id;
    if (favs.has(id)) favs.delete(id); else favs.add(id);
    guardarFavs(); marcarFavs(); 
    b.classList.remove('latido'); void b.offsetWidth; b.classList.add('latido');
    if (filtro === 'fav') aplicar();
  }});

  function norm(str) {{
    return (str || '').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase();
  }}
  function pasa(c, sin) {{
    // `sin`: nombre del filtro a ignorar (para contar opciones)
    if (filtro !== 'todos') {{
      if (filtro === 'oferta' ? c.dataset.oferta !== '1'
          : filtro === 'fav' ? !favs.has(c.dataset.id) : c.dataset.estado !== filtro) return false;
    }}
    if (busqueda && !norm(c.dataset.buscar).includes(norm(busqueda))) return false;
    if (window.RD_UBIC_FIL && c.dataset.ubic !== window.RD_UBIC_FIL) return false;   // solo asesor (portada.js)
    if (F.marca && c.dataset.marca !== F.marca) return false;
    if (F.precio && +c.dataset.precio > F.precio) return false;
    if (F.km && +c.dataset.km > F.km) return false;
    if (F.anio && +c.dataset.anio < F.anio) return false;
    if (sin !== 'comb' && F.comb.size && !F.comb.has(c.dataset.comb)) return false;
    if (sin !== 'cambio' && F.cambio.size && !F.cambio.has(c.dataset.cambio)) return false;
    return true;
  }}
  const fmt = n => String(n).replace(/\\B(?=(\\d{{3}})+(?!\\d))/g, '.');
  const NOMBRE = {{ gasolina: 'Gasolina', hibrido: 'Híbrido', electrico: 'Eléctrico', diesel: 'Diésel', manual: 'Manual', automatico: 'Automático' }};
  function aplicados() {{
    const a = [];
    if (F.marca) a.push(['marca', F.marca]);
    if (F.precio) a.push(['precio', 'Hasta ' + fmt(F.precio) + ' €']);
    if (F.km) a.push(['km', 'Hasta ' + fmt(F.km) + ' km']);
    if (F.anio) a.push(['anio', 'Desde ' + F.anio]);
    F.comb.forEach(v => a.push(['comb:' + v, NOMBRE[v]]));
    F.cambio.forEach(v => a.push(['cambio:' + v, NOMBRE[v]]));
    return a;
  }}
  function pintarAplicados() {{
    const box = document.getElementById('rd-aplicados');
    const a = aplicados();
    box.hidden = !a.length;
    box.innerHTML = a.map(([k, t]) => '<button type="button" class="rd-aplicado" data-quitar="' + k + '">' + t + ' <span aria-hidden="true">✕</span></button>').join('')
      + (a.length > 1 ? '<button type="button" class="rd-aplicado rd-aplicado-todo" data-borrar-todo>Borrar todo</button>' : '');
    const n = document.getElementById('rd-filtros-n');
    n.hidden = !a.length; n.textContent = a.length;
  }}
  let aplicar = function() {{
    let visibles = cards.filter(c => pasa(c));
    const llegada = c => c.dataset.llegada || '';
    if (orden === 'precio-asc')  visibles.sort((a,b) => +a.dataset.precio - +b.dataset.precio);
    if (orden === 'precio-desc') visibles.sort((a,b) => +b.dataset.precio - +a.dataset.precio);
    if (orden === 'km-asc')      visibles.sort((a,b) => +a.dataset.km - +b.dataset.km);
    if (orden === 'anio-desc')   visibles.sort((a,b) => (+b.dataset.anio - +a.dataset.anio) || (+a.dataset.km - +b.dataset.km));
    if (orden === 'default')     visibles.sort((a,b) => cards.indexOf(a) - cards.indexOf(b));

    cards.forEach(c => c.style.display = 'none');
    visibles.forEach(c => {{ c.style.display = ''; grid.appendChild(c); }});
    if (emptyMsg.parentNode) emptyMsg.remove();
    if (!visibles.length) {{
      grid.appendChild(emptyMsg);
      if (window.rdAplicarIdioma) window.rdAplicarIdioma(window.rdIdiomaActual());
    }}
    cntEl.textContent = visibles.length;
    document.getElementById('rd-filtros-ver-n').textContent = visibles.length;
    // Recuento por opción (con el resto de filtros aplicados)
    document.querySelectorAll('.rd-f-chips').forEach(g => {{
      const grupo = g.dataset.grupo;
      g.querySelectorAll('.rd-f-chip').forEach(ch => {{
        const n = cards.filter(c => pasa(c, grupo) && c.dataset[grupo] === ch.dataset.v).length;
        ch.querySelector('small').textContent = n;
        ch.classList.toggle('vacio', !n && !F[grupo].has(ch.dataset.v));
      }});
    }});
    pintarAplicados();
    if (window.rdColocarBanners) window.rdColocarBanners();   // assets/confianza.js
  }}

  function activarTab(f) {{
    document.querySelectorAll('.rd-filter-btn').forEach(b => b.classList.toggle('activo', b.dataset.filter === f));
  }}
  document.querySelectorAll('.rd-filter-btn').forEach(btn => {{
    btn.addEventListener('click', () => {{ filtro = btn.dataset.filter; activarTab(filtro); aplicar(); }});
  }});
  document.getElementById('rd-search').addEventListener('input', e => {{ busqueda = e.target.value; aplicar(); }});
  document.getElementById('rd-sort').addEventListener('change', e => {{ orden = e.target.value; aplicar(); }});

  // Panel de filtros (hoja inferior en el móvil, ventana en el ordenador)
  const panel = document.getElementById('rd-filtros-panel');
  const velo = document.getElementById('rd-filtros-velo');
  const btnF = document.getElementById('rd-filtros-btn');
  function abrir(si) {{
    panel.hidden = velo.hidden = !si;
    btnF.setAttribute('aria-expanded', si ? 'true' : 'false');
    document.documentElement.classList.toggle('rd-sin-scroll', si);
  }}
  btnF.addEventListener('click', () => abrir(true));
  velo.addEventListener('click', () => abrir(false));
  document.getElementById('rd-filtros-cerrar').addEventListener('click', () => abrir(false));
  document.getElementById('rd-filtros-ver').addEventListener('click', () => {{
    abrir(false);
    document.getElementById('rd-catalogo-inicio').scrollIntoView({{ behavior: 'smooth' }});
  }});
  document.addEventListener('keydown', e => {{ if (e.key === 'Escape' && !panel.hidden) abrir(false); }});
  const sel = (id, k) => document.getElementById(id).addEventListener('change', e => {{ F[k] = k === 'marca' ? e.target.value : +e.target.value || 0; aplicar(); }});
  sel('f-marca', 'marca'); sel('f-precio', 'precio'); sel('f-km', 'km'); sel('f-anio', 'anio');
  document.querySelectorAll('.rd-f-chips').forEach(g => g.addEventListener('click', e => {{
    const ch = e.target.closest('.rd-f-chip'); if (!ch) return;
    const set = F[g.dataset.grupo], v = ch.dataset.v;
    if (set.has(v)) set.delete(v); else set.add(v);
    ch.classList.toggle('activo', set.has(v));
    aplicar();
  }}));
  function borrar(k) {{
    const [tipo, v] = k.split(':');
    if (v) {{ F[tipo].delete(v); document.querySelector('.rd-f-chips[data-grupo="' + tipo + '"] .rd-f-chip[data-v="' + v + '"]').classList.remove('activo'); return; }}
    F[tipo] = tipo === 'marca' ? '' : 0;
    document.getElementById('f-' + tipo).value = '';
  }}
  document.addEventListener('click', e => {{
    const q = e.target.closest('[data-quitar]');
    if (q) {{ borrar(q.dataset.quitar); aplicar(); return; }}
    if (e.target.closest('[data-borrar-todo]') || e.target.closest('#rd-filtros-borrar')) {{
      ['marca', 'precio', 'km', 'anio'].forEach(k => borrar(k));
      [...F.comb].forEach(v => borrar('comb:' + v)); [...F.cambio].forEach(v => borrar('cambio:' + v));
      busqueda = ''; document.getElementById('rd-search').value = '';
      aplicar();
    }}
  }});

  // ── Recordar búsqueda, filtros, orden y posición al volver atrás desde una ficha ──
  // Se guarda en sessionStorage (solo esta pestaña) y solo se restaura si la página se abre con «atrás/adelante»
  // o viniendo de una ficha de este sitio; entrando de nuevo por la portada (o desde fuera) empieza limpia.
  const ST_KEY = 'rd_estado_catalogo';
  function guardarEstado() {{
    try {{
      sessionStorage.setItem(ST_KEY, JSON.stringify({{
        filtro: filtro, busqueda: busqueda, orden: orden,
        F: {{ marca: F.marca, precio: F.precio, km: F.km, anio: F.anio, comb: [...F.comb], cambio: [...F.cambio] }},
        y: window.scrollY
      }}));
    }} catch (e) {{}}
  }}
  let volviendo = false;
  try {{
    const nav = performance.getEntriesByType('navigation')[0];
    volviendo = !!nav && nav.type === 'back_forward';
    // También al volver con el enlace «Volver al catálogo» (o el logo) de una ficha: es una navegación normal, no «atrás», pero viene de una ficha de este mismo sitio.
    if (!volviendo && document.referrer) {{
      const ref = new URL(document.referrer);
      volviendo = ref.origin === location.origin && /\/coches\//.test(ref.pathname);
    }}
  }} catch (e) {{}}
  let estadoPrevio = null;
  if (volviendo) {{
    try {{ estadoPrevio = JSON.parse(sessionStorage.getItem(ST_KEY) || 'null'); }} catch (e) {{}}
  }}
  if (estadoPrevio) {{
    filtro = estadoPrevio.filtro || 'todos'; busqueda = estadoPrevio.busqueda || ''; orden = estadoPrevio.orden || 'default';
    const g = estadoPrevio.F || {{}};
    F.marca = g.marca || ''; F.precio = g.precio || 0; F.km = g.km || 0; F.anio = g.anio || 0;
    F.comb = new Set(g.comb || []); F.cambio = new Set(g.cambio || []);
    document.getElementById('rd-search').value = busqueda;
    document.getElementById('rd-sort').value = orden;
    activarTab(filtro);
    [['f-marca', F.marca], ['f-precio', F.precio || ''], ['f-km', F.km || ''], ['f-anio', F.anio || '']].forEach(([id, v]) => {{ const el = document.getElementById(id); if (el) el.value = v; }});
    document.querySelectorAll('.rd-f-chips').forEach(gr => gr.querySelectorAll('.rd-f-chip').forEach(ch => ch.classList.toggle('activo', F[gr.dataset.grupo].has(ch.dataset.v))));
  }}
  const aplicarSinGuardar = aplicar;
  aplicar = function() {{ aplicarSinGuardar(); guardarEstado(); }};
  window.addEventListener('pagehide', guardarEstado);
  document.addEventListener('click', e => {{ if (e.target.closest('.rd-card')) guardarEstado(); }}, true);
  let scrollTimer = null;
  window.addEventListener('scroll', () => {{ clearTimeout(scrollTimer); scrollTimer = setTimeout(guardarEstado, 150); }}, {{ passive: true }});

  marcarFavs();
  aplicar();
  window.rdAplicarFiltros = aplicar; // rebajas.js lo llama al cargar las rebajas manuales
  if (estadoPrevio) {{
    // la posición se recupera varias veces: llegan después los destacados y las rebajas y mueven el contenido
    try {{ history.scrollRestoration = 'manual'; }} catch (e) {{}}
    const ir = () => window.scrollTo(0, estadoPrevio.y || 0);
    ir(); setTimeout(ir, 150); setTimeout(ir, 600); window.addEventListener('load', ir);
  }}
}})();

// ── Destacados: franja de coches marcados desde /admin/ ──────────────
(function() {{
  const PERFIL_ID = '{perfil.get("destacados_de", perfil["id"])}';   // Eva usa los de Alejandro
  // no-store: sin esto el navegador reusaba su copia hasta 10 min (max-age de
  // GitHub Pages) y los cambios hechos desde /admin/ no se veían al recargar.
  fetch('/destacados.json', {{ cache: 'no-store' }})
    .then(r => r.ok ? r.json() : {{}})
    .catch(() => ({{}}))
    .then(data => {{
      // Manuales de /admin/ primero; los automáticos (elegidos en cada actualización:
      // rebajas, recién llegados…) rellenan hasta 3. Un manual vendido/reservado se salta.
      const AUTO = {json.dumps(destacados_automaticos(cars, rutas, hist), ensure_ascii=False)};
      const manual = (data[PERFIL_ID] || []);
      const lista = manual.concat(AUTO.filter(a => !manual.some(m => m.id === a.id)));
      if (!lista.length) return;
      const grid = document.getElementById('rd-grid');
      const featured = [];
      lista.forEach(item => {{
        if (featured.length >= 3) return;
        const original = grid.querySelector('.rd-card[data-id="' + item.id + '"]');
        if (!original) return; // coche retirado del catálogo desde que se marcó → se ignora
        if (original.dataset.estado !== 'Disponible') return; // reservado/vendido desde que se marcó → se ignora
        const clone = original.cloneNode(true);
        clone.classList.add('rd-card-featured');
        const badge = document.createElement('span');
        badge.className = 'rd-badge-destacado';
        badge.textContent = item.etiqueta;
        clone.querySelector('.rd-card-media').appendChild(badge);
        featured.push(clone);
      }});
      if (!featured.length) return;
      const strip = document.createElement('section');
      strip.className = 'rd-featured-strip';
      strip.innerHTML = '<h2 class="rd-featured-title">🌟 Destacados</h2><div class="rd-featured-grid"></div>';
      strip.querySelector('.rd-featured-grid').append(...featured);
      if (window.rdActivarHoverFotos) featured.forEach(c => window.rdActivarHoverFotos(c.querySelector('.rd-card-media')));
      if (window.rdActivarPopout) featured.forEach(c => window.rdActivarPopout(c.querySelector('.rd-card-media')));
      document.querySelector('.rd-controls').insertAdjacentElement('beforebegin', strip);
      if (window.rdAplicarRebajas) window.rdAplicarRebajas();
      if (window.rdMarcarFavs) window.rdMarcarFavs(strip);
    }});
}})();

// ── Modo oscuro ────────────────────────────────────────────────────
(function() {{
  const toggle = document.getElementById('rd-dark-toggle');
  const label = document.getElementById('rd-dark-label');
  toggle.addEventListener('click', () => {{
    document.body.classList.toggle('rd-dark');
    const en = window.rdIdiomaActual && window.rdIdiomaActual() === 'en';
    label.textContent = document.body.classList.contains('rd-dark')
      ? (en ? '☀️ Light mode' : '☀️ Modo claro')
      : (en ? '🌙 Dark mode' : '🌙 Modo oscuro');
  }});
}})();

// ── Hover: recorre las fotos exteriores de la tarjeta (flechas ‹ › y
// dots ya existían; acá se suma pasar el mouse) + contador "pos/total"
// reutilizando la insignia de fotos (icono + "N/total"). ──
// Es una función (y no un forEach suelto) porque la franja de Destacados
// clona tarjetas DESPUÉS de esto, y cloneNode no copia los listeners.
window.rdActivarHoverFotos = function(media) {{
  const imgs = [...media.querySelectorAll('.rd-card-photos img')];
  const dots = [...media.querySelectorAll('.rd-card-dot')];
  const contador = media.querySelector('.rd-fotos-n');
  const total = imgs.length;
  if (total < 2) return;
  const setZone = zone => {{
    imgs.forEach((img, i) => img.classList.toggle('activa', i === zone));
    dots.forEach((d, i) => d.classList.toggle('activa', i === zone));
    if (contador) contador.textContent = (zone + 1) + '/' + total;
  }};
  // Solo con ratón de verdad: en el móvil, al tocar la flecha › el navegador
  // simula un "mousemove" justo donde está el dedo (borde derecho = última
  // foto) y luego el clic de la flecha avanzaba una → volvía a la primera.
  // Por eso en el móvil las fotos no pasaban.
  media.addEventListener('pointermove', e => {{
    if (e.pointerType !== 'mouse') return;
    if (media.classList.contains('rd-pop-activo')) return;  // el coche está "fuera" (ver efecto de abajo)
    const rect = media.getBoundingClientRect();
    const ratio = (e.clientX - rect.left) / rect.width;
    setZone(Math.min(total - 1, Math.max(0, Math.floor(ratio * total))));
  }});
  media.addEventListener('pointerleave', e => {{ if (e.pointerType === 'mouse') setZone(0); }});
  // Móvil: deslizar el dedo sobre la foto (izquierda = siguiente) también pasa fotos.
  let tx = null, ty = 0;
  media.addEventListener('touchstart', e => {{
    if (e.touches.length !== 1) {{ tx = null; return; }}
    tx = e.touches[0].clientX; ty = e.touches[0].clientY;
  }}, {{passive: true}});
  media.addEventListener('touchend', e => {{
    if (tx === null) return;
    const dx = e.changedTouches[0].clientX - tx, dy = e.changedTouches[0].clientY - ty;
    tx = null;
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.5) return;  // fue un toque o scroll vertical
    const actual = Math.max(0, imgs.findIndex(img => img.classList.contains('activa')));
    setZone(dx < 0 ? (actual + 1) % total : (actual - 1 + total) % total);
  }}, {{passive: true}});
  setZone(0);
}};
document.querySelectorAll('.rd-card-media').forEach(window.rdActivarHoverFotos);

// ── Efecto "el coche sale de la tarjeta": al entrar con el ratón en la foto,
// el coche recortado (sin fondo, ver recortar_portadas.py) aparece más grande
// y por encima de todo. En cuanto se mueve el ratón a lo largo de la foto,
// vuelve a su sitio y sigue el paso de fotos de siempre. Solo con ratón
// (en móvil no hay "pasar por encima") y respetando "reducir movimiento". ──
(function() {{
  const conRaton = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const sinAnim = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.rdActivarPopout = function() {{}};
  if (!conRaton || sinAnim) return;
  const pop = document.createElement('img');
  pop.className = 'rd-popout';
  pop.alt = '';
  pop.setAttribute('aria-hidden', 'true');
  document.body.appendChild(pop);
  let actual = null, x0 = 0, espera = null;

  function ocultar() {{
    clearTimeout(espera);
    pop.classList.remove('on');
    if (actual) actual.classList.remove('rd-pop-activo');
    actual = null;
  }}
  function mostrar(media, e) {{
    const r = media.getBoundingClientRect();
    const ancho = r.width * 1.4;
    const alto = ancho / (parseFloat(media.dataset.proporcion) || 1.8);
    pop.style.width = ancho + 'px';
    pop.style.left = (r.left + r.width / 2 - ancho / 2) + 'px';
    pop.style.top = (r.top + r.height * 0.52 - alto / 2) + 'px';
    pop.src = media.dataset.recorte;
    actual = media;
    x0 = e.clientX;
    media.classList.add('rd-pop-activo');
    const activar = () => {{ if (actual === media) pop.classList.add('on'); }};
    pop.complete ? requestAnimationFrame(activar) : (pop.onload = activar);
  }}
  window.rdActivarPopout = function(media) {{
    if (!media || !media.dataset.recorte) return;
    media.addEventListener('mouseenter', e => {{
      clearTimeout(espera);
      espera = setTimeout(() => mostrar(media, e), 120);  // no dispararlo al cruzar la tarjeta de pasada
    }});
    media.addEventListener('mousemove', e => {{
      if (actual === media && Math.abs(e.clientX - x0) > media.clientWidth * 0.2) ocultar();
      else if (actual !== media) x0 = e.clientX;
    }});
    media.addEventListener('mouseleave', ocultar);
  }};
  document.querySelectorAll('.rd-card-media').forEach(window.rdActivarPopout);
  window.addEventListener('scroll', ocultar, {{ passive: true }});
  window.addEventListener('resize', ocultar);
}})();

</script>
<script>window.RD_CMP_URL = "{url_comparador}";</script>
<script src="{ASSET_COMPARADOR}"></script>
<script src="{ASSET_CONFIANZA}"></script>
<script src="{ASSET_REBAJAS}"></script>
<script src="{ASSET_PERSONAJE}"></script>
<script id="rd-folleto-datos" type="application/json">{datos_folleto_json(cars, rutas, perfil)}</script>
<script src="{ASSET_FOLLETO}"></script>
<script src="{ASSET_ASESOR}"></script>
<script src="{ASSET_AVISOS}"></script>
<script src="{ASSET_PORTADA}"></script>
<script src="{ASSET_LEADS}"></script>
<script src="{ASSET_ENVIAR}"></script>
{footer_whatsapp_html(perfil, accesos_ocultos=(perfil["id"] == "andres"))}
{goatcounter_script_html()}
{SCRIPT_VERSION_WEB}
</body>
</html>
'''


# ── Historial de precios ─────────────────────────────────────────────────────

HISTORIAL_CAMBIOS_PRECIO_PATH = BASE_DIR / "historial_cambios_precio.json"

def _formato_eur(valor: float) -> str:
    return f"{valor:,.0f}".replace(",", ".") + "€"

def build_quienes_somos_html(perfil: dict, total_coches: int) -> str:
    """Página Quiénes somos del perfil (contenido en quienes_somos.py)."""
    datos = datos_perfil(perfil)
    canonical = f"{datos['dominio_pagina']}/quienes-somos/"
    whatsapp = (f"https://wa.me/{datos['telefono_wa']}?text=" + urllib.parse.quote(
        f"Hola {datos['nombre_corto']}, te escribo desde la web de Automóviles Rueda."))
    cuerpo = quienes_somos.cuerpo_html(i18n_span, total_coches, whatsapp, perfil["nombre"], perfil["telefono"])
    return f'''<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" content="#14110f">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Rueda Ocasión">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<script src="/pwa.js" defer></script>
<title>Quiénes somos · Automóviles Rueda — concesionario oficial SEAT, CUPRA y Das WeltAuto en Málaga</title>
<meta name="description" content="Automóviles Rueda: concesionario oficial SEAT, CUPRA y Das WeltAuto en Málaga desde 1995, con sedes en Málaga, Antequera y Vélez-Málaga y taller oficial propio.">
<link rel="canonical" href="{DOMINIO_BASE}/quienes-somos/">
<meta property="og:title" content="Quiénes somos · Automóviles Rueda">
<meta property="og:url" content="{canonical}">
<meta property="og:image" content="{DOMINIO_BASE}/assets/sedes/malaga-seat.jpg">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Oswald:wght@500;600;700&family=Work+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="{ASSET_ESTILOS}">
<script src="{ASSET_IDIOMA}"></script>
<script src="{ASSET_MOVIMIENTO}"></script>
<script src="{ASSET_EFECTOS}"></script>
</head>
<body>

<header class="rd-header">
  <div class="rd-header-brand">
    <div class="rd-marca"><strong>Automóviles Rueda</strong>{confianza_dwa.sello_html(i18n_span)}</div>
    <span class="rd-header-asesor"><em>Asesor comercial</em>{perfil["nombre"]} · <span class="rd-header-tel">{perfil["telefono"]}</span></span>
  </div>
  {header_social_html(perfil["redes"])}
  {maps_button_html(perfil["maps_url"])}
  {nav_perfil_html(perfil, "quienes")}
  {lang_toggle_html()}
</header>

{cuerpo}

{footer_whatsapp_html(perfil)}
{goatcounter_script_html()}
</body>
</html>
'''


def build_historial_precios_html(historial: list[dict], perfil: dict, fichas_por_url: dict) -> str:
    """Página con el registro permanente de cambios de precio, agrupado por
    coche — para poder ver cuándo y cuánto bajó/subió cada uno. De uso
    INTERNO: no lleva enlace desde ningún lado del catálogo público (solo
    accesible por quien tenga la URL directa) y se marca noindex para que
    no aparezca en buscadores."""
    datos = datos_perfil(perfil)
    nombre = datos["nombre"]
    telefono = datos["telefono"]

    grupos: dict[str, dict] = {}
    orden_grupos: list[str] = []
    for ev in historial:
        clave = ev.get("url") or f"{ev.get('modelo','')}_{ev.get('version','')}"
        if clave not in grupos:
            grupos[clave] = {"modelo": ev.get("modelo", ""), "version": ev.get("version", ""),
                              "url": ev.get("url", ""), "eventos": []}
            orden_grupos.append(clave)
        grupos[clave]["eventos"].append(ev)

    # Coche más recientemente cambiado primero
    orden_grupos.sort(key=lambda k: grupos[k]["eventos"][-1]["fecha_iso"], reverse=True)

    if not grupos:
        cuerpo = f'<p class="rd-hist-vacio">{i18n_span("Todavía no hay cambios de precio registrados.", "No price changes recorded yet.")}</p>'
    else:
        tarjetas = []
        for clave in orden_grupos:
            g = grupos[clave]
            eventos = sorted(g["eventos"], key=lambda e: e["fecha_iso"], reverse=True)
            ficha = fichas_por_url.get(g["url"])
            precio_actual = eventos[0]["precio_nuevo"]

            if ficha:
                titulo_html = f'<a href="{ficha["href"]}">{html.escape(g["modelo"])} {html.escape(g["version"])}</a>'
            else:
                titulo_html = (f'{html.escape(g["modelo"])} {html.escape(g["version"])} '
                                f'<span class="rd-hist-noactivo">{i18n_span("(ya no disponible)", "(no longer available)")}</span>')

            filas = []
            for ev in eventos:
                p_ant, p_act = ev["precio_anterior"], ev["precio_nuevo"]
                baja = p_act < p_ant
                signo = "▼" if baja else "▲"
                clase = "rd-hist-baja" if baja else "rd-hist-sube"
                filas.append(
                    f'<div class="rd-hist-fila"><span class="rd-hist-fecha">{ev["fecha"]}</span>'
                    f'<span class="rd-hist-precios">{_formato_eur(p_ant)} → {_formato_eur(p_act)}</span>'
                    f'<span class="{clase}">{signo} {_formato_eur(abs(p_act - p_ant))}</span></div>'
                )

            tarjetas.append(f'''<div class="rd-hist-card" data-buscar="{html.escape(_sin_acentos(g["modelo"]+" "+g["version"]))}">
    <div class="rd-hist-card-head">
      <div class="rd-hist-modelo">{titulo_html}</div>
      <div class="rd-hist-actual">{i18n_span("Precio actual", "Current price")}: <strong>{_formato_eur(precio_actual)}</strong></div>
    </div>
    <div class="rd-hist-timeline">
      {"".join(filas)}
    </div>
  </div>''')
        cuerpo = f'<div class="rd-hist-lista" id="rd-hist-lista">{"".join(tarjetas)}</div>'

    html_out = f'''<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" content="#14110f">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Rueda Ocasión">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<script src="/pwa.js" defer></script>
<title>Historial de precios · Automóviles Rueda</title>
<meta name="description" content="Registro de cambios de precio de los coches del catálogo de Automóviles Rueda.">
<meta name="robots" content="noindex, nofollow">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Oswald:wght@500;600;700&family=Work+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="{ASSET_ESTILOS}">
<script src="{ASSET_IDIOMA}"></script>
<script src="{ASSET_MOVIMIENTO}"></script>
<script src="{ASSET_EFECTOS}"></script>
</head>
<body class="rd-has-sticky">

<header class="rd-header">
  <div class="rd-header-brand">
    <div class="rd-marca"><strong>Automóviles Rueda</strong>{confianza_dwa.sello_html(i18n_span)}</div>
    <span class="rd-header-asesor"><em>Asesor comercial</em>{nombre} · <span class="rd-header-tel">{telefono}</span></span>
  </div>
  {header_social_html(perfil["redes"])}
  {maps_button_html(perfil["maps_url"])}
  {nav_perfil_html(perfil, "")}
  {lang_toggle_html()}
</header>
<a class="rd-back" href="../index.html">&#8249; {i18n_span("Volver al catálogo", "Back to catalog")}</a>

<div class="rd-hist-wrap">
  <h1 class="rd-hist-titulo">{i18n_span("Historial de precios", "Price history")}</h1>
  <p class="rd-hist-sub">{i18n_span("Cuándo y cuánto cambió el precio de cada coche.", "When and how much each car's price changed.")}</p>
  <input type="text" id="rd-hist-buscar" class="rd-hist-buscador"
         placeholder="Buscar por modelo…" data-es-placeholder="Buscar por modelo…" data-en-placeholder="Search by model…" data-de-placeholder="Nach Modell suchen…"
         oninput="document.querySelectorAll('.rd-hist-card').forEach(function(c){{c.style.display = c.dataset.buscar.includes(this.value.normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toLowerCase()) ? '' : 'none';}}, this)">
  {cuerpo}
</div>

{footer_whatsapp_html(perfil)}
{goatcounter_script_html()}
</body>
</html>
'''
    return html_out

# ── Main ─────────────────────────────────────────────────────────────────────

PRECIOS_VISTOS_JSON = BASE_DIR / "precios_vistos.json"

def registrar_cambios_precio_finales(coches: list) -> int:
    """Apunta en historial_cambios_precio.json (página "Historial de precios") TODO
    cambio de precio, también de los coches de MotorFlash: actualizar_catalogo.py
    solo compara los de Das WeltAuto, y el Qashqai (MotorFlash) bajó sin quedar
    registrado. Compara la lista FINAL con el último precio visto de cada coche
    (precios_vistos.json). Si actualizar_catalogo.py ya apuntó ese mismo cambio en
    esta corrida, no se duplica. Solo en GitHub Actions: una regeneración local con
    datos viejos no debe inventar cambios."""
    if not os.environ.get("GITHUB_ACTIONS"):
        return 0
    try:
        vistos = json.loads(PRECIOS_VISTOS_JSON.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        vistos = None   # primera vez: solo se toma la foto de precios
    try:
        eventos = json.loads(HISTORIAL_CAMBIOS_PRECIO_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        eventos = []
    def num(p):
        try:
            return int(str(p).replace(".", "").replace(",", "").split()[0])
        except (ValueError, IndexError):
            return None
    def id_url(u):
        return (_re.findall(r"(\d{6,})", u or "") or [""])[-1]
    ultimo_evento = {}
    for ev in eventos:
        ultimo_evento[id_url(ev.get("url"))] = ev
    ahora = datetime.now(ZoneInfo("Europe/Madrid"))
    nuevos, actuales = 0, {}
    for c in coches:
        precio = num(c.get("precio"))
        if not precio or c.get("estado") == "Retirado":
            continue
        ident = id_estable_coche(c)
        actuales[ident] = precio
        antes = (vistos or {}).get(ident)
        if vistos is None or antes is None or antes == precio:
            continue
        url = c.get("url") or c.get("url_motorflash", "")
        previo = ultimo_evento.get(id_url(url))
        if previo and int(previo.get("precio_nuevo", 0)) == precio:
            continue   # ya lo apuntó actualizar_catalogo.py en esta corrida
        eventos.append({
            "fecha_iso": ahora.replace(tzinfo=None).isoformat(timespec="seconds"),
            "fecha": ahora.strftime("%d/%m/%Y"), "n": c.get("n"),
            "modelo": c.get("modelo", ""), "version": c.get("version", ""), "url": url,
            "precio_anterior": float(antes), "precio_nuevo": float(precio),
        })
        nuevos += 1
    # Se conservan los precios de coches que hoy no salen (p.ej. un fallo puntual de MotorFlash)
    PRECIOS_VISTOS_JSON.write_text(json.dumps(dict(vistos or {}, **actuales), ensure_ascii=False, indent=1,
                                              sort_keys=True), encoding="utf-8")
    if nuevos:
        HISTORIAL_CAMBIOS_PRECIO_PATH.write_text(json.dumps(eventos, ensure_ascii=False, indent=2), encoding="utf-8")
    return nuevos

RESERVAS_MANUALES_JSON = BASE_DIR / "reservas_manuales.json"

def aplicar_reservas_manuales(lista: list) -> None:
    """Coches marcados como reservados A MANO desde /admin/ (reservas_manuales.json,
    {id_estable: {modelo, precio, foto, desde}}): se muestran como "Reservado" aunque
    Das WeltAuto los siga dando como disponibles (p.ej. ya no están en nuestro stock
    pero el anuncio sigue publicado por error). Dura hasta que se quita en /admin/ o
    hasta que el anuncio desaparece de DWA."""
    try:
        reservas = json.loads(RESERVAS_MANUALES_JSON.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return
    for c in lista:
        if c.get("estado") == "Disponible" and id_estable_coche(c) in reservas:
            c["estado"] = "No disponible"
            c["reserva_manual"] = True

def main():
    if not JSON_PATH.exists():
        print(f"❌  No se encontró {JSON_PATH}")
        sys.exit(1)

    coches = json.loads(JSON_PATH.read_text(encoding="utf-8"))
    todos_los_coches = json.loads(JSON_PATH.read_text(encoding="utf-8"))
    n_cambios = registrar_cambios_precio_finales(todos_los_coches)
    if n_cambios:
        print(f"💶  {n_cambios} cambio(s) de precio apuntados en el historial (incluye MotorFlash)")
    aplicar_reservas_manuales(coches)
    aplicar_reservas_manuales(todos_los_coches)
    # Los coches "Retirado" ya no están publicados en Das WeltAuto → no se publican
    coches = [c for c in coches if c.get("estado") != "Retirado"]
    print(f"✅  {len(coches)} coches cargados de datos_coches.json")

    print("📸  Copiando fotos a web_fotos/ …")
    rutas = copiar_fotos(coches)
    reducidas = reducir_fotos_web()
    if reducidas:
        print(f"    {reducidas} foto(s) reducidas a {ANCHO_MAX_FOTO} px (Das WeltAuto las sirve a 4000 px)")
    total_fotos = sum(len(v) for v in rutas.values())
    print(f"    {total_fotos} fotos copiadas")

    # Recortes de portada (efecto "el coche sale de la tarjeta"). En un proceso
    # aparte: si rembg falla o no está instalado, la web se genera igual.
    try:
        subprocess.run([sys.executable, str(BASE_DIR / "recortar_portadas.py")], timeout=900)
    except Exception as e:
        print(f"  ⚠️  Recortes de portada omitidos: {e}")

    lista_json = build_coches_lista_json(coches, rutas)
    (BASE_DIR / "coches_lista.json").write_text(versionar_fotos(lista_json), encoding="utf-8")
    print(f"  coches_lista.json generado ({len(json.loads(lista_json))} coches disponibles)")

    # Sin foto verificada = no se publica (ni en el índice ni con ficha propia).
    # Los "Retirado" se tratan aparte más abajo (ya estaban excluidos del índice).
    sin_foto = set()
    for c in coches:
        if c.get("fuente") == "motorflash":
            tiene_foto = [f for f in c.get("fotos", []) if (BASE_DIR / f).exists()]
        else:
            tiene_foto = rutas.get(c["n"])
        if not tiene_foto:
            sin_foto.add(c["n"])
    if sin_foto:
        coches = [c for c in coches if c["n"] not in sin_foto]
        print(f"  ⛔ {len(sin_foto)} coche(s) sin foto verificada, no publicado(s) en la web")

    print("🌐  Traduciendo texto libre al inglés (con caché)…")
    cache_trad = _cargar_cache_traducciones()
    tam_inicial = len(cache_trad)
    cliente_trad = _cliente_gemini_o_none()
    traducciones: dict[int, dict] = {}
    for car in todos_los_coches:
        if car["n"] in sin_foto:
            continue
        traducciones[car["n"]] = traducir_coche(car, cache_trad, cliente_trad)
    _guardar_cache_traducciones(cache_trad)
    print(f"    {len(cache_trad) - tam_inicial} coche(s) traducido(s) de nuevo, {tam_inicial} ya en caché")

    # ── Paso 1 (una sola vez, compartido entre perfiles): resolver las fotos
    # de cada coche, incluyendo el respaldo de fotos para "Retirado". ────────
    slugs_validos: set[str] = set()
    fotos_por_coche: dict[int, list[str]] = {}
    for car in todos_los_coches:
        n = car["n"]
        if n in sin_foto:
            continue  # sin foto verificada → sin ficha individual tampoco
        slug = slug_coche(car["modelo"])
        slugs_validos.add(archivo_ficha(car))

        if car.get("estado") == "Retirado":
            # Ya no se scrapea ni se copian fotos nuevas para estos. Buscar su
            # carpeta VERIFICADA en fotos/ (por número+modelo+precio, igual que
            # copiar_fotos) en vez de asumir que web_fotos/{n:02d}/ es suya — "n"
            # no es estable y esa carpeta puede ser de otro coche que la ocupó
            # en una corrida anterior.
            carpeta_vieja = find_car_folder(n, car["modelo"], car.get("precio", ""))
            fotos_src = sorted(carpeta_vieja.glob("foto_*.jpg")) if carpeta_vieja else []
            dest_retirado = WEB_FOTOS / f"{n:02d}"
            dest_retirado.mkdir(exist_ok=True)
            if fotos_src:
                fotos_urls = []
                for i, foto in enumerate(fotos_src[:8], start=1):
                    dst = dest_retirado / f"foto_{i:02d}.jpg"
                    shutil.copy2(foto, dst)
                    fotos_urls.append(f"/web_fotos/{n:02d}/{dst.name}")
            else:
                for _viejo in dest_retirado.glob("foto_*.jpg"):
                    _viejo.unlink()
                fotos_urls = []
        elif car.get("fuente") == "motorflash":
            fotos_urls = [f"/{f.lstrip('/')}" for f in car.get("fotos", []) if (BASE_DIR / f).exists()]
        else:
            fotos_urls = rutas.get(n, [])
        fotos_por_coche[n] = fotos_urls

    # Historial de precios: registro permanente (no se purga), agrupado por
    # coche en build_historial_precios_html — cargado una sola vez acá.
    historial_precios = []
    if HISTORIAL_CAMBIOS_PRECIO_PATH.exists():
        try:
            historial_precios = json.loads(HISTORIAL_CAMBIOS_PRECIO_PATH.read_text(encoding="utf-8"))
        except Exception:
            historial_precios = []
    fichas_por_url: dict[str, dict] = {}
    for car in todos_los_coches:
        n = car["n"]
        if n in sin_foto or not car.get("url"):
            continue
        slug = slug_coche(car["modelo"])
        fichas_por_url[car["url"]] = {"href": f"../coches/{archivo_ficha(car)}"}
    for car in todos_los_coches:   # coches de MotorFlash: su "url" en el historial es la de MotorFlash
        if car["n"] not in sin_foto and car.get("url_motorflash"):
            fichas_por_url[car["url_motorflash"]] = {"href": f"../coches/{archivo_ficha(car)}"}

    # ── Paso 2: generar el sitio completo (index + fichas) una vez por cada
    # perfil de asesor, en su propia carpeta de salida — compartiendo las
    # mismas fotos/CSS/JS (rutas absolutas desde la raíz del dominio). ──────
    fichas = ficha_tecnica.cargar_fichas()
    import catalogo_nuevo   # con PRUEBA = False, la portada y /coches/ las escribe él y estas fichas van a /motor/
    COMPARADOR_JSON.write_text(
        comparador.json_todos(coches, fichas, id_estable_coche, ficha_tecnica.clave_ficha), encoding="utf-8")
    print(f"📋  {sum(1 for c in todos_los_coches if fichas.get(ficha_tecnica.clave_ficha(c)))} "
          f"coche(s) con ficha técnica completa")
    def generar_sitio():
        for perfil in PERFILES:
            datos = datos_perfil(perfil)
            out_dir = datos["out_dir"]
            coches_dir = out_dir / catalogo_nuevo.FICHAS
            coches_dir.mkdir(parents=True, exist_ok=True)

            for car in todos_los_coches:
                n = car["n"]
                if n in sin_foto:
                    continue
                slug = slug_coche(car["modelo"])
                html_coche = build_coche_html(car, fotos_por_coche[n], perfil, traducciones[n],
                                              fichas.get(ficha_tecnica.clave_ficha(car)),
                                              similares_html(car, todos_los_coches, fotos_por_coche, sin_foto))
                (coches_dir / archivo_ficha(car)).write_text(catalogo_nuevo.ficha_motor(versionar_fotos(html_coche)), encoding="utf-8")
                # Ya no se generan las redirecciones antiguas por número (06-cupra-formentor.html):
                # "n" cambia y llevaban a OTRO coche del mismo modelo. Esos enlaces caen ahora en
                # 404.html, que enseña los coches de ese modelo.

            archivadas = 0
            for f in coches_dir.glob("*.html"):
                if f.name not in slugs_validos:
                    if not perfil["carpeta"]:   # el coche es el mismo en los dos perfiles: se apunta una vez
                        vendidos.registrar_desde_html(registro_vendidos, f)
                    f.unlink()
                    archivadas += 1
            if archivadas:
                print(f"  {archivadas} ficha(s) huérfana(s) eliminada(s) de {coches_dir} (coche ya no existe)")

            if not catalogo_nuevo.PRUEBA:
                continue
            html_index = build_index_html(coches, rutas, perfil, traducciones)
            (out_dir / "index.html").write_text(versionar_fotos(html_index), encoding="utf-8")
            print(f"  index.html regenerado para {perfil['nombre']} en {out_dir}")

            hist_dir = out_dir / "historial-precios"
            hist_dir.mkdir(parents=True, exist_ok=True)
            html_historial = build_historial_precios_html(historial_precios, perfil, fichas_por_url)
            (hist_dir / "index.html").write_text(html_historial, encoding="utf-8")

            qs_dir = out_dir / "quienes-somos"
            qs_dir.mkdir(parents=True, exist_ok=True)
            disponibles = sum(1 for c in coches if c.get("estado") == "Disponible")
            (qs_dir / "index.html").write_text(build_quienes_somos_html(perfil, disponibles), encoding="utf-8")


    if not catalogo_nuevo.PRUEBA:
        catalogo_nuevo.estrenar(sys.modules[__name__])
    registro_vendidos = vendidos.cargar()
    generar_sitio()
    vendidos.guardar(registro_vendidos)

    # 404.html (GitHub Pages la sirve para cualquier dirección que no existe):
    # coche vendido → "ya se ha vendido" + similares; publicado con otra dirección → su ficha.
    disponibles_404 = [{
        "archivo": archivo_ficha(c), "modelo": c["modelo"], "version": c.get("version", ""),
        "precio": c.get("precio", ""), "km": c.get("km", ""), "fecha": c.get("fecha", ""),
        "combustible": c.get("combustible", ""), "foto": (fotos_por_coche.get(c["n"]) or [""])[0],
    } for c in todos_los_coches if c["n"] not in sin_foto and c.get("estado") == "Disponible"]
    asesores_404 = {}
    for perfil in PERFILES:
        d = datos_perfil(perfil)
        asesores_404[perfil["carpeta"] or ""] = {"nombre_corto": d["nombre_corto"], "telefono_wa": d["telefono_wa"]}
    (BASE_DIR / "version.json").write_text(json.dumps({"build": BUILD_ID}), encoding="utf-8")
    (BASE_DIR / "404.html").write_text(
        vendidos.build_404_html(disponibles_404, vendidos.cargar(), asesores_404), encoding="utf-8")
    print(f"  404.html: {len(disponibles_404)} coches para «similares», {len(vendidos.cargar())} vendidos registrados")

    # Alemán: los textos que aún no estaban en traducciones_de.json se han
    # mostrado en inglés en esta pasada. Se traducen ahora de golpe y, si hubo
    # alguno, se vuelve a generar el sitio para que salgan ya en alemán.
    if aleman.PENDIENTES:
        print(f"🇩🇪  {len(aleman.PENDIENTES)} texto(s) nuevos para traducir al alemán…")
        hechos = aleman.traducir_pendientes(cliente_trad)
        print(f"    {hechos} traducido(s)")
        if hechos:
            COMPARADOR_JSON.write_text(
                comparador.json_todos(coches, fichas, id_estable_coche, ficha_tecnica.clave_ficha), encoding="utf-8")
            generar_sitio()

    # Catálogo nuevo. En pruebas, si falla la web de siempre no se entera. Cuando ya es la web, un fallo para la
    # actualización: se queda publicada la anterior, completa, y llega el correo de error.
    try:
        subprocess.run([sys.executable, str(BASE_DIR / "recortar_nuevos.py")], timeout=600)
        catalogo_nuevo.generar(sys.modules[__name__], coches, [c for c in todos_los_coches if c["n"] not in sin_foto],
                               fotos_por_coche, traducciones, fichas)
    except Exception as e:
        if not catalogo_nuevo.PRUEBA:
            raise
        print(f"  ⚠️  Catálogo nuevo no generado: {type(e).__name__}: {e}")

    escribir_sitemap_y_robots([c for c in todos_los_coches if c["n"] not in sin_foto])
    print(f"  {len(todos_los_coches)} fichas individuales generadas por perfil")
    print()
    print("  Listo. Sube index.html, coches/, alejandro/, eva/ y web_fotos/ a GitHub Pages para compartirlo.")

if __name__ == "__main__":
    main()
