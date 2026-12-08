import SwiftUI

// ─────────────────────────────────────────────────────────────────────────────
// What the Home Screen widgets draw.
//
// The first version was the cover and a hairline, nothing else, and he said so:
// the widgets we have are bad. A picture with no words is not a widget, it is a
// second app icon. These are built the way the system's own are (TV, Books,
// Podcasts): the artwork does the recognising, and three facts sit beside or
// over it in the system's type — what it is, which episode is next, how far in.
//
// One scale for everything here, so the three sizes read as one family:
//   type    11 caption · 13 row title · 15 title · 17 lead title
//   space   4 · 8 · 12 · 16 (16 is the system's own widget margin)
//   radius  8 for a poster, 4 for a thumbnail; bars are capsules
//   colour  the app's five theme values; the accent only ever on progress
//
// SwiftUI only, no WidgetKit and no UIKit: the widget target wraps these in its
// container, and a macOS script renders the same views to PNG to be looked at
// (tools/widget-render). Artwork comes in through `art`, so neither side cares
// where a picture lives.
// ─────────────────────────────────────────────────────────────────────────────

typealias WLArtLoader = (_ id: String, _ wide: Bool) -> Image?

enum WLMetric {
    static let margin: CGFloat = 16
    static let posterRadius: CGFloat = 8
    static let thumbRadius: CGFloat = 4
    static let bar: CGFloat = 4
}

// ─── shared pieces ───────────────────────────────────────────────────────────

/// How far through. A capsule on a quiet track; the accent is spent here and
/// nowhere else, so it is the one coloured thing on the tile.
struct WLProgressBar: View {
    let value: Double
    let tint: Color
    let track: Color
    var body: some View {
        GeometryReader { geo in
            ZStack(alignment: .leading) {
                Capsule().fill(track)
                Capsule().fill(tint).frame(width: max(WLMetric.bar, geo.size.width * value))
            }
        }
        .frame(height: WLMetric.bar)
        .accessibilityLabel("\(Int((value * 100).rounded())) percent watched")
    }
}

/// A cover at its own 2:3, or the title's initial on the raised ground when the
/// picture has not been cached yet. Never a stretched or letterboxed image.
struct WLPoster: View {
    let item: WLUpNext
    let theme: WLTheme
    let art: WLArtLoader
    var radius: CGFloat = WLMetric.posterRadius
    var body: some View {
        Color.clear
            .aspectRatio(2.0 / 3.0, contentMode: .fit)
            .overlay {
                if let img = art(item.id, false) {
                    WLFill(image: img)
                } else {
                    ZStack {
                        theme.color(\.bg2)
                        Text(String(item.title.trimmingCharacters(in: .whitespaces).prefix(1)).uppercased())
                            .font(.system(size: 17, weight: .semibold))
                            .foregroundColor(theme.color(\.t2))
                    }
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: radius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: radius, style: .continuous)
                .strokeBorder(Color.white.opacity(0.08), lineWidth: 0.5))
    }
}

/// A picture filling whatever space it is given. `scaledToFill` on its own asks
/// for MORE than it was offered, and everything laid out beside or over it then
/// centres on the oversized picture and slides off the tile. Hung on a clear
/// shape and clipped, the picture is cropped and the layout never hears of it.
struct WLFill: View {
    let image: Image
    var alignment: Alignment = .center
    var body: some View {
        Color.clear
            .overlay(alignment: alignment) { image.resizable().scaledToFill() }
            .clipped()
    }
}

/// Words over artwork need something behind them, and a flat dim over the whole
/// picture throws the picture away. This darkens only where the words sit.
struct WLLegibility: View {
    var body: some View {
        LinearGradient(stops: [.init(color: .clear, location: 0.0),
                               .init(color: .black.opacity(0.28), location: 0.42),
                               .init(color: .black.opacity(0.82), location: 1.0)],
                       startPoint: .top, endPoint: .bottom)
    }
}

/// Title, the episode that is next, and the bar — the three facts, in that order.
struct WLFacts: View {
    let item: WLUpNext
    let titleSize: CGFloat
    let titleLines: Int
    let primary: Color
    let secondary: Color
    let tint: Color
    let track: Color
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(item.title)
                .font(.system(size: titleSize, weight: .semibold))
                .tracking(titleSize >= 17 ? -0.3 : -0.1)
                .lineLimit(titleLines)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
                .foregroundColor(primary)
            Text(item.epLine)
                .font(.system(size: 11, weight: .medium))
                .monospacedDigit()
                .lineLimit(1)
                .foregroundColor(secondary)
            if item.total > 0 {
                WLProgressBar(value: item.progress, tint: tint, track: track)
                    .padding(.top, 4)
            }
        }
    }
}

// ─── small: the show you are on ──────────────────────────────────────────────

struct WLSmallContent: View {
    let item: WLUpNext
    let theme: WLTheme
    var body: some View {
        WLFacts(item: item, titleSize: 15, titleLines: 2,
                primary: .white, secondary: .white.opacity(0.78),
                tint: theme.color(\.a), track: .white.opacity(0.26))
            .padding(WLMetric.margin)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
    }
}

struct WLSmallBackground: View {
    let item: WLUpNext
    let theme: WLTheme
    let art: WLArtLoader
    var body: some View {
        ZStack {
            theme.color(\.bg2)
            if let img = art(item.id, false) { WLFill(image: img, alignment: .top) }
            WLLegibility()
        }
    }
}

// ─── medium: the show you are on, and what comes after it ────────────────────

struct WLMediumContent: View {
    let snap: WLSnapshot
    let art: WLArtLoader
    var body: some View {
        let theme = snap.theme
        let top = snap.up[0]
        let rest = Array(snap.up.dropFirst().prefix(2))
        HStack(alignment: .top, spacing: 12) {
            WLPoster(item: top, theme: theme, art: art)
            VStack(alignment: .leading, spacing: 0) {
                WLFacts(item: top, titleSize: 17, titleLines: 2,
                        primary: theme.color(\.t1), secondary: theme.color(\.t2),
                        tint: theme.color(\.a), track: theme.color(\.t1).opacity(0.14))
                Spacer(minLength: 8)
                if rest.isEmpty {
                    if let air = snap.air {
                        // The countdown is the point, so the show's name is what
                        // gives way when the two will not fit on one line.
                        HStack(spacing: 4) {
                            if air.title != top.title && !air.title.isEmpty {
                                Text(air.title).lineLimit(1)
                            }
                            WLAirLine(air: air, withTitle: false).lineLimit(1).layoutPriority(1)
                        }
                        .font(.system(size: 11, weight: .medium))
                        .monospacedDigit()
                        .foregroundColor(theme.color(\.t2))
                    }
                } else {
                    VStack(alignment: .leading, spacing: 4) {
                        ForEach(rest) { it in Link(destination: it.link) { WLThenRow(item: it, theme: theme) } }
                    }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
        .padding(WLMetric.margin)
    }
}

/// One line for a show further down: its name, and which episode it is on.
struct WLThenRow: View {
    let item: WLUpNext
    let theme: WLTheme
    var body: some View {
        HStack(spacing: 8) {
            Text(item.title)
                .font(.system(size: 11, weight: .medium))
                .lineLimit(1)
                .foregroundColor(theme.color(\.t2))
            Spacer(minLength: 4)
            Text(item.epShort)
                .font(.system(size: 11, weight: .medium))
                .monospacedDigit()
                .foregroundColor(theme.color(\.t2).opacity(0.72))
                .layoutPriority(1)
        }
    }
}

// ─── large: the lead show as a picture, then the queue as rows ───────────────

struct WLLargeContent: View {
    let snap: WLSnapshot
    let art: WLArtLoader
    var body: some View {
        let theme = snap.theme
        let top = snap.up[0]
        let rest = Array(snap.up.dropFirst().prefix(3))
        VStack(spacing: 0) {
            // The lead: wide art when the title has any, with the facts over it.
            ZStack(alignment: .bottomLeading) {
                theme.color(\.bg2)
                if let img = art(top.id, true) ?? art(top.id, false) { WLFill(image: img, alignment: .top) }
                WLLegibility()
                WLFacts(item: top, titleSize: 17, titleLines: 2,
                        primary: .white, secondary: .white.opacity(0.78),
                        tint: theme.color(\.a), track: .white.opacity(0.26))
                    .padding(WLMetric.margin)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .clipped()

            if !rest.isEmpty {
                VStack(spacing: 0) {
                    ForEach(Array(rest.enumerated()), id: \.element.id) { i, it in
                        if i > 0 {
                            Rectangle().fill(theme.color(\.t1).opacity(0.08)).frame(height: 0.5)
                                .padding(.leading, 28 + 12)
                        }
                        Link(destination: it.link) { WLQueueRow(item: it, theme: theme, art: art) }
                    }
                }
                .padding(.horizontal, WLMetric.margin)
                .padding(.vertical, 8)
            }
        }
    }
}

struct WLQueueRow: View {
    let item: WLUpNext
    let theme: WLTheme
    let art: WLArtLoader
    var body: some View {
        HStack(spacing: 12) {
            WLPoster(item: item, theme: theme, art: art, radius: WLMetric.thumbRadius)
                .frame(width: 28)
            VStack(alignment: .leading, spacing: 2) {
                Text(item.title)
                    .font(.system(size: 13, weight: .semibold))
                    .lineLimit(1)
                    .foregroundColor(theme.color(\.t1))
                Text(item.epLine)
                    .font(.system(size: 11, weight: .medium))
                    .monospacedDigit()
                    .lineLimit(1)
                    .foregroundColor(theme.color(\.t2))
            }
            Spacer(minLength: 8)
            if item.total > 0 {
                WLProgressBar(value: item.progress, tint: theme.color(\.a),
                              track: theme.color(\.t1).opacity(0.14))
                    .frame(width: 48)
            }
        }
        .padding(.vertical, 8)
    }
}

// ─── nothing on the go ───────────────────────────────────────────────────────

struct WLEmptyContent: View {
    let snap: WLSnapshot
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Nothing on the go")
                .font(.system(size: 15, weight: .semibold))
                .foregroundColor(snap.theme.color(\.t1))
            Text(snap.at == 0 ? "Open WatchList once and this fills in."
                              : "Start something and it shows up here.")
                .font(.system(size: 11, weight: .medium))
                .foregroundColor(snap.theme.color(\.t2))
        }
        .padding(WLMetric.margin)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
    }
}

/// The countdown has to TICK. Built as a string it freezes until the next
/// timeline entry — an hour away — so "in 4 hr" would still say four hours at a
/// quarter to, which is worse than saying nothing. `Text(_:style: .relative)` is
/// redrawn by the system without spending one of the day's reloads.
///
/// It names the show when the show is not the one above it: an unattributed
/// "Ep 12 in 3 hr" under a different title is a riddle.
struct WLAirLine: View {
    let air: WLAir
    let withTitle: Bool
    var body: some View {
        let who = (withTitle && !air.title.isEmpty) ? air.title + " " : ""
        if air.isOut {
            Text("\(who)\(air.epName) is out")
        } else {
            Text("\(who)\(air.epName) in \(Text(air.when, style: .relative))")
        }
    }
}

// ─── what the views read off the snapshot ────────────────────────────────────

extension WLUpNext {
    static let home = URL(string: "watchlist://home")!
    var link: URL { URL(string: "watchlist://title/\(id)") ?? Self.home }
    /// Episodes finished over episodes there are. `ep` is the one to WATCH, so
    /// the one before it is the last one done.
    var progress: Double {
        guard total > 0, ep > 0 else { return 0 }
        return min(1, Double(ep - 1) / Double(total))
    }
    var epLine: String { total > 0 ? "Ep \(ep) of \(total)" : "Ep \(ep)" }
    var epShort: String { "Ep \(ep)" }
}

extension WLAir {
    var when: Date { Date(timeIntervalSince1970: at) }
    var epName: String { ep > 0 ? "Ep \(ep)" : "Next ep" }
    var isOut: Bool { when <= Date() }
}

extension WLTheme {
    func color(_ k: KeyPath<WLTheme, String>) -> Color { Color(hex: self[keyPath: k]) }
}

extension Color {
    init(hex: String) {
        var s = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
        if s.count == 3 { s = s.map { "\($0)\($0)" }.joined() }
        let v = UInt64(s, radix: 16) ?? 0
        self.init(.sRGB,
                  red: Double((v >> 16) & 0xff) / 255,
                  green: Double((v >> 8) & 0xff) / 255,
                  blue: Double(v & 0xff) / 255,
                  opacity: 1)
    }
}

extension WLSnapshot {
    /// What the widget gallery shows before anyone has installed it. Real-looking
    /// but obviously not yours.
    static var sample: WLSnapshot {
        var s = WLSnapshot()
        s.watching = 4
        s.up = [WLUpNext(id: "s1", title: "Frieren", ep: 12, total: 28),
                WLUpNext(id: "s2", title: "Vinland Saga", ep: 4, total: 24),
                WLUpNext(id: "s3", title: "Dandadan", ep: 7, total: 12),
                WLUpNext(id: "s4", title: "Blue Box", ep: 3, total: 25)]
        s.air = WLAir(title: "Frieren", at: Date().addingTimeInterval(5400).timeIntervalSince1970, ep: 13)
        return s
    }
}
