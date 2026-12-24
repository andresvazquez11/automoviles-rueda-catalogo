# Web nueva · Paso 1: catálogo y fichas

**Objetivo:** catálogo por modelos y fichas nuevas, publicables en `/nueva/` sin tocar la web actual.

**Cómo:** `catalogo_nuevo.py` se ejecuta al final de `generar_web.py` y usa sus mismas funciones (precios, etiquetas, traducciones, bloques de la ficha). Si falla, avisa y la web actual sale igual. `PRUEBA = True` = dirección `/nueva/`, sin buscadores ni estadísticas; el paso 5 lo cambia.

## Reglas
- Nada privado en `/nueva/`: ni matrícula, ni costes, ni margen, ni herramientas de asesor (paso 2).
- Coches sin inclinar, sin franja roja. Rebajas detrás del coche.
- 5 toques en el nombre: sin botón ni pista. Hasta el paso 2 no hace nada.
- Mismos nombres de archivo de ficha que hoy; `canonical` siempre a `/coches/…`.
- Se respetan favoritos e idioma ya guardados en el móvil del cliente (`rd_favs` y la clave de `idioma.js`).

## Piezas
| Archivo | Qué hace |
|---|---|
| `catalogo_nuevo.py` | Datos de los coches + portada y fichas de los 3 asesores |
| `recortar_nuevos.py` | Recorte y sombra (`web_fotos/nueva/`). En Mac, Vision; en GitHub, a partir del recorte de siempre |
| `assets/nueva/*.js, *.css` | Pantallas |
| `tests/test_catalogo_nuevo.py` | Compara con la web actual y busca datos privados |

## Tareas
- [x] 1. Recortes con registro por huella de la foto
- [x] 2. Datos y páginas (portada y fichas × 3 asesores)
- [x] 3. Pantallas: enlaces de verdad, botón «Atrás» del móvil, dirección propia de cada ficha
- [x] 4. Pruebas: mismos coches, precios, «antes», financiado, km, estado y archivos que la web actual

## Casos que más pueden fallar (con prueba)
- Coche sin recorte: sale su foto, no un hueco.
- Coche vendido con enlace compartido: lo dice y enseña parecidos.
- «Atrás» del móvil cierra la ficha en vez de salir de la web.
- Sin ninguna oferta, o con rebaja puesta a mano en `/admin/`.
- Coche sin ficha técnica o sin ejemplo de financiación.
