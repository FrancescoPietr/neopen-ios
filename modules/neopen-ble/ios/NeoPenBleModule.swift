import ExpoModulesCore
import UIKit

/// JavaScript interface of the pen Bluetooth (see PenBluetooth.swift) plus iOS background tasks.
/// Bytes travel as base64 strings.
public class NeoPenBleModule: Module {
  public func definition() -> ModuleDefinition {
    Name("NeoPenBle")

    Events("onState", "onReady", "onData", "onClosed", "onLog", "onHttpDone", "onCalendarChanged")

    OnStartObserving {
      DispatchQueue.main.async { [weak self] in
        PenBluetooth.shared.start()
        PenBluetooth.shared.sink = { name, body in self?.sendEvent(name, body) }
      }
      BackgroundHttp.shared.onDone = { [weak self] id in self?.sendEvent("onHttpDone", ["id": id]) }
      CalendarSync.observe { [weak self] in self?.sendEvent("onCalendarChanged", [:]) }
    }

    OnStopObserving {
      DispatchQueue.main.async { PenBluetooth.shared.sink = nil }
      BackgroundHttp.shared.onDone = nil
      CalendarSync.stop()
    }

    AsyncFunction("getState") { () -> [String: Any] in
      PenBluetooth.shared.start()
      return PenBluetooth.shared.snapshot()
    }.runOnQueue(.main)

    Function("searchPen") {
      DispatchQueue.main.async { PenBluetooth.shared.searchPen() }
    }

    Function("stopSearch") {
      DispatchQueue.main.async { PenBluetooth.shared.stopSearch() }
    }

    Function("forgetPen") {
      DispatchQueue.main.async { PenBluetooth.shared.forgetPen() }
    }

    Function("rejectPen") {
      DispatchQueue.main.async { PenBluetooth.shared.rejectPen() }
    }

    /// The connected pen is yours (MAC checked): learns whether its Bluetooth announcement carries the MAC.
    Function("confirmPen") { (mac: String) in
      DispatchQueue.main.async { PenBluetooth.shared.confirmPen(mac: mac) }
    }

    Function("disconnect") {
      DispatchQueue.main.async { PenBluetooth.shared.disconnect() }
    }

    Function("send") { (base64: String) in
      guard let data = Data(base64Encoded: base64) else { return }
      DispatchQueue.main.async { PenBluetooth.shared.send(data) }
    }

    /// A few extra seconds from iOS to finish work with the app in the background. Returns an id for `endBackgroundTask`.
    Function("beginBackgroundTask") { (name: String) -> Int in
      BackgroundTasks.begin(name)
    }

    Function("endBackgroundTask") { (id: Int) in
      BackgroundTasks.end(id)
    }

    /// POST that iOS keeps running with the app suspended. The body is the file `bodyPath`; the answer lands in
    /// Documents/http/<id>.body and <id>.done.
    /// The Obsidian vault folder: chosen once from Files, then the app can write files into it.
    AsyncFunction("pickVaultFolder") { (promise: Promise) in
      VaultFolder.shared.pick { name in promise.resolve(name) }
    }

    Function("vaultFolderName") { () -> String? in
      VaultFolder.shared.name
    }

    /// Markdown files of the vault with their modification time (ms).
    AsyncFunction("listVaultMarkdown") { () -> [[String: Any]] in
      VaultFolder.shared.listMarkdown()
    }

    /// Text of a file inside the vault folder, or null.
    AsyncFunction("readVaultFile") { (path: String) -> String? in
      VaultFolder.shared.read(path)
    }

    /// Writes a text file inside the vault folder; returns "" or the error message.
    Function("writeVaultFile") { (path: String, text: String) -> String in
      VaultFolder.shared.write(path, text)
    }

    // the whole vault, for the plugin's engine running on the phone (all synchronous: local files)
    Function("vaultScan") { () -> [[String: Any]] in
      VaultFolder.shared.scan()
    }
    Function("vaultStat") { (path: String) -> [String: Any]? in
      VaultFolder.shared.stat(path)
    }
    Function("vaultList") { (path: String) -> [String: [String]] in
      VaultFolder.shared.list(path)
    }
    Function("vaultReadText") { (path: String) -> String? in
      VaultFolder.shared.read(path)
    }
    Function("vaultReadBase64") { (path: String) -> String? in
      VaultFolder.shared.readData(path)?.base64EncodedString()
    }
    Function("vaultWriteBase64") { (path: String, base64: String) -> String in
      guard let data = Data(base64Encoded: base64) else { return "dati non validi" }
      return VaultFolder.shared.writeData(path, data)
    }
    Function("vaultMkdir") { (path: String) -> String in
      VaultFolder.shared.mkdir(path)
    }
    Function("vaultRemove") { (path: String) -> String in
      VaultFolder.shared.remove(path)
    }
    Function("vaultRename") { (from: String, to: String) -> String in
      VaultFolder.shared.rename(from, to)
    }
    Function("startBackgroundPost") { (id: String, url: String, headers: [String: String], bodyPath: String) -> Bool in
      BackgroundHttp.shared.startPost(id: id, url: url, headers: headers, bodyPath: bodyPath)
    }

    // ---- widgets and Live Activities (files in the App Group)

    /// Writes a file shared with the widgets; returns "" or the error.
    Function("writeShared") { (name: String, text: String) -> String in
      SharedAgenda.write(name, text)
    }

    Function("readShared") { (name: String) -> String? in
      SharedAgenda.read(name)
    }

    /// iOS scarica subito le novità dei calendari (Google, iCloud) senza aprire l'app Calendario.
    Function("refreshCalendars") {
      CalendarSync.refresh()
    }

    Function("reloadWidgets") {
      SharedAgenda.reloadWidgets()
    }

    Function("liveEnabled") { () -> Bool in
      LiveActivities.enabled
    }

    /// Starts a Live Activity (only with the app on screen): its id, or "errore: …".
    AsyncFunction("liveStart") { (kind: String, json: String, stale: Double) async -> String in
      await LiveActivities.start(kind: kind, json: json, stale: stale)
    }

    AsyncFunction("liveUpdate") { (id: String, json: String, stale: Double) async -> Bool in
      await LiveActivities.update(id: id, json: json, stale: stale)
    }

    /// Promemoria: aggiorna la scheda come un avviso (schermo acceso, vibrazione/suono).
    AsyncFunction("liveAlert") { (id: String, json: String, stale: Double, title: String, body: String) async -> Bool in
      await LiveActivities.alert(id: id, json: json, stale: stale, title: title, body: body)
    }

    /// Tiene l'app sveglia in sottofondo per i promemoria (posizione a bassa precisione): "on", "ask", "denied".
    AsyncFunction("keepAwakeStart") { () -> String in
      return KeepAwake.shared.start()
    }.runOnQueue(.main)

    AsyncFunction("keepAwakeStop") { () -> Bool in
      KeepAwake.shared.stop()
      return true
    }.runOnQueue(.main)

    AsyncFunction("keepAwakeStatus") { () -> String in
      return KeepAwake.shared.status()
    }.runOnQueue(.main)

    AsyncFunction("liveEnd") { (id: String, dismissAt: Double) async in
      await LiveActivities.end(id: id, dismissAt: dismissAt)
    }

    Function("liveList") { () -> [[String: String]] in
      LiveActivities.list()
    }
  }
}

/// iOS background tasks, by number (JavaScript can't hold a UIBackgroundTaskIdentifier).
enum BackgroundTasks {
  private static let lock = NSLock()
  nonisolated(unsafe) private static var tasks: [Int: UIBackgroundTaskIdentifier] = [:]
  nonisolated(unsafe) private static var next = 1

  static func begin(_ name: String) -> Int {
    lock.lock()
    let id = next
    next += 1
    lock.unlock()
    let task = UIApplication.shared.beginBackgroundTask(withName: name) {
      end(id) // iOS is about to suspend the app: close it ourselves
    }
    lock.lock()
    tasks[id] = task
    lock.unlock()
    return id
  }

  static func end(_ id: Int) {
    lock.lock()
    let task = tasks.removeValue(forKey: id)
    lock.unlock()
    if let task, task != .invalid { UIApplication.shared.endBackgroundTask(task) }
  }
}
