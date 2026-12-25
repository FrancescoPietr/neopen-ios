import ActivityKit
import Foundation

// The data of the app's Live Activity on the lock screen: the coming appointments with a countdown, and the tasks of
// today (older versions also had a separate "event" countdown).
// The SAME definition is in targets/widget/NeoAttributes.swift: iOS pairs the app and the widget by this type.
public struct NeoAttributes: ActivityAttributes {
  public struct Item: Codable, Hashable {
    public var title: String
    public var time: String
    public var done: Bool
    /// Calendar events only: when it starts and ends, and the color of its calendar.
    public var start: Date?
    public var end: Date?
    public var color: String?
    /// Tasks only: 1 high, 2 medium, 3 low (the urgent ones are drawn bigger on the lock screen).
    public var priority: Int?
    /// Events only: the link that opens the call (through the app), for the "Partecipa" button.
    public var join: String?
  }

  public struct ContentState: Codable, Hashable {
    /// "today" (appointments + tasks), or the older "event" / "tasks".
    public var kind: String
    public var title: String
    public var subtitle: String
    public var start: Date
    public var end: Date
    public var color: String
    public var items: [Item]
    /// "today": the appointments, nearest first (items holds the tasks).
    public var events: [Item]?
    public var more: Int
    public var done: Int
    public var total: Int
    public var paper: String
    public var ink: String
    public var soft: String
    public var accent: String
    public var hand: Bool
    /// The sketchbook style of the app (missing from older versions: the plain look).
    public var sketch: Bool?
    public var dark: Bool?
    public var pattern: String?
    public var rule: String?
    public var pen: String?
    public var highlight: String?
    public var bg1: String?
    public var bg3: String?
    /// Promemoria: per qualche secondo la scheda mostra in grande solo l'attività più urgente (e una riga sotto).
    public var spotlight: String?
    public var spotlightNote: String?
  }

  public var kind: String
}
