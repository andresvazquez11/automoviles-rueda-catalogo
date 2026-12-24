"""El catálogo nuevo (/nueva/) enseña lo mismo que la web actual y nada privado.
Ejecutar después de generar:  python3 -m unittest tests.test_catalogo_nuevo"""
import html, json, re, unittest
from pathlib import Path

RAIZ = Path(__file__).parent.parent
NUEVA = RAIZ / "nueva"
ASESORES = ("", "alejandro", "eva")
leer = lambda p: p.read_text(encoding="utf-8")


def tarjetas():
    for t in re.findall(r'<a class="rd-card".*?</a>', leer(RAIZ / "index.html"), re.S):
        a = {k: html.unescape(v) for k, v in re.findall(r'data-([a-z-]+)="([^"]*)"', t.split(">", 1)[0])}
        pf = re.search(r'rd-card-pf">([\d.]+)', t)
        yield {"id": a["id"], "modelo": a["modelo"].replace("Leon", "León"), "precio": int(a["precio"]), "antes": int(a["antes-auto"]),
               "km": int(a["km"]), "estado": a["estado"], "anio": a["anio"], "pf": int(pf[1].replace(".", "")) if pf else 0,
               "novedad": "novedad" in t, "archivo": re.search(r'href="coches/([^"]+)', t)[1], "nfotos": len(re.findall(r"<img src=\"/web_fotos", t))}


class CatalogoNuevo(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        t = leer(NUEVA / "datos.js")
        cls.datos = {c["id"]: c for c in json.loads(t[t.index("["):t.rindex(";")])}

    def test_mismos_coches_y_datos(self):
        viejos = {c["id"]: c for c in tarjetas()}
        self.assertEqual(set(viejos), set(self.datos))
        for i, v in viejos.items():
            n = self.datos[i]
            for k in v:
                self.assertEqual(v[k], len(n["fotos"]) if k == "nfotos" else n[k], f"{i} {k}")

    def test_mismas_fichas_para_cada_asesor(self):
        for a in ASESORES:
            self.assertEqual({f.name for f in (RAIZ / a / "coches").glob("*.html")}, {f.name for f in (NUEVA / a / "coches").glob("*.html")})

    def test_cabeceras_iguales(self):
        """Lo que leen Google y WhatsApp: título, descripción, imagen, dirección oficial y datos del coche."""
        for a in ASESORES:
            for f in (RAIZ / a / "coches").glob("*.html"):
                v, n = leer(f), leer(NUEVA / a / "coches" / f.name)
                for r in (r"<title>(.*?)</title>", r'property="og:title" content="(.*?)">', r'property="og:image" content="([^"?]*)', r'property="og:url" content="(.*?)"', r'rel="canonical" href="(.*?)"', r'(?s)ld\+json">(.*?)</script>'):
                    x, y = re.search(r, v), re.search(r, n)
                    self.assertEqual(html.unescape(x[1]) if x else None, html.unescape(y[1]) if y else None, f"{a}/{f.name} {r}")

    def test_cada_asesor_con_su_telefono(self):
        tel = {"": "610029056", "alejandro": "685907741", "eva": "665932860"}
        for a in ASESORES:
            for f in [NUEVA / a / "index.html", *(NUEVA / a / "coches").glob("*.html")]:
                self.assertLessEqual(set(re.findall(r"wa\.me/34(\d{9})", leer(f))), {tel[a]}, f)

    def test_bloques_de_la_ficha(self):
        """Todo lo que la ficha actual cuenta del coche sigue estando."""
        for f in (RAIZ / "coches").glob("*.html"):
            v, n = leer(f), leer(NUEVA / "coches" / f.name)
            if "Vendido" in re.search(r"<title>(.*?)</title>", v)[1]:
                continue
            for r in (r'class="ft-card[^"]*"', r'class="rd-video"', r"<blockquote", r'class="ft-chip"', r'class="rd-dwa-chip"', r'id="rd-fin-ejemplo"'):
                self.assertEqual(len(re.findall(r, v)), len(re.findall(r, n)), f"{f.name} {r}")

    def test_nada_privado(self):
        mal = re.compile(r"(?-i:\b\d{4} ?[BCDFGHJKLMNPRSTVWXYZ]{3}\b)|bastidor|margen final|precio de compra|vn_clave|rd_asesor|workers\.dev|\bPFF\b", re.I)
        for f in [*NUEVA.rglob("*.*"), *(RAIZ / "assets/nueva").glob("*.*")]:
            if f.is_file():
                m = mal.search(leer(f))
                self.assertIsNone(m, f"{f.relative_to(RAIZ)}: {m and m[0]}")

    def test_en_pruebas_no_sale_en_buscadores(self):
        for f in NUEVA.rglob("*.html"):
            t = leer(f)
            self.assertIn('content="noindex"', t)
            self.assertNotIn("goatcounter.com", t)
        self.assertNotIn("/nueva/", leer(RAIZ / "sitemap.xml"))

    def test_fichas_sin_sello_de_version(self):
        """El sello cambia en cada pasada: en las fichas haría que el robot reescribiera las 174 cada vez."""
        for f in NUEVA.rglob("coches/*.html"):
            self.assertNotIn("rd_recarga_", leer(f))

    def test_archivos_enlazados_existen(self):
        t = leer(NUEVA / "datos.js") + leer(NUEVA / "index.html") + leer(NUEVA / "eva/index.html")
        for r in set(re.findall(r'"/((?:web_fotos|assets|nueva|icons)/[^"?]+\.\w+)', t)):
            self.assertTrue((RAIZ / r).exists(), r)
            if r.endswith("_v.webp"):
                self.assertTrue((RAIZ / r.replace("_v.", "_s.")).exists(), r)


if __name__ == "__main__":
    unittest.main()
