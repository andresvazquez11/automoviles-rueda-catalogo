#!/bin/bash
# Lo que genera la actualización automática (única lista: la usan los dos trabajos de actualizar-catalogo.yml).
# «git add» falla entero si una ruta no existe, por eso se añade una a una y solo si existe o existía.
for p in index.html web_fotos coches assets alejandro eva nueva motor panel folleto recursos historial compras estadisticas stock \
         historial-precios quienes-somos comparador.json datos.js idiomas.js historial.json folleto.json \
         datos_coches.json historial_precios.json coches_lista.json traducciones_cache.json \
         historial_cambios_precio.json fichas_tecnicas.json recortes.json recortes_nuevos.json \
         sitemap.xml robots.txt pruebas.json traducciones_de.json 404.html vendidos.json \
         precios_vistos.json version.json; do
  if [ -e "$p" ] || [ -n "$(git ls-files -- "$p" | head -1)" ]; then git add -A -- "$p"; fi
done
