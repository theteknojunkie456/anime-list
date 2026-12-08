#!/bin/sh
# Render the Home Screen widget views to PNG on this Mac, so a change to
# Widget/WidgetViews.swift can be looked at before it goes near a phone.
# usage: sh ios-broadcast/tools/widget-render/run.sh <art dir> <out dir>
#   <art dir> holds s1.jpg..s4.jpg (covers) and s1-w.jpg.. (wide art), any pictures will do.
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"; W="$HERE/../.."
ART="${1:?art dir}"; OUT="${2:?out dir}"; mkdir -p "$OUT"
BIN="${TMPDIR:-/tmp}/wl-widget-render"; mkdir -p "$BIN"
swiftc -O -o "$BIN/wr" "$HERE/main.swift" "$W/Widget/WidgetViews.swift" "$W/WidgetShared.swift"
swiftc -O -o "$BIN/sheet" "$HERE/sheet.swift"
"$BIN/wr" "$ART" "$OUT" && "$BIN/sheet" "$OUT" && echo "$OUT/sheet.png"
