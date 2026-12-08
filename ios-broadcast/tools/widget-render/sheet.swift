import AppKit
let dir = URL(fileURLWithPath: CommandLine.arguments[1])
let rows: [[String]] = [["small","small-hard","empty"],["medium","medium-long"],["medium-hard"],["large","large-hard"]]
let imgs = rows.map { $0.compactMap { NSImage(contentsOf: dir.appendingPathComponent($0 + ".png")) } }
let sc: CGFloat = 0.5
let w = imgs.map { $0.reduce(0) { $0 + $1.size.width * sc } }.max()!
let h = imgs.reduce(0) { $0 + ($1.map { $0.size.height * sc }.max() ?? 0) }
let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(w), pixelsHigh: Int(h), bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
NSColor(white: 0.5, alpha: 1).setFill(); NSRect(x: 0, y: 0, width: w, height: h).fill()
var y = h
for r in imgs { let rh = r.map { $0.size.height * sc }.max() ?? 0; y -= rh; var x: CGFloat = 0
  for i in r { i.draw(in: NSRect(x: x, y: y, width: i.size.width * sc, height: i.size.height * sc)); x += i.size.width * sc } }
try! rep.representation(using: .png, properties: [:])!.write(to: dir.appendingPathComponent("sheet.png"))
