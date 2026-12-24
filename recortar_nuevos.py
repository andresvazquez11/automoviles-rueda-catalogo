"""
recortar_nuevos.py
==================
Coche recortado con borde limpio y sombra propia, para el catálogo nuevo (catalogo_nuevo.py).

- Guarda web_fotos/nueva/{id}_v.webp (coche) y {id}_s.webp (sombra); id = ID estable del anuncio.
- recortes_nuevos.json: {id: {hash, metodo}}. Solo se rehace si cambia la foto de portada.
- metodo "mac": recortador de macOS (Vision), el bueno. metodo "basico": donde no hay Mac (GitHub), a partir
  del recorte de recortar_portadas.py. La próxima vez que se ejecute en un Mac, los "basico" se rehacen.
- Sin OpenCV o sin recorte: no se guarda nada y el catálogo enseña la foto normal de ese coche.
"""
from __future__ import annotations

import hashlib, json, platform, shutil, subprocess, sys, tempfile
from pathlib import Path

try:
    import cv2
    import numpy as np
except ImportError:
    cv2 = None

import recortar_portadas as RP

BASE_DIR = Path(__file__).parent
DESTINO = BASE_DIR / "web_fotos" / "nueva"
REGISTRO = BASE_DIR / "recortes_nuevos.json"
SUBE = 0          # inclinar el coche: probado y descartado por Andrés. No volver a activarlo.
ANCHO = 1000
INTENTOS = 3      # veces que se prueba el recortador bueno con la misma foto antes de dejar el sencillo


def cargar_registro() -> dict:
    try:
        return json.loads(REGISTRO.read_text(encoding="utf-8"))
    except Exception:
        return {}


def antigua(foto, rec):
    """La máscara antigua, colocada en su sitio sobre la foto."""
    im = cv2.imread(str(rec), cv2.IMREAD_UNCHANGED); a = im[..., 3]
    if a.shape[1] > foto.shape[1]: return None
    best = None
    for e in {1.0, foto.shape[1] / 1600}:
        g = cv2.resize(im, None, fx=e, fy=e) if e != 1 else im
        if g.shape[0] > foto.shape[0]: continue
        m = (g[..., 3] > 200).astype(np.uint8)
        q = cv2.matchTemplate(foto, g[..., :3], cv2.TM_SQDIFF, mask=cv2.merge([m] * 3)); v, _, p, _ = cv2.minMaxLoc(q); v /= m.sum()
        if best is None or v < best[0]: best = (v, p, g[..., 3])
    if not best or best[0] > 400: return None
    s = np.zeros(foto.shape[:2], np.uint8); (x, y), b = best[1], best[2]; s[y:y + b.shape[0], x:x + b.shape[1]] = b
    return s

def hueco(a):
    """Bocados: lo que falta para la silueta suave del techo (cierre morfológico grande)."""
    b = (a > 128).astype(np.uint8); k = a.shape[1] // 14 | 1
    return cv2.morphologyEx(cv2.copyMakeBorder(b, k, k, k, k, cv2.BORDER_CONSTANT), cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))[k:-k, k:-k] - b

BIEN = 'dwa-203846677'      # Ibiza blanco con la trasera bien recortada: sirve de plantilla
def trasera(T, tmp, ver=None):
    """Ibiza blancos: la chapa entre la ventanilla trasera y el piloto se confunde con la pared y el recortador se la come.
    Se encaja la trasera del Ibiza bueno (ECC, afín) sobre la del malo y se añade solo ese trozo."""
    cl = cv2.createCLAHE(4, (6, 6)); F = {i: f for i, f, _, m in T if m.endswith('Ibiza')}
    if BIEN not in F: return print('falta el Ibiza plantilla', BIEN)
    def trozo(i):
        im = cv2.imread(str(F[i])); a = cv2.resize(cv2.imread(str(tmp / f'{i}.png'), 0), im.shape[1::-1]); x, y, w, h = cv2.boundingRect((a > 128).astype(np.uint8))
        x0, y0, x1, y1 = max(0, x - w // 14), max(0, y - h // 10), x + int(w * .42), y + int(h * .52); e = 400 / (x1 - x0); t = (400, round((y1 - y0) * e))
        return im, a, (x0, y0, x1, y1), cv2.GaussianBlur(cl.apply(cv2.cvtColor(cv2.resize(im[y0:y1, x0:x1], t, interpolation=cv2.INTER_AREA if e < 1 else cv2.INTER_CUBIC), cv2.COLOR_BGR2GRAY)), (0, 0), 1.2), cv2.resize(a[y0:y1, x0:x1], t)
    _, _, _, gb, ab = trozo(BIEN)
    for i in F:
        if i == BIEN: continue
        im, a, (x0, y0, x1, y1), g, am = trozo(i); M = np.float32([[1, 0, 0], [0, 1, 0]])
        try:
            for s in (9, 5): c, M = cv2.findTransformECC(g, gb, M, cv2.MOTION_AFFINE, (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 200, 1e-5), None, s)
        except cv2.error: continue
        w = cv2.warpAffine(ab, M, g.shape[1::-1], flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP)
        f = ((w > 128) & (am <= 128)).astype(np.uint8); f[int(g.shape[0] * .56):] = 0; f[:, 185:] = 0
        if f.sum() < 400 or c < .8: continue
        z = np.where(cv2.dilate(f, np.ones((5, 5), np.uint8)) > 0, w, 0).astype(np.uint8); z = cv2.resize(z, (x1 - x0, y1 - y0), interpolation=cv2.INTER_CUBIC)
        a[y0:y1, x0:x1] = np.maximum(a[y0:y1, x0:x1], z); cv2.imwrite(str(tmp / f'{i}.png'), a); print(i, 'maletero completado, encaje', round(c, 2), int(f.sum()))
        if ver is not None:
            v = cv2.resize(cl.apply(cv2.cvtColor(im[y0:y1, x0:x1], cv2.COLOR_BGR2GRAY)), None, fx=700 / (x1 - x0), fy=700 / (x1 - x0), interpolation=cv2.INTER_CUBIC); v = cv2.cvtColor(v, cv2.COLOR_GRAY2BGR)
            k, _ = cv2.findContours((cv2.resize(a[y0:y1, x0:x1], v.shape[1::-1]) > 128).astype(np.uint8), 0, cv2.CHAIN_APPROX_NONE); cv2.drawContours(v, k, -1, (0, 0, 255), 1); ver.append(v[:420])

def hace(i, foto, masc, rec):
    im = cv2.imread(str(foto)); a = masc if isinstance(masc, np.ndarray) else cv2.imread(str(masc), 0); a = cv2.resize(a, im.shape[1::-1])
    n, lab, st, _ = cv2.connectedComponentsWithStats((a > 60).astype(np.uint8)); a[lab != 1 + st[1:, 4].argmax()] = 0
    nota = ''
    v = antigua(im, rec) if rec and rec.exists() else None
    if v is not None:
        x, y, w, h = cv2.boundingRect((a > 128).astype(np.uint8)); arriba = np.zeros_like(a); arriba[y:y + h // 5] = 1
        falta = ((v > 200) & (a < 90) & (hueco(a) > 0) & (arriba > 0)).astype(np.uint8)
        if falta.sum() > w * h * .0012: a = np.maximum(a, cv2.GaussianBlur(cv2.dilate(falta, np.ones((5, 5), np.uint8)) * 255, (0, 0), 1.2)); nota = 'techo completado'
    if im.shape[1] < 1200:                       # fotos pequeñas: ampliar y dar algo de nitidez
        e = 1600 / im.shape[1]; im = cv2.resize(im, None, fx=e, fy=e, interpolation=cv2.INTER_LANCZOS4); a = cv2.resize(a, im.shape[1::-1], interpolation=cv2.INTER_CUBIC); a = cv2.GaussianBlur(a, (0, 0), e * .8)
        im = cv2.bilateralFilter(im, 5, 14, 3); b = cv2.GaussianBlur(im, (0, 0), 1.6); im = cv2.addWeighted(im, 1.75, b, -.75, 0); nota += ' ampliada'
    al = np.clip((cv2.GaussianBlur(a.astype(np.float32), (0, 0), 1.1) - 118) / 100, 0, 1)      # mete el borde ~1 px: fuera el halo de la pared
    dentro = (al > .97).astype(np.uint8); w = cv2.GaussianBlur(dentro.astype(np.float32), (0, 0), 3)[..., None]
    lle = cv2.GaussianBlur(im.astype(np.float32) * dentro[..., None], (0, 0), 3) / np.maximum(w, 1e-3)
    col = np.where((al[..., None] < .97) & (w > .02), lle, im)
    H, W = al.shape; M = np.float32([[1, 0, 0], [-SUBE, 1, SUBE * W]]); tam = (W, int(H + SUBE * W))
    col = cv2.warpAffine(np.clip(col, 0, 255).astype(np.uint8), M, tam, flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE); al = cv2.warpAffine(al, M, tam, flags=cv2.INTER_LINEAR)
    x, y, w, h = cv2.boundingRect((al > .1).astype(np.uint8)); col = col[y:y + h, x:x + w]; al = al[y:y + h, x:x + w]
    e = ANCHO / w; col = cv2.resize(col, (ANCHO, round(h * e)), interpolation=cv2.INTER_AREA); al = cv2.resize(al, col.shape[1::-1], interpolation=cv2.INTER_AREA)
    cv2.imwrite(str(DESTINO / f'{i}_v.webp'), np.dstack([col, np.clip(al * 255, 0, 255).astype(np.uint8)]), [cv2.IMWRITE_WEBP_QUALITY, 84])
    # sombra: la huella entre las ruedas, en un lienzo con aire (12 % por lado, 14 % abajo)
    h, w = al.shape; b = (al > .5).astype(np.uint8); ys = np.array([np.flatnonzero(b[:, c]).max() if b[:, c].any() else 0 for c in range(w)])
    pts = np.array([[c, ys[c]] for c in range(0, w, 4) if ys[c] > h * .6 and w * .03 < c < w * .93]); casco = cv2.convexHull(pts.astype(np.int32)).reshape(-1, 2)
    ox, oy = int(w * .12), int(h * .14); S = np.zeros((h + oy, w + 2 * ox), np.uint8); p = casco + [ox, 0]
    suelo = np.vstack([p, p - [0, int(h * .16)]]); cv2.fillConvexPoly(S, cv2.convexHull(suelo), 255)
    s1 = cv2.GaussianBlur(S, (0, 0), w * .012).astype(np.float32) * .62; s2 = cv2.GaussianBlur(np.roll(S, int(h * .03), 0), (0, 0), w * .04).astype(np.float32) * .5
    s = np.clip(np.maximum(s1, s2) + .25 * np.minimum(s1, s2), 0, 215).astype(np.uint8); s = cv2.resize(s, (310, round(310 * s.shape[0] / s.shape[1])), interpolation=cv2.INTER_AREA)
    cv2.imwrite(str(DESTINO / f'{i}_s.webp'), np.dstack([np.zeros((*s.shape, 3), np.uint8), s]), [cv2.IMWRITE_WEBP_QUALITY, 60])
    return nota.strip()


def main():
    if cv2 is None:
        print("  ⚠️  OpenCV no está instalado: el catálogo nuevo usará fotos normales en los coches sin recorte")
        return
    DESTINO.mkdir(parents=True, exist_ok=True)
    reg, viejo = cargar_registro(), RP.cargar_registro()
    mac = platform.system() == "Darwin" and shutil.which("swiftc")
    coches = [c for c in json.loads(RP.DATOS_PATH.read_text(encoding="utf-8")) if c.get("estado") != "Retirado" and RP.clave(c)]
    T, huella = [], {}
    for c in coches:
        f = RP.portada(c)
        if f and f.exists():
            i = RP.clave(c); huella[i] = hashlib.sha1(f.read_bytes()).hexdigest()[:16]
            v = viejo.get(i, {}); rec = BASE_DIR / v["archivo"] if v.get("hash") == huella[i] else None
            T.append((i, f, rec, c["modelo"].replace("Leon", "León")))
    hecho = lambda i: reg.get(i, {}).get("hash") == huella[i] and (DESTINO / f"{i}_v.webp").exists() and (reg[i]["metodo"] == "mac" or not mac or reg[i].get("fallos", 0) >= INTENTOS)
    faltan = [t for t in T if not hecho(t[0])]
    print(f"\n  ✂️  Recortes del catálogo nuevo: {len(T) - len(faltan)} al día, {len(faltan)} por hacer")
    if faltan:
        tmp = Path(tempfile.mkdtemp())
        if mac:
            # la plantilla de los Ibiza blancos hace falta aunque ella no cambie
            lote = faltan + [t for t in T if t[0] == BIEN and t not in faltan]
            subprocess.run(["swiftc", "-O", str(BASE_DIR / "herramientas/recortar.swift"), "-o", str(tmp / "r")], check=True)
            (tmp / "l.txt").write_text("\n".join(f"{f}\t{tmp / i}.png" for i, f, *_ in lote))
            subprocess.run([str(tmp / "r"), str(tmp / "l.txt")])
            trasera([t for t in lote if (tmp / f"{t[0]}.png").exists()], tmp)
        for i, f, rec, modelo in faltan:
            try:
                masc = tmp / f"{i}.png" if mac and (tmp / f"{i}.png").exists() else None
                if masc is None:
                    fallos = reg.get(i, {}).get("fallos", 0) + 1 if mac and reg.get(i, {}).get("hash") == huella[i] else int(bool(mac))
                    if not rec or not rec.exists():
                        raise ValueError("sin recorte, se usará la foto")
                    f, masc, rec, metodo = rec, cv2.imread(str(rec), cv2.IMREAD_UNCHANGED)[..., 3], None, "basico"
                else:
                    metodo = "mac"
                nota = hace(i, f, masc, rec)
                reg[i] = {"hash": huella[i], "metodo": metodo, **({"fallos": fallos} if metodo == "basico" and fallos else {})}
                print(f"  ✓ {i} {modelo} ({metodo}) {nota}")
            except Exception as e:
                reg.pop(i, None)
                print(f"  ⚠️  {i} {modelo}: {e}")
    vigentes = {t[0] for t in T}
    for i in list(reg):
        if i not in vigentes:
            del reg[i]
    for f in DESTINO.glob("*.webp"):
        if f.name.rsplit("_", 1)[0] not in reg:
            f.unlink()
    REGISTRO.write_text(json.dumps(reg, ensure_ascii=False, indent=1), encoding="utf-8")


def pendientes() -> int:
    """Coches con el recorte sencillo que un Mac todavía puede mejorar."""
    return sum(r["metodo"] == "basico" and r.get("fallos", 0) < INTENTOS for r in cargar_registro().values())


if __name__ == "__main__":
    print(pendientes()) if "--pendientes" in sys.argv else main()
