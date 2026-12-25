import tempfile, unittest
from pathlib import Path
from unittest import mock
import actualizar_catalogo as ac

def coches(n, estado="Disponible"):
    return [{"n": i, "modelo": "SEAT Ibiza", "precio": f"1{i}.000", "estado": estado} for i in range(1, n + 1)]

class Lectura(unittest.TestCase):
    def test_vacia_o_a_medias_no_es_fiable(self):
        self.assertFalse(ac.lectura_fiable(coches(52), []))
        self.assertFalse(ac.lectura_fiable(coches(52), coches(25)))
        self.assertFalse(ac.lectura_fiable([], []))
    def test_normal_es_fiable(self):
        self.assertTrue(ac.lectura_fiable(coches(52), coches(54)))
        self.assertTrue(ac.lectura_fiable(coches(52), coches(26)))
        self.assertTrue(ac.lectura_fiable(coches(52) + coches(40, "Retirado"), coches(45)))
    def test_para_sin_tocar_nada(self):
        with self.assertRaises(SystemExit) as e:
            ac.parar_por_lectura_fallida(0, 52)
        self.assertEqual(e.exception.code, 1)

class Fotos(unittest.TestCase):
    def test_recupera_la_ultima_y_solo_lo_publicado(self):
        with tempfile.TemporaryDirectory() as t, mock.patch.object(ac, "PHOTOS_DIR", Path(t)):
            arch = Path(t) / "_archivo_carpetas_viejas"; arch.mkdir()
            cs = coches(3); cs[1]["estado"] = "Retirado"
            nom = lambda c, e: ac.nombre_carpeta(c["n"], c["modelo"], c["precio"], e)
            for i, sufijo, txt in ((0, "", "vieja"), (0, " (2026-12-25 #1)", "buena"), (1, "", "x"), (2, "", "archivo")):
                d = arch / (nom(cs[i], "Retirado") + sufijo); d.mkdir(); (d / "foto_01.jpg").write_text(txt)
            ya = Path(t) / nom(cs[2], "Disponible"); ya.mkdir(); (ya / "foto_01.jpg").write_text("actual")
            self.assertEqual(ac.recuperar_fotos_archivadas(cs), 1)
            self.assertEqual((Path(t) / nom(cs[0], "Disponible") / "foto_01.jpg").read_text(), "buena")
            self.assertEqual((ya / "foto_01.jpg").read_text(), "actual")
            self.assertTrue((arch / nom(cs[1], "Retirado")).exists())

if __name__ == "__main__":
    unittest.main()
