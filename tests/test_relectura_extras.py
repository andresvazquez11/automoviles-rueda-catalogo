"""Un anuncio de DWA guardado sin extras se vuelve a leer hasta que los publique."""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import ficha_tecnica as ft  # noqa: E402


class Relectura(unittest.TestCase):
    def corre(self, guardada, leida):
        car = {"n": 1, "modelo": "SEAT Ibiza", "version": "Style", "km": "10", "url": "/coche/220145007", "estado": "Disponible"}
        k, h = ft.clave_ficha(car), ft._huella(car)
        base = {"fuente": "dwa", "gen": {}, "dims": {}, "serie": {}, "huella": h, "en": {"a": "b"}}
        with tempfile.TemporaryDirectory() as d:
            dat, fic = Path(d, "d.json"), Path(d, "f.json")
            dat.write_text(json.dumps([car])); fic.write_text(json.dumps({k: {**base, "extras": guardada}}))
            pedidas = []

            async def baja(p):
                pedidas.extend(p)
                return {} if leida is None else {k: {**base, "en": {}, "extras": leida}}
            with mock.patch.multiple(ft, DATOS_PATH=dat, FICHAS_PATH=fic, _descargar=baja,
                                     _cliente_gemini=lambda: None, traducir=lambda f, c: {}):
                ft.main()
            return len(pedidas), json.loads(fic.read_text())[k]

    def test_con_extras_no_se_relee(self):
        self.assertEqual(self.corre({"Confort": ["Techo"]}, None)[0], 0)

    def test_aparecen(self):
        n, f = self.corre({}, {"Confort": ["Techo"]})
        self.assertEqual((n, f["extras"]), (1, {"Confort": ["Techo"]}))

    def test_sigue_sin_extras_o_falla_y_no_se_pierde_nada(self):
        for leida in ({}, None):
            n, f = self.corre({}, leida)
            self.assertEqual((n, f["en"]), (1, {"a": "b"}))


if __name__ == "__main__":
    unittest.main()
