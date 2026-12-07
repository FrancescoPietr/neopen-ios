import SwiftUI
import UIKit

// The look of the app in the widgets: the handwriting, the colors, and lines/circles/ticks drawn by hand
// (your drawings made with the pen when there are some, otherwise slightly wavy ones).

extension Color {
  init(hex: String) {
    var s = hex.trimmingCharacters(in: .whitespaces)
    if s.hasPrefix("#") { s.removeFirst() }
    if s.count == 3 { s = s.map { "\($0)\($0)" }.joined() }
    let v = UInt64(s, radix: 16) ?? 0
    self.init(.sRGB, red: Double((v >> 16) & 0xFF) / 255, green: Double((v >> 8) & 0xFF) / 255, blue: Double(v & 0xFF) / 255, opacity: 1)
  }
}

struct Theme {
  let look: WLook
  var paper: Color { Color(hex: look.paper) }
  var ink: Color { Color(hex: look.ink) }
  var soft: Color { Color(hex: look.soft) }
  var faint: Color { Color(hex: look.faint) }
  var line: Color { Color(hex: look.line) }
  var accent: Color { Color(hex: look.accent) }
  var red: Color { Color(hex: look.red) }

  /// The handwriting (or the iPhone's font). The hand font has no bold: a slightly bigger size instead.
  func font(_ size: CGFloat, bold: Bool = false) -> Font {
    look.hand ? .custom("Fra", size: size * 1.08 + (bold ? 1 : 0)) : .system(size: size, weight: bold ? .semibold : .regular)
  }

  // the sketchbook style (older files have none of it: the plain look, with the colors that were used before)
  var sketch: Bool { look.sketch ?? false }
  var pen: Color { Color(hex: look.pen ?? look.line) }
  var sheet: Color { Color(hex: look.sheet ?? look.paper) }
  var highlight: Color { Color(hex: look.highlight ?? look.accent) }
  /// Text on the marker of today.
  var onHighlight: Color { (look.dark ?? false) ? paper : ink }
  var paperStyle: PaperStyle {
    PaperStyle(paper: look.paper, rule: look.rule ?? look.line, pattern: look.pattern ?? "liscio", sketch: sketch, dark: look.dark ?? false, pen: look.pen ?? look.line, bg1: look.bg1, bg3: look.bg3)
  }

  /// The priority colors of the look (Aspetto → Colori); 4 = none.
  func prio(_ p: Int) -> Color {
    switch p {
    case 1: return Color(hex: look.prio1 ?? "#D1453B")
    case 2: return Color(hex: look.prio2 ?? "#EB8909")
    case 3: return Color(hex: look.prio3 ?? "#246FE0")
    default: return soft
    }
  }

  func strokes(_ id: String) -> [[CGPoint]]? {
    guard let s = look.drawings?[id], !s.isEmpty else { return nil }
    return s.map { $0.compactMap { $0.count >= 2 ? CGPoint(x: $0[0], y: $0[1]) : nil } }
  }
}

/// Seeded random numbers: the same element always wobbles the same way.
struct Seeded {
  var state: UInt64
  init(_ seed: String) {
    var h: UInt64 = 1469598103934665603
    for b in seed.utf8 { h = (h ^ UInt64(b)) &* 1099511628211 }
    state = h == 0 ? 1 : h
  }
  mutating func next() -> Double {
    state ^= state << 13
    state ^= state >> 7
    state ^= state << 17
    return Double(state % 10_000) / 10_000
  }
}

/// Strokes in a 100 × 100 box, stretched into the rect.
struct StrokesShape: Shape {
  let strokes: [[CGPoint]]
  var fit = true
  func path(in r: CGRect) -> Path {
    var p = Path()
    let pts = strokes.flatMap { $0 }
    guard !pts.isEmpty else { return p }
    var minX: CGFloat = 0
    var minY: CGFloat = 0
    var maxX: CGFloat = 100
    var maxY: CGFloat = 100
    if fit {
      let xs: [CGFloat] = pts.map { $0.x }
      let ys: [CGFloat] = pts.map { $0.y }
      minX = xs.min() ?? 0
      maxX = xs.max() ?? 100
      minY = ys.min() ?? 0
      maxY = ys.max() ?? 100
    }
    let sx: CGFloat = r.width / max(1, maxX - minX)
    let sy: CGFloat = r.height / max(1, maxY - minY)
    for s in strokes {
      guard let f = s.first else { continue }
      p.move(to: CGPoint(x: r.minX + (f.x - minX) * sx, y: r.minY + (f.y - minY) * sy))
      if s.count == 1 { p.addLine(to: CGPoint(x: r.minX + (f.x - minX) * sx + 0.1, y: r.minY + (f.y - minY) * sy)) }
      for q in s.dropFirst() { p.addLine(to: CGPoint(x: r.minX + (q.x - minX) * sx, y: r.minY + (q.y - minY) * sy)) }
    }
    return p
  }
}

/// A circle drawn in one go (it goes a little past its start).
struct WobblyCircle: Shape {
  let seed: String
  func path(in r: CGRect) -> Path {
    var g = Seeded(seed)
    let start = g.next() * .pi * 2
    let k1 = g.next() * .pi * 2
    let total = Double.pi * 2 + 0.35
    var p = Path()
    let n = 26
    for i in 0...n {
      let t = Double(i) / Double(n)
      let a = start + t * total
      let k = 1 + 0.06 * sin(a * 2 + k1) + 0.05 * t
      let rx: CGFloat = r.width / 2 * CGFloat(k)
      let ry: CGFloat = r.height / 2 * CGFloat(k)
      let pt = CGPoint(x: r.midX + CGFloat(cos(a)) * rx, y: r.midY + CGFloat(sin(a)) * ry)
      if i == 0 { p.move(to: pt) } else { p.addLine(to: pt) }
    }
    return p
  }
}

/// A horizontal line drawn by hand: your drawn line, stretched, or a gentle wave.
struct HandRule: Shape {
  let profile: [Double]?
  let seed: String
  func path(in r: CGRect) -> Path {
    var p = Path()
    let y = r.midY
    let amp: CGFloat = min(r.width, 90)
    if let prof = profile, prof.count > 2 {
      for (i, d) in prof.enumerated() {
        let t = CGFloat(i) / CGFloat(prof.count - 1)
        let pt = CGPoint(x: r.minX + r.width * t, y: y + CGFloat(d) * amp)
        if i == 0 { p.move(to: pt) } else { p.addLine(to: pt) }
      }
      return p
    }
    var g = Seeded(seed)
    let phase = g.next() * .pi * 2
    let n = 16
    for i in 0...n {
      let t = Double(i) / Double(n)
      let pt = CGPoint(x: r.minX + r.width * CGFloat(t), y: y + CGFloat(sin(phase + t * .pi * 1.4) * 0.9))
      if i == 0 { p.move(to: pt) } else { p.addLine(to: pt) }
    }
    return p
  }
}

/// The check box of a task: your circle and tick, or hand-drawn ones. Empty (filled, it looked done); in the
/// sketchbook style the pen goes round twice, like in the app.
struct HandCheck: View {
  let theme: Theme
  let done: Bool
  let color: Color
  var size: CGFloat = 16
  let seed: String
  var body: some View {
    ZStack {
      if let c = theme.strokes("check.empty") {
        StrokesShape(strokes: c).stroke(done ? theme.faint : color, style: StrokeStyle(lineWidth: 1.4, lineCap: .round, lineJoin: .round))
      } else {
        WobblyCircle(seed: seed).stroke(done ? theme.faint : color, style: StrokeStyle(lineWidth: 1.4, lineCap: .round))
      }
      if theme.sketch && !done {
        WobblyCircle(seed: seed + "2").stroke(color.opacity(0.7), style: StrokeStyle(lineWidth: 0.9, lineCap: .round)).padding(size * 0.1)
      }
      if done {
        let tick = theme.strokes("check.done") ?? [[CGPoint(x: 16, y: 54), CGPoint(x: 40, y: 78), CGPoint(x: 86, y: 20)]]
        StrokesShape(strokes: tick, fit: false).stroke(theme.ink, style: StrokeStyle(lineWidth: 1.9, lineCap: .round, lineJoin: .round))
      }
    }
    .frame(width: size, height: size)
  }
}

/// Today's number: a stroke of marker behind it (sketchbook), or the circle around it.
struct TodayMark: View {
  let theme: Theme
  var body: some View {
    if theme.sketch {
      PaintPatch(color: theme.highlight, paper: theme.paper, seed: "today", jitter: 3)
    } else {
      TodayRing(theme: theme)
    }
  }
}

/// The circle around today's number.
struct TodayRing: View {
  let theme: Theme
  var body: some View {
    if let c = theme.strokes("today") {
      StrokesShape(strokes: c).stroke(theme.accent, style: StrokeStyle(lineWidth: 1.6, lineCap: .round, lineJoin: .round))
    } else {
      WobblyCircle(seed: "today").stroke(theme.accent, style: StrokeStyle(lineWidth: 1.6, lineCap: .round))
    }
  }
}

/// A small ink blob.
struct InkDot: View {
  let color: Color
  var size: CGFloat = 4
  var body: some View {
    WobblyCircle(seed: "dot").fill(color).frame(width: size, height: size)
  }
}

/// A thin vertical stroke in the color of a calendar (a stroke of paint, not a clean bar).
struct ColorBar: View {
  let color: Color
  var body: some View {
    RoughPatch(seed: "bar", jitter: 1).fill(color).frame(width: 4)
  }
}

// ---------------------------------------------------------------- sketchbook: paint, paper, titles

/// A patch of paint (or a piece of paper): an uneven shape, its sides bulging, never a clean rectangle.
struct RoughPatch: Shape {
  let seed: String
  var jitter: CGFloat = 5
  func path(in r: CGRect) -> Path {
    var g = Seeded(seed + "pt")
    func n() -> CGFloat { CGFloat(g.next()) }
    let k: CGFloat = min(jitter, r.width / 6, r.height / 6)
    let x: CGFloat = r.minX
    let y: CGFloat = r.minY
    let w: CGFloat = r.width
    let h: CGFloat = r.height
    var pts: [CGPoint] = []
    pts.append(CGPoint(x: x + n() * k, y: y + n() * k))
    pts.append(CGPoint(x: x + w * 0.5 + (n() - 0.5) * k * 2, y: y + (n() - 0.5) * k))
    pts.append(CGPoint(x: x + w - n() * k, y: y + n() * k))
    pts.append(CGPoint(x: x + w + (n() - 0.5) * k, y: y + h * 0.5 + (n() - 0.5) * k * 2))
    pts.append(CGPoint(x: x + w - n() * k, y: y + h - n() * k))
    pts.append(CGPoint(x: x + w * 0.5 + (n() - 0.5) * k * 2, y: y + h + (n() - 0.5) * k))
    pts.append(CGPoint(x: x + n() * k, y: y + h - n() * k))
    pts.append(CGPoint(x: x + (n() - 0.5) * k, y: y + h * 0.5 + (n() - 0.5) * k * 2))
    var p = Path()
    p.addLines(pts)
    p.closeSubpath()
    return p
  }
}

/// Streaks of a dry brush, drawn in the paper color over the paint: it never covers evenly.
struct DryStreaks: Shape {
  let seed: String
  var density: CGFloat = 1
  func path(in r: CGRect) -> Path {
    var g = Seeded(seed + "ds")
    let n = Int((r.width * r.height / 140) * density)
    var p = Path()
    for _ in 0..<min(n, 400) {
      let sx = r.minX + CGFloat(g.next()) * r.width
      let sy = r.minY + CGFloat(g.next()) * r.height
      let len = 2 + CGFloat(g.next()) * min(18, r.width / 3)
      p.move(to: CGPoint(x: sx, y: sy))
      p.addLine(to: CGPoint(x: sx + len, y: sy + (CGFloat(g.next()) - 0.5) * 1.2))
    }
    return p
  }
}

/// Paint with its dry streaks (the marker of today, the collage behind).
struct PaintPatch: View {
  let color: Color
  let paper: Color
  let seed: String
  var jitter: CGFloat = 4
  var body: some View {
    ZStack {
      RoughPatch(seed: seed, jitter: jitter).fill(color)
      DryStreaks(seed: seed, density: 0.9).stroke(paper.opacity(0.55), style: StrokeStyle(lineWidth: 1, lineCap: .round))
        .clipShape(RoughPatch(seed: seed, jitter: jitter))
    }
  }
}

/// The paper of the app behind widgets and lock screen: its color and ruling; in the sketchbook style also the
/// grain and two quiet patches of collage in the corners (no margin line: in a widget it was in the way).
struct PaperStyle {
  let paper: String
  let rule: String
  let pattern: String
  let sketch: Bool
  let dark: Bool
  let pen: String
  let bg1: String?
  let bg3: String?
  /// The grain picture (not on the lock screen: iOS limits the images of a Live Activity, better a card without grain
  /// than no card).
  var grain = true
}

private let grainImage: UIImage? = UIImage(named: "grain")

struct PaperBack: View {
  let style: PaperStyle
  var body: some View {
    let paper = Color(hex: style.paper)
    GeometryReader { geo in
      let w = geo.size.width
      let h = geo.size.height
      ZStack(alignment: .topLeading) {
        paper
        Ruling(pattern: style.pattern, step: 16).stroke(Color(hex: style.rule), style: StrokeStyle(lineWidth: style.pattern == "puntini" ? 1.6 : 0.6, lineCap: .round))
        if style.sketch {
          ZStack(alignment: .topLeading) {
            if let c = style.bg1 {
              PaintPatch(color: Color(hex: c), paper: paper, seed: "c1", jitter: 14)
                .frame(width: w * 0.5, height: h * 0.34)
                .offset(x: w * 0.66, y: -h * 0.08)
            }
            if let c = style.bg3 {
              PaintPatch(color: Color(hex: c), paper: paper, seed: "c3", jitter: 16)
                .frame(width: w * 0.4, height: h * 0.32)
                .offset(x: -w * 0.12, y: h * 0.8)
            }
          }
          .opacity(style.dark ? 0.24 : 0.26)
          if style.grain, let g = grainImage {
            Image(uiImage: g).resizable(resizingMode: .tile).opacity(style.dark ? 0.35 : 0.75)
          }
        }
      }
      .frame(width: w, height: h)
      .clipped()
    }
  }
}

/// The ruling of the paper: dots, lines or squares (nothing on plain paper).
struct Ruling: Shape {
  let pattern: String
  let step: CGFloat
  func path(in r: CGRect) -> Path {
    var p = Path()
    var y = step / 2
    while y < r.height {
      var x = step / 2
      switch pattern {
      case "puntini":
        while x < r.width {
          p.move(to: CGPoint(x: x, y: y))
          p.addLine(to: CGPoint(x: x + 0.01, y: y))
          x += step
        }
      case "righe", "quadretti":
        p.move(to: CGPoint(x: 0, y: y))
        p.addLine(to: CGPoint(x: r.width, y: y))
      default:
        break
      }
      y += step
    }
    if pattern == "quadretti" {
      var x = step / 2
      while x < r.width {
        p.move(to: CGPoint(x: x, y: 0))
        p.addLine(to: CGPoint(x: x, y: r.height))
        x += step
      }
    }
    return p
  }
}

/// A title as in the app: underlined twice with the pen (once in the plain style). The lines don't take room.
struct TitleText: View {
  let theme: Theme
  let text: String
  var size: CGFloat = 16
  var color: Color? = nil
  var body: some View {
    Text(text)
      .font(theme.font(size, bold: true))
      .foregroundStyle(color ?? theme.ink)
      .lineLimit(1)
      .overlay(alignment: .bottomLeading) {
        GeometryReader { g in
          let lineColor = color ?? (theme.sketch ? theme.pen : theme.accent)
          ZStack(alignment: .topLeading) {
            HandRule(profile: theme.look.profile, seed: "t1" + text).stroke(lineColor, style: StrokeStyle(lineWidth: 1.3, lineCap: .round))
              .frame(width: g.size.width + 4, height: 3)
            if theme.sketch {
              HandRule(profile: nil, seed: "t2" + text).stroke(lineColor.opacity(0.8), style: StrokeStyle(lineWidth: 0.9, lineCap: .round))
                .frame(width: g.size.width - 4, height: 3)
                .offset(x: 6, y: 2.5)
            }
          }
          .offset(y: g.size.height - 1)
        }
      }
  }
}


// ---------------------------------------------------------------- "Partecipa": join a call from a widget or the card

/// "Partecipa" (or "Join" on a phone in another language): short, as the buttons of the app.
let joinLabel: String = (Locale.preferredLanguages.first ?? "it").lowercased().hasPrefix("it") ? "Partecipa" : "Join"

/// The button that opens the call of an appointment (through the app, which opens Meet, Zoom, Teams… right away):
/// a stroke of marker behind the word, as in the app.
struct JoinPill: View {
  let url: URL
  let fill: Color
  let text: Color
  let font: Font
  var sketch: Bool = true
  var body: some View {
    Link(destination: url) {
      Text(joinLabel)
        .font(font)
        .foregroundStyle(text)
        .lineLimit(1)
        .fixedSize()
        .padding(.horizontal, 8)
        .padding(.vertical, 2)
        .background {
          if sketch {
            RoughPatch(seed: "join", jitter: 2).fill(fill)
          } else {
            Capsule().fill(fill)
          }
        }
    }
  }
}
