// Recorta el coche con el recortador del propio Mac (Vision). Uso: recortar lista.txt  (cada línea: foto<TAB>máscara.png)
import Vision
import CoreImage
import Foundation
let ctx = CIContext()
// En los Mac de GitHub (máquinas virtuales) no hay motor neuronal ni gráfica: si falla lo normal, se repite solo con el procesador.
func recorta(_ foto: String, cpu: Bool) throws -> CVPixelBuffer? {
  let h = VNImageRequestHandler(url: URL(fileURLWithPath: foto)), r = VNGenerateForegroundInstanceMaskRequest()
  if cpu { for (fase, l) in try r.supportedComputeStageDevices { for d in l { if case .cpu = d { r.setComputeDevice(d, for: fase) } } } }
  try h.perform([r]); guard let o = r.results?.first else { return nil }
  return try o.generateScaledMaskForImage(forInstances: o.allInstances, from: h)
}
let soloCpu = CommandLine.arguments.contains("--cpu")
for l in try! String(contentsOfFile: CommandLine.arguments[1], encoding: .utf8).split(separator: "\n") {
  let p = l.split(separator: "\t").map(String.init)
  do {
    var m: CVPixelBuffer?
    do { m = try recorta(p[0], cpu: soloCpu) } catch { m = try recorta(p[0], cpu: true) }
    guard let b = m else { print("sin coche", p[0]); continue }
    try ctx.writePNGRepresentation(of: CIImage(cvPixelBuffer: b), to: URL(fileURLWithPath: p[1]), format: .L8, colorSpace: CGColorSpace(name: CGColorSpace.linearGray)!)
  } catch { print("error", p[0], error.localizedDescription) }
}
