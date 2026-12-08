import SwiftUI
import AppKit

// Renders the widget views to PNG at the real widget sizes, so they can be
// looked at without a phone. usage: wr <art dir> <out dir>
let artDir = URL(fileURLWithPath: CommandLine.arguments[1])
let outDir = URL(fileURLWithPath: CommandLine.arguments[2])

let art: WLArtLoader = { id, wide in
    let u = artDir.appendingPathComponent(id + (wide ? "-w.jpg" : ".jpg"))
    guard let img = NSImage(contentsOf: u) else { return nil }
    return Image(nsImage: img)
}

@MainActor func shot<V: View>(_ name: String, _ size: CGSize, radius: CGFloat = 22, _ view: V) {
    let framed = view
        .frame(width: size.width, height: size.height)
        .clipShape(RoundedRectangle(cornerRadius: radius, style: .continuous))
        .padding(12)
        .background(Color(white: 0.5))
    let r = ImageRenderer(content: framed)
    r.scale = 2
    guard let cg = r.cgImage else { print("no image for", name); return }
    let rep = NSBitmapImageRep(cgImage: cg)
    try? rep.representation(using: .png, properties: [:])!.write(to: outDir.appendingPathComponent(name + ".png"))
}

@MainActor func run() {
    var snap = WLSnapshot.sample
    snap.theme = WLTheme(a: "#56d6bd", bg: "#0b0b0d", bg2: "#121215", t1: "#edeef0", t2: "#b4b6bd")
    let small = CGSize(width: 170, height: 170), medium = CGSize(width: 364, height: 170), large = CGSize(width: 364, height: 382)
    let top = snap.up[0]

    shot("small", small, ZStack { WLSmallBackground(item: top, theme: snap.theme, art: art); WLSmallContent(item: top, theme: snap.theme) })
    shot("medium", medium, ZStack { snap.theme.color(\.bg); WLMediumContent(snap: snap, art: art) })
    shot("large", large, ZStack { snap.theme.color(\.bg); WLLargeContent(snap: snap, art: art) })

    // the awkward cases: a long title, no artwork, no episode count, one show only
    var hard = snap
    hard.up = [WLUpNext(id: "none", title: "Alya Sometimes Hides Her Feelings in Russian", ep: 3, total: 0)]
    hard.air = WLAir(title: "Some Other Show With A Long Name", at: Date().addingTimeInterval(7200).timeIntervalSince1970, ep: 9)
    let h = hard.up[0]
    shot("small-hard", small, ZStack { WLSmallBackground(item: h, theme: hard.theme, art: art); WLSmallContent(item: h, theme: hard.theme) })
    shot("medium-hard", medium, ZStack { hard.theme.color(\.bg); WLMediumContent(snap: hard, art: art) })
    shot("large-hard", large, ZStack { hard.theme.color(\.bg); WLLargeContent(snap: hard, art: art) })

    var long = snap
    long.up[0].title = "The Apothecary Diaries Season 2: A Very Long Subtitle Indeed"
    long.up[1].title = "Re:ZERO -Starting Life in Another World- Season 4"
    shot("medium-long", medium, ZStack { long.theme.color(\.bg); WLMediumContent(snap: long, art: art) })

    shot("empty", small, ZStack { snap.theme.color(\.bg); WLEmptyContent(snap: WLSnapshot()) })
}

MainActor.assumeIsolated { run() }
