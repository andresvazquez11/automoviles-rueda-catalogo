"""El catálogo nuevo enseña lo mismo que las fichas de siempre y nada privado. Vale en pruebas (/nueva/) y ya publicado.
Ejecutar después de generar:  python3 -m unittest tests.test_catalogo_nuevo"""
import html, json, re, shutil, subprocess, unittest
from pathlib import Path

RAIZ = Path(__file__).parent.parent
leer = lambda p: p.read_text(encoding="utf-8")
PRUEBA = "\nPRUEBA = True" in leer(RAIZ / "catalogo_nuevo.py")
NUEVA = RAIZ / "nueva" if PRUEBA else RAIZ
VIEJAS = "coches" if PRUEBA else "motor"
ASESORES = ("", "alejandro", "eva")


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

    @unittest.skipUnless(PRUEBA, "la portada anterior ya no se genera")
    def test_mismos_coches_y_datos(self):
        viejos = {c["id"]: c for c in tarjetas()}
        self.assertEqual(set(viejos), set(self.datos))
        for i, v in viejos.items():
            n = self.datos[i]
            for k in v:
                self.assertEqual(v[k], len(n["fotos"]) if k == "nfotos" else n[k], f"{i} {k}")

    def test_mismas_fichas_para_cada_asesor(self):
        for a in ASESORES:
            self.assertEqual({f.name for f in (RAIZ / a / VIEJAS).glob("*.html")}, {f.name for f in (NUEVA / a / "coches").glob("*.html")})

    def test_cabeceras_iguales(self):
        """Lo que leen Google y WhatsApp: título, descripción, imagen, dirección oficial y datos del coche."""
        for a in ASESORES:
            for f in (RAIZ / a / VIEJAS).glob("*.html"):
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
        for f in (RAIZ / VIEJAS).glob("*.html"):
            v, n = leer(f), leer(NUEVA / "coches" / f.name)
            if "Vendido" in re.search(r"<title>(.*?)</title>", v)[1]:
                continue
            for r in (r'class="ft-card[^"]*"', r'class="rd-video"', r"<blockquote", r'class="ft-chip"', r'class="rd-dwa-chip"', r'id="rd-fin-ejemplo"'):
                self.assertEqual(len(re.findall(r, v)), len(re.findall(r, n)), f"{f.name} {r}")

    def test_nada_privado(self):
        """En lo que se publica sin contraseña no hay matrículas, costes ni datos de clientes."""
        mal = re.compile(r"(?-i:\b\d{4} ?[BCDFGHJKLMNPRSTVWXYZ]{3}\b)|bastidor|margen final|precio de compra|vn_clave|\bPFF\b", re.I)
        dentro = [NUEVA / n for n in ("index.html", "datos.js", "idiomas.js", "historial.json", "folleto/index.html", "panel/index.html")]
        for a in ASESORES:
            dentro += [NUEVA / a / n / "index.html" for n in ("", "quienes-somos", "historial-precios", "folleto")] + list((NUEVA / a / "coches").glob("*.html"))
        for f in dentro:
            m = mal.search(leer(f))
            self.assertIsNone(m, f"{f.relative_to(RAIZ)}: {m and m[0]}")
        # Los programas del Panel sí hablan de márgenes; lo que no pueden llevar es ningún dato
        for f in (RAIZ / "assets/nueva").glob("*.*"):
            m = re.search(r"\b\d{4} ?[BCDFGHJKLMNPRSTVWXYZ]{3}\b|\b(?:VSS|VF1|WVW|TMB)[A-Z0-9]{14}\b|(?<![\d.])[67]\d{8}(?!\d)", leer(f))
            self.assertIsNone(m, f"{f.name}: {m and m[0]}")
        c = json.loads(leer(NUEVA / "panel/base.enc.json"))
        self.assertEqual({"s", "i", "c", "n"}, set(c), "los datos del Panel tienen que ir cifrados")

    @unittest.skipUnless(shutil.which("node"), "sin node")
    def test_programas_sin_choques(self):
        """Los archivos de una misma página comparten nombres: juntos no pueden repetir ninguno."""
        n = lambda *a: "\n;".join(leer(RAIZ / "assets" / f"{x}.js") for x in a)
        web = n("nueva/base", "nueva/catalogo", "nueva/mas", "nueva/contacta", "nueva/arranque", "leads", "asesor", "avisos", "escaner", "nueva/almacen", "nueva/buscador", "nueva/ase", "nueva/calcula")
        panel = n("nueva/base", "leads", "asesor", "avisos", "escaner", "nueva/almacen", "nueva/buscador", "nueva/entra-panel", "nueva/panel", "nueva/zonas", "nueva/informes")
        for t in (web, panel):
            r = subprocess.run(["node", "--check", "-"], input=t, text=True, capture_output=True)
            self.assertEqual(0, r.returncode, r.stderr[-400:])

    def test_fotos_de_los_estilos(self):
        """Toda imagen que pide una hoja de estilos existe (faltó la foto de fondo del Panel)."""
        for f in (RAIZ / "assets/nueva").glob("*.css"):
            for u in re.findall(r"url\(['\"]?([^)'\"]+)", leer(f)):
                if not u.startswith(("data:", "#", "http")):
                    d = (RAIZ / u.lstrip("/")) if u.startswith("/") else f.parent / u
                    self.assertTrue(Path(str(d).split("?")[0]).exists(), f"{f.name}: {u}")

    def test_historial_de_precios_solo_asesor(self):
        """El cliente no lo ve: ni botón, ni hoja, ni texto en la dirección antigua."""
        for n in ("base", "catalogo", "mas", "contacta", "arranque"):
            self.assertNotIn("Historial de precios", leer(RAIZ / f"assets/nueva/{n}.js"))
        self.assertIn("Historial de precios", leer(RAIZ / "assets/nueva/ase.js"))
        for a in ASESORES:
            for p in ("index.html", "historial-precios/index.html"):
                self.assertNotIn("Historial de precios", leer(NUEVA / a / p))

    def test_buscadores(self):
        for f in [NUEVA / "panel/index.html", *(RAIZ.glob("motor/*.html"))]:
            self.assertIn('content="noindex', leer(f))
        if PRUEBA:
            for f in NUEVA.rglob("*.html"):
                self.assertIn('content="noindex', leer(f))
                self.assertNotIn("goatcounter.com", leer(f))
            self.assertNotIn("/nueva/", leer(RAIZ / "sitemap.xml"))
        else:
            for f in [RAIZ / "index.html", *(RAIZ / "coches").glob("*.html")]:
                self.assertNotIn("noindex", leer(f).split("</head>")[0])
                self.assertIn("goatcounter.com", leer(f))

    @unittest.skipIf(PRUEBA, "solo al publicarse")
    def test_direcciones_antiguas(self):
        for n in ("historial", "compras", "estadisticas", "stock"):
            self.assertIn("/panel/", leer(RAIZ / n / "index.html"))
        for n in ("clientes", "comparativa", "nuevos"):
            self.assertIn('"s": "', leer(RAIZ / n / "index.html"), "sigue cifrada")

    def test_fichas_sin_sello_de_version(self):
        """El sello cambia en cada pasada: en las fichas haría que el robot reescribiera las 174 cada vez."""
        for f in [f for a in ASESORES for f in (NUEVA / a / "coches").glob("*.html")]:
            self.assertNotIn("rd_recarga_", leer(f))

    def test_archivos_enlazados_existen(self):
        t = leer(NUEVA / "datos.js") + leer(NUEVA / "index.html") + leer(NUEVA / "eva/index.html")
        for r in set(re.findall(r'"/((?:web_fotos|assets|nueva|icons)/[^"?]+\.\w+)', t)):
            self.assertTrue((RAIZ / r).exists(), r)
            if r.endswith("_v.webp"):
                self.assertTrue((RAIZ / r.replace("_v.", "_s.")).exists(), r)


if __name__ == "__main__":
    unittest.main()
