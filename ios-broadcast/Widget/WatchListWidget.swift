import WidgetKit
import SwiftUI
import UIKit

// ─────────────────────────────────────────────────────────────────────────────
// The Home Screen widget.
//
// The artwork does the recognising; three facts go with it in the system's own
// type: what it is, which episode is next, and how far in you are. The version
// before this was the cover and a hairline and nothing else, which is a second
// app icon rather than a widget (his words, 2026-12-08: the ones we have are
// bad). Small is one show, medium adds what comes after it, large is the queue.
//
// It computes nothing. Everything here was decided by the web app and written
// into the App Group container by the shell (see WidgetShared / WidgetBridge),
// because the widget runs as its own process at moments iOS chooses and has no
// way to reach the list otherwise.
// ─────────────────────────────────────────────────────────────────────────────

struct WLEntry: TimelineEntry {
    let date: Date
    let snap: WLSnapshot
}

struct WLProvider: TimelineProvider {
    func placeholder(in context: Context) -> WLEntry {
        WLEntry(date: Date(), snap: WLSnapshot.sample)
    }
    func getSnapshot(in context: Context, completion: @escaping (WLEntry) -> Void) {
        let s = WLSnapshot.load()
        completion(WLEntry(date: Date(), snap: (context.isPreview && s.isEmpty) ? .sample : s))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<WLEntry>) -> Void) {
        // One entry. The app pushes a reload whenever the list actually changes,
        // which is the only thing that alters what is drawn here — the countdown
        // on the lock screen ticks on its own (Text(style: .relative) redraws
        // without an entry). The hourly refresh is the safety net for a phone
        // whose owner has not opened the app in days, not the mechanism.
        let snap = WLSnapshot.load()
        let now = Date()
        var entries = [WLEntry(date: now, snap: snap)]
        // `Text(style: .relative)` prints the SIZE of the gap and never its
        // sign, so the minute an episode is out that same line reads "Ep 12 in
        // 5 min" about something that aired five minutes ago, and keeps saying
        // it until the next timeline an hour later. A second entry at the airing
        // moment rebuilds the view as "is out" exactly then. Extra entries in
        // one timeline are free; only asking for a new timeline costs a reload.
        if let air = snap.air {
            let out = air.when.addingTimeInterval(1)
            if out > now { entries.append(WLEntry(date: out, snap: snap)) }
        }
        completion(Timeline(entries: entries, policy: .after(now.addingTimeInterval(3600))))
    }
}

@main
struct WatchListWidgetBundle: WidgetBundle {
    var body: some Widget { UpNextWidget() }
}

struct UpNextWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "wl.upnext", provider: WLProvider()) { entry in
            UpNextView(entry: entry)
        }
        .configurationDisplayName("Up next")
        .description("The show you are on, the episode that is next, and what comes after it.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular])
        // The views carry their own 16pt margin (WLMetric.margin) so the large
        // size can run its lead artwork to the edges; with the system's margin
        // left on as well, everything would be inset twice.
        .contentMarginsDisabled()
    }
}

// ─── the view ────────────────────────────────────────────────────────────────
// What is drawn lives in WidgetViews.swift, which is plain SwiftUI so the same
// views can be rendered to a picture on a Mac and looked at. This file is the
// part only a widget can do: pick by family, declare the background, take taps.

struct UpNextView: View {
    @Environment(\.widgetFamily) var family
    let entry: WLEntry
    var snap: WLSnapshot { entry.snap }
    var top: WLUpNext? { snap.up.first }
    private let art: WLArtLoader = { id, wide in
        WLArt.image(id, wide: wide).map { Image(uiImage: $0) }
    }

    var body: some View {
        if isAccessory {
            InlineCard(snap: snap).wlAccessoryContainer()
        } else if let top {
            switch family {
            case .systemMedium:
                WLMediumContent(snap: snap, art: art)
                    .wlArtBackground { snap.theme.color(\.bg) }
                    .widgetURL(top.link)
            case .systemLarge:
                WLLargeContent(snap: snap, art: art)
                    .wlArtBackground { snap.theme.color(\.bg) }
                    .widgetURL(top.link)
            default:
                WLSmallContent(item: top, theme: snap.theme)
                    .wlArtBackground { WLSmallBackground(item: top, theme: snap.theme, art: art) }
                    .widgetURL(top.link)
            }
        } else {
            WLEmptyContent(snap: snap)
                .wlArtBackground { snap.theme.color(\.bg) }
                .widgetURL(WLUpNext.home)
        }
    }

    private var isAccessory: Bool {
        family == .accessoryRectangular || family == .accessoryInline || family == .accessoryCircular
    }
}

// Lock screen / StandBy: one line of type, no colour of its own. There is no
// artwork here to speak of — the system draws these as a vibrant stencil — so
// this size says in words what the others say in pictures.
private struct InlineCard: View {
    let snap: WLSnapshot
    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            Text("Up next").font(.system(size: 11, weight: .semibold)).wlAccentable()
            if let top = snap.up.first {
                Text(top.title).font(.system(size: 15, weight: .semibold)).lineLimit(1)
                // Only when the countdown belongs to the title above it. Stacked
                // otherwise, the two lines are about two different shows and read
                // as one sentence about the first.
                if let air = snap.air, air.title == top.title {
                    WLAirLine(air: air, withTitle: false).font(.system(size: 11)).lineLimit(1)
                } else {
                    Text(top.epLine).font(.system(size: 11)).lineLimit(1)
                }
            } else {
                Text("Nothing on the go").font(.system(size: 15, weight: .semibold)).lineLimit(1)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        // Margins are off for the whole widget so the artwork can reach the
        // edges; the lock-screen size has no artwork and wants them back.
        .padding(.horizontal, 2)
        .widgetURL(snap.up.first?.link ?? WLUpNext.home)
    }
}

// ─── small plumbing ──────────────────────────────────────────────────────────

enum WLArt {
    static func image(_ id: String, wide: Bool) -> UIImage? {
        guard let u = WidgetShare.artURL(id, wide: wide), let d = try? Data(contentsOf: u) else { return nil }
        return UIImage(data: d)
    }
}

extension View {
    /// A widget may not paint its own background directly; it has to be
    /// declared, or the widget draws on the system material instead of the
    /// artwork filling the tile.
    func wlArtBackground<B: View>(@ViewBuilder _ bg: @escaping () -> B) -> some View {
        containerBackground(for: .widget) { bg() }
    }
    /// The lock screen renders its widgets as a vibrant stencil over the
    /// wallpaper. Giving that one a background paints a dark block onto
    /// somebody's lock screen; it gets a clear container instead.
    func wlAccessoryContainer() -> some View {
        containerBackground(for: .widget) { Color.clear }
    }
    func wlAccentable() -> some View { widgetAccentable() }
}
