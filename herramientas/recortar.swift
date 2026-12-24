// Recorta el coche con el recortador del propio Mac (Vision). Uso: recortar lista.txt  (cada línea: foto<TAB>máscara.png)
import Vision
import CoreImage
import Foundation
let ctx = CIContext()
for l in try! String(contentsOfFile: CommandLine.arguments[1], encoding: .utf8).split(separator: "\n") {
  let p = l.split(separator: "\t").map(String.init)
  let h = VNImageRequestHandler(url: URL(fileURLWithPath: p[0])), r = VNGenerateForegroundInstanceMaskRequest()
  do { try h.perform([r]); guard let o = r.results?.first else { print("sin coche", p[0]); continue }
    let b = try o.generateScaledMaskForImage(forInstances: o.allInstances, from: h)
    try ctx.writePNGRepresentation(of: CIImage(cvPixelBuffer: b), to: URL(fileURLWithPath: p[1]), format: .L8, colorSpace: CGColorSpace(name: CGColorSpace.linearGray)!)
  } catch { print("error", p[0], error.localizedDescription) }
}
