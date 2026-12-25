import ActivityKit
import SwiftUI
import WidgetKit

// The Live Activity on the lock screen and in the Dynamic Island ("today"):
// - the coming appointments, nearest first, each with how long until it starts (then how long it still lasts);
// - the tasks of today still to do (a task disappears as soon as it is done).
// Older versions had two separate ones ("event", "tasks"): still drawn, in case one is still on screen.

struct NeoLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: NeoAttributes.self) { context in
      // il colore del foglio disegnato dalla vista stessa, pieno: la sola tinta di sfondo sul blocco schermo iOS la
      // mescola col vetro e con lo sfondo (il crema diventava giallo)
      LockView(state: context.state, stale: context.isStale)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(PaperBack(style: LiveTheme(state: context.state).paperStyle))
        .activityBackgroundTint(Color(hex: context.state.paper))
        .activitySystemActionForegroundColor(Color(hex: context.state.ink))
    } dynamicIsland: { context in
      let s = context.state
      let theme = LiveTheme(state: s)
      let next = s.kind == "today" ? s.comingEvents(Date()).first : nil
      let open = s.kind == "today" ? s.items.filter { !$0.done }.count : max(0, s.total - s.done)
      // promemoria: l'isola allargata mostra solo l'attività più urgente, in grande (poi torna com'era)
      let spot = (s.spotlight ?? "").isEmpty ? nil : s.spotlight
      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          if s.kind == "event" {
            ColorBar(color: Color(hex: s.color)).frame(height: 34).padding(.leading, 6)
          } else if let next {
            ColorBar(color: Color(hex: next.color ?? s.accent)).frame(height: 34).padding(.leading, 6)
          } else {
            Text("\(s.done)/\(s.total)").font(theme.font(16, bold: true)).foregroundStyle(theme.accent).padding(.leading, 6)
          }
        }
        DynamicIslandExpandedRegion(.center) {
          Text(spot != nil ? "Da fare" : (s.kind == "event" ? s.title : next?.title ?? "Oggi")).font(theme.font(17, bold: true)).lineLimit(1)
        }
        DynamicIslandExpandedRegion(.trailing) {
          if s.kind == "event" {
            Countdown(state: s, stale: context.isStale, size: 15).padding(.trailing, 6)
          } else if let next {
            EventClock(item: next, theme: theme, size: 15, label: false).padding(.trailing, 6)
          }
        }
        DynamicIslandExpandedRegion(.bottom) {
          if let spot {
            VStack(alignment: .leading, spacing: 3) {
              Text(spot)
                .font(theme.font(24, bold: true))
                .lineLimit(2)
                .minimumScaleFactor(0.6)
              if let note = s.spotlightNote, !note.isEmpty {
                Text(note).font(theme.font(13)).foregroundStyle(.secondary).lineLimit(1)
              }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 6)
          } else if s.kind == "event" {
            Text(s.subtitle).font(theme.font(14)).foregroundStyle(.secondary).lineLimit(1)
          } else {
            VStack(alignment: .leading, spacing: 2) {
              ForEach(Array(s.comingEvents(Date()).dropFirst().prefix(2)), id: \.self) { e in
                HStack(spacing: 6) {
                  Circle().fill(Color(hex: e.color ?? s.accent)).frame(width: 6, height: 6)
                  Text(e.title).font(theme.font(14)).lineLimit(1)
                  Spacer(minLength: 4)
                  Text(e.time).font(theme.font(12)).foregroundStyle(.secondary)
                }
              }
              ForEach(Array(s.items.filter { !$0.done }.prefix(3)), id: \.self) { item in
                Text("○ \(item.title)").font(theme.font(14)).lineLimit(1)
              }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
          }
        }
      } compactLeading: {
        if s.kind == "event" {
          Circle().fill(Color(hex: s.color)).frame(width: 9, height: 9)
        } else if let next {
          Circle().fill(Color(hex: next.color ?? s.accent)).frame(width: 9, height: 9)
        } else {
          Text("✓").font(.system(size: 13, weight: .bold)).foregroundStyle(Color(hex: s.accent))
        }
      } compactTrailing: {
        if s.kind == "event" {
          Countdown(state: s, stale: context.isStale, size: 13).frame(maxWidth: 52)
        } else if let next {
          EventClock(item: next, theme: theme, size: 13, label: false).frame(maxWidth: 56)
        } else {
          Text("\(open)").font(.system(size: 13, weight: .semibold))
        }
      } minimal: {
        if s.kind == "event" {
          Circle().fill(Color(hex: s.color)).frame(width: 9, height: 9)
        } else if let next {
          Circle().fill(Color(hex: next.color ?? s.accent)).frame(width: 9, height: 9)
        } else {
          Text("\(open)").font(.system(size: 12, weight: .semibold))
        }
      }
      .keylineTint(Color(hex: s.accent))
    }
  }
}

extension NeoAttributes.ContentState {
  /// The appointments not over yet, nearest first.
  func comingEvents(_ now: Date) -> [NeoAttributes.Item] {
    (events ?? []).filter { ($0.end ?? .distantFuture) > now }
  }
}

struct LiveTheme {
  let state: NeoAttributes.ContentState
  func font(_ size: CGFloat, bold: Bool = false) -> Font {
    state.hand ? .custom("Fra", size: size * 1.08 + (bold ? 1 : 0)) : .system(size: size, weight: bold ? .semibold : .regular)
  }
  var ink: Color { Color(hex: state.ink) }
  var soft: Color { Color(hex: state.soft) }
  var accent: Color { Color(hex: state.accent) }
  var sketch: Bool { state.sketch ?? false }
  var highlight: Color { Color(hex: state.highlight ?? state.accent) }
  var pen: Color { Color(hex: state.pen ?? state.soft) }
  var paperStyle: PaperStyle {
    PaperStyle(paper: state.paper, rule: state.rule ?? state.paper, pattern: state.pattern ?? "liscio", sketch: sketch, dark: state.dark ?? false, pen: state.pen ?? state.soft, bg1: state.bg1, bg3: state.bg3, grain: false)
  }
}

/// The title of the card underlined like the titles of the app (twice with the pen in the sketchbook style).
struct LiveTitle: View {
  let text: String
  let theme: LiveTheme
  var body: some View {
    Text(text)
      .font(theme.font(18, bold: true))
      .foregroundStyle(theme.ink)
      .overlay(alignment: .bottomLeading) {
        GeometryReader { g in
          let c = theme.sketch ? theme.pen : theme.accent
          ZStack(alignment: .topLeading) {
            HandRule(profile: nil, seed: "lt1").stroke(c, style: StrokeStyle(lineWidth: 1.3, lineCap: .round)).frame(width: g.size.width + 6, height: 3)
            if theme.sketch {
              HandRule(profile: nil, seed: "lt2").stroke(c.opacity(0.8), style: StrokeStyle(lineWidth: 0.9, lineCap: .round))
                .frame(width: g.size.width, height: 3)
                .offset(x: 6, y: 2.5)
            }
          }
          .offset(y: g.size.height - 2)
        }
      }
  }
}

/// One appointment: how long until it starts, then how long it still lasts.
struct EventClock: View {
  let item: NeoAttributes.Item
  let theme: LiveTheme
  var size: CGFloat = 15
  /// With "tra" / "finisce tra" in front.
  var label = true
  var body: some View {
    let now = Date()
    let start = item.start ?? now
    let end = item.end ?? start
    HStack(spacing: 4) {
      if now < start {
        if label { Text("tra").font(theme.font(size - 3)).foregroundStyle(theme.soft) }
        Text(timerInterval: now...start, countsDown: true)
          .font(theme.font(size, bold: true))
          .monospacedDigit()
          .multilineTextAlignment(.trailing)
          .foregroundStyle(theme.accent)
          .frame(maxWidth: start.timeIntervalSince(now) >= 3600 ? 66 : 46, alignment: .trailing)
      } else if now < end {
        if label { Text("finisce tra").font(theme.font(size - 3)).foregroundStyle(theme.soft) }
        Text(timerInterval: now...end, countsDown: true)
          .font(theme.font(size))
          .monospacedDigit()
          .multilineTextAlignment(.trailing)
          .foregroundStyle(theme.soft)
          .frame(maxWidth: end.timeIntervalSince(now) >= 3600 ? 66 : 46, alignment: .trailing)
      } else {
        Text("finito").font(theme.font(size - 2)).foregroundStyle(theme.soft)
      }
    }
  }
}

/// Before the start: how long until it begins; then: how long it still lasts.
struct Countdown: View {
  let state: NeoAttributes.ContentState
  let stale: Bool
  var size: CGFloat = 15
  var body: some View {
    let theme = LiveTheme(state: state)
    let now = Date()
    if now < state.start && !stale {
      Text(timerInterval: now...state.start, countsDown: true)
        .font(theme.font(size, bold: true))
        .monospacedDigit()
        .multilineTextAlignment(.trailing)
        .foregroundStyle(theme.accent)
    } else if now < state.end {
      Text(timerInterval: now...state.end, countsDown: true)
        .font(theme.font(size))
        .monospacedDigit()
        .multilineTextAlignment(.trailing)
        .foregroundStyle(theme.soft)
    } else {
      Text("finito").font(theme.font(size)).foregroundStyle(theme.soft)
    }
  }
}

struct TaskRow: View {
  let item: NeoAttributes.Item
  let theme: LiveTheme
  var size: CGFloat = 15
  var body: some View {
    HStack(spacing: size * 0.5) {
      ZStack {
        // il cerchio col colore della priorità (rosso, arancio, blu), come nell'app; senza priorità quello normale
        let ring = item.color.map { Color(hex: $0) } ?? theme.soft
        WobblyCircle(seed: item.title).stroke(item.done ? ring.opacity(0.5) : ring, lineWidth: item.color == nil ? 1.4 : 1.9)
        // sketchbook: the pen goes round twice, the circle stays empty (filled it looked done)
        if theme.sketch && !item.done {
          WobblyCircle(seed: item.title + "2").stroke(ring.opacity(0.7), lineWidth: 0.9).padding(size * 0.1)
        }
        if item.done {
          StrokesShape(strokes: [[CGPoint(x: 16, y: 54), CGPoint(x: 40, y: 78), CGPoint(x: 86, y: 20)]], fit: false)
            .stroke(theme.ink, style: StrokeStyle(lineWidth: 1.8, lineCap: .round, lineJoin: .round))
        }
      }
      .frame(width: size, height: size)
      Text(item.title)
        .font(theme.font(size))
        .foregroundStyle(item.done ? theme.soft : theme.ink)
        .strikethrough(item.done)
        .lineLimit(1)
      Spacer(minLength: 0)
      if !item.time.isEmpty { Text(item.time).font(theme.font(size - 2)).foregroundStyle(theme.soft) }
    }
  }
}

struct LockView: View {
  let state: NeoAttributes.ContentState
  let stale: Bool
  var body: some View {
    let theme = LiveTheme(state: state)
    if state.kind == "today", let spot = state.spotlight, !spot.isEmpty {
      SpotlightView(title: spot, note: state.spotlightNote ?? "", subtitle: state.subtitle, theme: theme)
    } else if state.kind == "today" {
      let events = state.comingEvents(Date())
      let tasks = state.items.filter { !$0.done }
      // the lock screen gives at most ~160 points: the appointments (at most 2 when there are tasks), then ALL the
      // tasks: the urgent ones (priority high / medium) in full size, the others small on two columns
      let evN = min(events.count, tasks.isEmpty ? 5 : (tasks.count > 6 ? 1 : 2))
      let urgent = tasks.filter { ($0.priority ?? 4) <= 2 }
      let others = tasks.filter { ($0.priority ?? 4) > 2 }
      // height left for the tasks: 160 − padding 24 − header 26 − the appointments (20 each) and their rule (6);
      // a big task row takes ~21, a row of the two small columns ~17
      let room = 108.0 - Double(evN) * 20.0 - (evN > 0 ? 6.0 : 0.0)
      let fitAllBig = Double(tasks.count) * 21.0 <= room
      let bigN = fitAllBig ? tasks.count : min(urgent.count, max(1, Int((room - 17.0) / 21.0)))
      let big = fitAllBig ? tasks : Array(urgent.prefix(bigN))
      let small = fitAllBig ? [] : Array(urgent.dropFirst(bigN)) + others
      let rows0 = max(0, Int((room - Double(big.count) * 21.0) / 17.0))
      let smallRows = small.count + state.more > rows0 * 2 ? max(0, rows0 - 1) : rows0 // a line for "e altre N"
      let smallN = min(small.count, smallRows * 2)
      let hidden = small.count - smallN + state.more
      VStack(alignment: .leading, spacing: 3) {
        HStack {
          LiveTitle(text: state.title, theme: theme)
          Spacer()
          Text(state.subtitle).font(theme.font(14)).foregroundStyle(theme.accent)
        }
        ForEach(Array(events.prefix(evN)), id: \.self) { e in
          HStack(spacing: 8) {
            ColorBar(color: Color(hex: e.color ?? state.accent)).frame(height: 17)
            Text(e.title).font(theme.font(15)).foregroundStyle(theme.ink).lineLimit(1)
            Spacer(minLength: 4)
            if let j = e.join, let url = URL(string: j) {
              JoinPill(url: url, fill: theme.sketch ? theme.highlight : theme.accent, text: theme.sketch ? ((state.dark ?? false) ? Color(hex: state.paper) : theme.ink) : .white, font: theme.font(12, bold: true), sketch: theme.sketch)
            }
            Text(e.time).font(theme.font(12)).foregroundStyle(theme.soft).lineLimit(1)
            EventClock(item: e, theme: theme, size: 15)
          }
        }
        if evN > 0 && !tasks.isEmpty {
          HandRule(profile: nil, seed: "live").stroke(theme.sketch ? theme.pen.opacity(0.5) : theme.soft.opacity(0.35), style: StrokeStyle(lineWidth: 1, lineCap: .round)).frame(height: 3)
        }
        ForEach(big, id: \.self) { TaskRow(item: $0, theme: theme, size: 15) }
        if smallN > 0 {
          let shown = Array(small.prefix(smallN))
          let half = (shown.count + 1) / 2
          HStack(alignment: .top, spacing: 10) {
            VStack(alignment: .leading, spacing: 3) {
              ForEach(Array(shown.prefix(half)), id: \.self) { TaskRow(item: $0, theme: theme, size: 12) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            VStack(alignment: .leading, spacing: 3) {
              ForEach(Array(shown.dropFirst(half)), id: \.self) { TaskRow(item: $0, theme: theme, size: 12) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
          }
        }
        if hidden > 0 {
          Text("e altre \(hidden)").font(theme.font(11)).foregroundStyle(theme.soft)
        }
        if events.isEmpty && tasks.isEmpty {
          Text("Tutto fatto").font(theme.font(15)).foregroundStyle(theme.soft)
        }
      }
      .padding(.horizontal, 16)
      .padding(.vertical, 12)
    } else if state.kind == "event" {
      HStack(spacing: 12) {
        ColorBar(color: Color(hex: state.color)).frame(height: 46)
        VStack(alignment: .leading, spacing: 2) {
          Text(state.title).font(theme.font(19, bold: true)).foregroundStyle(theme.ink).lineLimit(1)
          Text(state.subtitle).font(theme.font(14)).foregroundStyle(theme.soft).lineLimit(1)
        }
        Spacer(minLength: 6)
        VStack(alignment: .trailing, spacing: 2) {
          Text(Date() < state.start && !stale ? "tra" : "finisce tra").font(theme.font(12)).foregroundStyle(theme.soft)
          Countdown(state: state, stale: stale, size: 20).frame(maxWidth: 90, alignment: .trailing)
        }
      }
      .padding(16)
    } else {
      VStack(alignment: .leading, spacing: 5) {
        HStack {
          LiveTitle(text: state.title, theme: theme)
          Spacer()
          Text(state.subtitle).font(theme.font(14)).foregroundStyle(theme.accent)
        }
        ForEach(state.items.filter { !$0.done }, id: \.self) { TaskRow(item: $0, theme: theme) }
        if state.more > 0 { Text("e altre \(state.more)").font(theme.font(13)).foregroundStyle(theme.soft) }
      }
      .padding(16)
    }
  }
}

/// Promemoria: per qualche secondo la scheda mostra solo l'attività più urgente, in grande; poi torna com'era.
struct SpotlightView: View {
  let title: String
  let note: String
  let subtitle: String
  let theme: LiveTheme
  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack {
        LiveTitle(text: "Da fare", theme: theme)
        Spacer()
        Text(subtitle).font(theme.font(14)).foregroundStyle(theme.accent)
      }
      Text(title)
        .font(theme.font(30, bold: true))
        .foregroundStyle(theme.ink)
        .lineLimit(3)
        .minimumScaleFactor(0.6)
        .frame(maxWidth: .infinity, alignment: .leading)
      if !note.isEmpty {
        Text(note).font(theme.font(14)).foregroundStyle(theme.soft).lineLimit(1)
      }
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 14)
  }
}
