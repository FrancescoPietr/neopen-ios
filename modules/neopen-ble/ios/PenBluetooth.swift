import CoreBluetooth
import Foundation
import UIKit

/// Bluetooth with the pen, built to work in the background (everything runs on the main queue):
/// - the chosen pen is remembered (identifier saved) and iOS is asked to connect it "as soon as it sees it":
///   that request never times out, so when the cap comes off iOS connects it and wakes the app;
/// - with state restoration (restore identifier) iOS relaunches the app even if it had terminated it for memory
///   (not if the user force-quits it from the app switcher);
/// - when the pen powers off, a new pending connection is requested right away for next time.
///
/// It is created at launch by `NeoPenAppDelegate` (before JavaScript starts). Events for JavaScript are queued
/// until the module starts observing, so nothing that arrives during a background relaunch is lost.
final class PenBluetooth: NSObject, @unchecked Sendable {
  static let shared = PenBluetooth()

  static let restoreID = "neopen.central"
  private static let penKey = "neopen.penIdentifier"
  private static let penNameKey = "neopen.penName"
  /// Il MAC della tua penna, se la penna lo mette nel suo annuncio Bluetooth (imparato da solo, vedi confirmPen):
  /// allora le altre penne Neo vicine (es. quella di un altro telefono in casa) non si collegano nemmeno per un attimo.
  private static let advMacKey = "neopen.advMac"
  /// Già visto che l'annuncio della tua penna non contiene il MAC (detto una volta sola nel Registro).
  private static let advNoMacKey = "neopen.advNoMac"
  /// Lunghezza dell'annuncio della tua penna: si scarta solo un annuncio dello stesso formato con un altro MAC.
  private static let advLenKey = "neopen.advLen"
  /// Il campo del produttore dell'annuncio di ogni penna vista (per imparare se contiene il MAC).
  private var advData: [UUID: Data] = [:]
  private var skippedLogged = Set<UUID>()

  // pen BLE services (same as the Obsidian plugin)
  static let service16 = CBUUID(string: "19F1")
  static let notify16 = CBUUID(string: "2BA1")
  static let write16 = CBUUID(string: "2BA0")
  static let service128 = CBUUID(string: "4F99F138-9D53-5BFA-9E50-B147491AFE68")
  static let notify128 = CBUUID(string: "64CD86B1-2256-5AEB-9F04-2CAF6C60AE57")
  static let write128 = CBUUID(string: "8BC8CC7D-88CA-56B0-AF9A-9BF514D0D61A")

  /// starting · bluetoothOff · unauthorized · noPen · searching · waiting · connecting · ready
  private(set) var state = "starting" {
    didSet { if state != oldValue { emit("onState", ["state": state, "penName": penName ?? ""]) } }
  }

  /// Delivers events to the JavaScript module; nil while JavaScript isn't listening (events are queued).
  var sink: ((String, [String: Any?]) -> Void)? {
    didSet { flushQueue() }
  }

  private var queue: [(String, [String: Any?])] = []
  private var central: CBCentralManager?
  private var peripheral: CBPeripheral?
  private var writeChar: CBCharacteristic?
  private var notifyChar: CBCharacteristic?
  private var scanTimer: Timer?
  private(set) var launchedForBluetooth = false

  /// Ricerca della penna per il suo servizio mentre non è collegata (iOS la fa anche in sottofondo e a telefono
  /// bloccato, a basso consumo, e si ferma appena la penna è collegata). Serve perché la penna, da quando si è
  /// scaricata del tutto, si presenta con un identificativo nuovo a ogni accensione: la richiesta di collegamento per
  /// quello vecchio non scatterebbe mai. Non tocca la batteria della penna: la penna si fa vedere solo quando è accesa.
  private var watching = false
  /// Identificativo precedente (per tornare indietro se quello nuovo si rivela un'altra penna).
  private var previousID: UUID?
  /// Richieste di collegamento lasciate apposta (penna con un nuovo identificativo): il loro "scollegata" non conta.
  private var dropped = Set<UUID>()
  /// Penne Neo che non sono la tua (MAC diverso): non le si collega più.
  private var ignored = Set<UUID>()
  /// Tempo chiesto a iOS per i 4 secondi tra lo spegnimento della penna e la nuova richiesta di collegamento:
  /// senza, con l'app in sottofondo iOS poteva sospenderla prima e la richiesta non partiva più.
  private var rearmTask: UIBackgroundTaskIdentifier = .invalid

  var penName: String? { UserDefaults.standard.string(forKey: Self.penNameKey) }
  var hasPen: Bool { knownID != nil }

  private var knownID: UUID? {
    get { UserDefaults.standard.string(forKey: Self.penKey).flatMap(UUID.init(uuidString:)) }
    set { UserDefaults.standard.set(newValue?.uuidString, forKey: Self.penKey) }
  }

  /// Creates the central manager (with the restore identifier). Must happen at launch.
  func start(launchedForBluetooth: Bool = false) {
    if launchedForBluetooth { self.launchedForBluetooth = true }
    guard central == nil else { return }
    central = CBCentralManager(delegate: self, queue: .main, options: [
      CBCentralManagerOptionRestoreIdentifierKey: Self.restoreID,
      CBCentralManagerOptionShowPowerAlertKey: true,
    ])
    // app aperta mentre si aspetta la penna: si rinnovano richiesta di collegamento e ricerca
    NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
      self?.renewWait()
    }
  }

  /// Rinnova la richiesta di collegamento e la ricerca per servizio (se si sta aspettando la penna).
  private func renewWait() {
    guard let central, central.state == .poweredOn, hasPen, state == "waiting" else { return }
    watching = false
    waitForPen()
  }

  private func endRearmTask() {
    guard rearmTask != .invalid else { return }
    UIApplication.shared.endBackgroundTask(rearmTask)
    rearmTask = .invalid
  }

  // ---------------------------------------------------------------- events for JavaScript

  private func emit(_ name: String, _ body: [String: Any?] = [:]) {
    if let sink {
      sink(name, body)
    } else {
      queue.append((name, body))
      // keep the queue bounded (a long background relaunch without JavaScript listening)
      if queue.count > 5000 { queue.removeFirst(queue.count - 5000) }
    }
  }

  private func flushQueue() {
    guard let sink, !queue.isEmpty else { return }
    let pending = queue
    queue = []
    for (n, b) in pending { sink(n, b) }
  }

  func log(_ message: String) { emit("onLog", ["message": message]) }

  func snapshot() -> [String: Any] {
    ["state": state, "penName": penName ?? "", "hasPen": hasPen, "launchedForBluetooth": launchedForBluetooth]
  }

  // ---------------------------------------------------------------- commands

  /// First time: look for a powered-on pen and remember it.
  func searchPen() {
    guard let central, central.state == .poweredOn else { return }
    watching = false
    state = "searching"
    log("Cerco la penna… (togli il tappo e tienila vicina)")
    central.scanForPeripherals(withServices: [Self.service16, Self.service128], options: nil)
    // some pens don't advertise the service: after a few seconds search by name too
    scanTimer?.invalidate()
    scanTimer = Timer.scheduledTimer(withTimeInterval: 6, repeats: false) { [weak self] _ in
      guard let self, self.state == "searching", let central = self.central else { return }
      central.stopScan()
      central.scanForPeripherals(withServices: nil, options: nil)
      self.scanTimer = Timer.scheduledTimer(withTimeInterval: 30, repeats: false) { [weak self] _ in
        guard let self, self.state == "searching" else { return }
        self.central?.stopScan()
        self.log("Nessuna penna trovata. Togli il tappo e riprova.")
        self.state = self.hasPen ? "waiting" : "noPen"
      }
    }
  }

  func stopSearch() {
    scanTimer?.invalidate()
    central?.stopScan()
    watching = false
    if state == "searching" { state = hasPen ? "waiting" : "noPen" }
    watchForPen()
  }

  /// Forgets the pen (to choose another one).
  func forgetPen() {
    if let p = peripheral { central?.cancelPeripheralConnection(p) }
    if watching { central?.stopScan() }
    watching = false
    ignored.removeAll()
    previousID = nil
    peripheral = nil
    knownID = nil
    UserDefaults.standard.removeObject(forKey: Self.penNameKey)
    UserDefaults.standard.removeObject(forKey: Self.advMacKey)
    UserDefaults.standard.removeObject(forKey: Self.advNoMacKey)
    UserDefaults.standard.removeObject(forKey: Self.advLenKey)
    advData.removeAll()
    state = "noPen"
    log("Penna dimenticata.")
  }

  /// La penna appena collegata non è la tua (MAC diverso da quello ricordato): la si lascia e si torna ad aspettare la tua.
  func rejectPen() {
    guard let p = peripheral else { return }
    ignored.insert(p.identifier)
    log("Questa non è la tua penna: la lascio e aspetto la tua.")
    central?.cancelPeripheralConnection(p)
    writeChar = nil
    notifyChar = nil
    emit("onClosed")
    peripheral = nil
    if knownID == p.identifier { knownID = previousID }
    previousID = nil
    state = "waiting"
    waitForPen()
  }

  /// La penna collegata è la tua (MAC verificato): se il suo annuncio contiene il MAC lo si ricorda, così da lì in poi
  /// le penne che si annunciano con un altro MAC non si collegano. Se non lo contiene, tutto resta com'è.
  func confirmPen(mac: String) {
    guard let p = peripheral, let data = advData[p.identifier] else { return }
    let d = UserDefaults.standard
    if Self.advContains(data, mac: mac) {
      d.set(data.count, forKey: Self.advLenKey)
      if d.string(forKey: Self.advMacKey) != mac {
        d.set(mac, forKey: Self.advMacKey)
        d.removeObject(forKey: Self.advNoMacKey)
        log("Riconosco la tua penna dal suo annuncio: le altre penne Neo vicine non le collego più, nemmeno per un attimo.")
      }
    } else if d.string(forKey: Self.advMacKey) == nil, d.string(forKey: Self.advNoMacKey) != mac {
      d.set(mac, forKey: Self.advNoMacKey)
      log("L'annuncio della penna non contiene il suo codice: le altre penne vicine le riconosco solo dopo averle collegate (e le lascio subito).")
    }
  }

  /// I 6 byte del MAC (in un verso o nell'altro) dentro il campo del produttore dell'annuncio.
  static func advContains(_ data: Data, mac: String) -> Bool {
    let hex = Array(mac.lowercased().filter { $0.isHexDigit })
    guard hex.count == 12 else { return false }
    var bytes: [UInt8] = []
    for i in stride(from: 0, to: 12, by: 2) { bytes.append(UInt8(String(hex[i...i + 1]), radix: 16) ?? 0) }
    let d = [UInt8](data)
    guard d.count >= 6 else { return false }
    for pattern in [bytes, Array(bytes.reversed())] {
      for k in 0...(d.count - 6) where Array(d[k..<k + 6]) == pattern { return true }
    }
    return false
  }

  /// Closes the connection (the pen stays remembered and reconnects when it powers on again).
  func disconnect() {
    if let p = peripheral, p.state != .disconnected { central?.cancelPeripheralConnection(p) }
  }

  /// Sends bytes to the pen (in pieces if longer than what Bluetooth accepts at once).
  func send(_ data: Data) {
    guard let p = peripheral, let c = writeChar else { return }
    let type: CBCharacteristicWriteType = c.properties.contains(.write) ? .withResponse : .withoutResponse
    let limit = max(20, p.maximumWriteValueLength(for: type))
    var i = 0
    while i < data.count {
      let end = min(data.count, i + limit)
      p.writeValue(data.subdata(in: i..<end), for: c, type: type)
      i = end
    }
  }

  /// Asks iOS to connect the pen as soon as it sees it (even hours later, even with the app in the background).
  private func waitForPen() {
    guard let central, central.state == .poweredOn, let id = knownID else { return }
    guard let p = peripheral ?? central.retrievePeripherals(withIdentifiers: [id]).first else {
      log("La penna ricordata non è più nota a iOS: cercala di nuovo.")
      knownID = nil
      state = "noPen"
      return
    }
    peripheral = p
    p.delegate = self
    switch p.state {
    case .connected:
      discover(p)
    case .connecting:
      state = "waiting"
    default:
      central.connect(p, options: nil)
      state = "waiting"
    }
    watchForPen()
  }

  private func watchForPen() {
    guard let central, central.state == .poweredOn, hasPen, state == "waiting", !watching else { return }
    watching = true
    central.scanForPeripherals(withServices: [Self.service16, Self.service128], options: nil)
  }

  private func stopWatching() {
    guard watching else { return }
    watching = false
    central?.stopScan()
  }

  private func discover(_ p: CBPeripheral) {
    state = "connecting"
    p.discoverServices([Self.service16, Self.service128])
  }
}

// MARK: - CBCentralManagerDelegate (main queue)

extension PenBluetooth: CBCentralManagerDelegate {
  func centralManagerDidUpdateState(_ central: CBCentralManager) {
    if central.state != .poweredOn { watching = false }
    switch central.state {
    case .poweredOn:
      // (dopo che iOS ha riaperto l'app la ricerca la si chiede di nuovo invece di darla per attiva: chiederla
      // di nuovo non fa danni, darla per attiva quando non lo è lasciava la penna nuova senza nessuno a cercarla)
      if state != "searching" { watching = false }
      if hasPen { waitForPen() } else if state != "searching" { state = "noPen" }
    case .poweredOff:
      state = "bluetoothOff"
    case .unauthorized:
      state = "unauthorized"
    default:
      break
    }
  }

  func centralManager(_ central: CBCentralManager, willRestoreState dict: [String: Any]) {
    let restored = dict[CBCentralManagerRestoredStatePeripheralsKey] as? [CBPeripheral] ?? []
    log("iOS ha riattivato l'app per la penna (\(restored.count) collegamenti ripresi).")
    if let p = restored.first(where: { $0.identifier == knownID }) ?? restored.first {
      peripheral = p
      p.delegate = self
    }
    // la ricerca per servizio in corso quando iOS ha chiuso l'app continua: la si considera attiva
    if dict[CBCentralManagerRestoredStateScanServicesKey] != nil { watching = true }
  }

  func centralManager(_ central: CBCentralManager, didDiscover peripheral: CBPeripheral, advertisementData: [String: Any], rssi RSSI: NSNumber) {
    let name = (advertisementData[CBAdvertisementDataLocalNameKey] as? String) ?? peripheral.name ?? ""
    let mfg = advertisementData[CBAdvertisementDataManufacturerDataKey] as? Data
    advData[peripheral.identifier] = mfg ?? Data() // (vuoto: l'annuncio non ha il campo del produttore)
    if watching {
      guard state == "waiting", !ignored.contains(peripheral.identifier) else { return }
      if peripheral.identifier == knownID {
        // la penna di sempre: la richiesta di collegamento già in corso la collega (la si ripete, senza buttarla)
        stopWatching()
        central.connect(self.peripheral ?? peripheral, options: nil)
        return
      }
      // Con l'app in sottofondo o il telefono bloccato iOS cerca "in passivo" e non legge il nome (la penna lo manda
      // nella risposta alla scansione): una penna col servizio della penna ma senza nome la si collega lo stesso.
      // Se non è la tua, il controllo del MAC appena collegata la lascia (rejectPen) e non la si riprova più.
      // (con l'app davanti invece si aspetta il nome, che arriva subito: così non si prende per sbaglio un'altra penna)
      let nameless = name.isEmpty && UIApplication.shared.applicationState != .active
      guard nameless || (!name.isEmpty && name == penName) else { return }
      // un'altra penna Neo (es. quella di un altro telefono in casa): se si sa che la tua mette il MAC nell'annuncio
      // e questo annuncio ne ha un altro, non la si collega nemmeno per un attimo. Senza annuncio: come prima.
      if let mine = UserDefaults.standard.string(forKey: Self.advMacKey), let mfg, mfg.count >= 6,
         mfg.count == UserDefaults.standard.integer(forKey: Self.advLenKey), !Self.advContains(mfg, mac: mine) {
        ignored.insert(peripheral.identifier)
        if skippedLogged.insert(peripheral.identifier).inserted { log("Un'altra penna Neo vicina (non è la tua): non la collego.") }
        return
      }
      stopWatching()
      if let old = self.peripheral {
        dropped.insert(old.identifier)
        central.cancelPeripheralConnection(old)
      }
      dropped.remove(peripheral.identifier)
      previousID = knownID
      knownID = peripheral.identifier
      log(nameless
        ? "Penna accesa (identificativo nuovo, nome non letto col telefono in sottofondo): la collego e controllo che sia la tua."
        : "Penna accesa (si presenta con un identificativo nuovo): la collego.")
      self.peripheral = peripheral
      peripheral.delegate = self
      central.connect(peripheral, options: nil)
      state = "connecting"
      return
    }
    guard state == "searching" else { return }
    guard name.range(of: "neo|smartpen|nwp|lamy|m1", options: [.regularExpression, .caseInsensitive]) != nil else { return }
    scanTimer?.invalidate()
    central.stopScan()
    knownID = peripheral.identifier
    UserDefaults.standard.set(name, forKey: Self.penNameKey)
    log("Trovata «\(name)»: me la ricordo.")
    self.peripheral = peripheral
    peripheral.delegate = self
    central.connect(peripheral, options: nil)
    state = "connecting"
  }

  func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
    stopWatching()
    dropped.remove(peripheral.identifier) // (la penna può tornare a un identificativo di prima)
    log("Penna accesa: collegata.")
    self.peripheral = peripheral
    peripheral.delegate = self
    discover(peripheral)
  }

  func centralManager(_ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?) {
    // la vecchia richiesta lasciata quando la penna si è presentata con un altro identificativo, o una penna non tua
    if dropped.remove(peripheral.identifier) != nil { return }
    if ignored.contains(peripheral.identifier) { return }
    if let current = self.peripheral, current.identifier != peripheral.identifier { return }
    writeChar = nil
    notifyChar = nil
    log(error.map { "Penna scollegata (\($0.localizedDescription))." } ?? "Penna scollegata.")
    emit("onClosed")
    // pending again: at the next power-on iOS reconnects it by itself. Se è la penna ad aver chiuso (si è spenta: tappo,
    // tasto, inattività) si aspetta qualche secondo: mentre si spegne non la si riprende al volo (resterebbe accesa)
    if knownID == peripheral.identifier {
      state = "waiting"
      let penOff = (error as? CBError)?.code == .peripheralDisconnected
      let rearm = { [weak self] in
        guard let self, let central = self.central, self.state == "waiting", self.knownID == peripheral.identifier else { return }
        central.connect(self.peripheral ?? peripheral, options: nil)
        // e la si cerca anche per servizio: alla prossima accensione può presentarsi con un altro identificativo
        self.watchForPen()
      }
      if penOff {
        endRearmTask()
        rearmTask = UIApplication.shared.beginBackgroundTask(withName: "neopen.rearm") { [weak self] in self?.endRearmTask() }
        DispatchQueue.main.asyncAfter(deadline: .now() + 4) { [weak self] in
          rearm()
          self?.endRearmTask()
        }
      } else {
        rearm()
      }
    } else {
      state = "noPen"
    }
  }

  func centralManager(_ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?) {
    log("Collegamento non riuscito\(error.map { " (\($0.localizedDescription))" } ?? ""): riprovo.")
    state = "waiting"
    DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in self?.waitForPen() }
  }
}

// MARK: - CBPeripheralDelegate (main queue)

extension PenBluetooth: CBPeripheralDelegate {
  func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
    let services = peripheral.services ?? []
    if let s = services.first(where: { $0.uuid == Self.service16 }) {
      peripheral.discoverCharacteristics([Self.notify16, Self.write16], for: s)
    } else if let s = services.first(where: { $0.uuid == Self.service128 }) {
      peripheral.discoverCharacteristics([Self.notify128, Self.write128], for: s)
    } else {
      log("La penna non espone il servizio atteso\(error.map { " (\($0.localizedDescription))" } ?? "").")
      central?.cancelPeripheralConnection(peripheral)
    }
  }

  func peripheral(_ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
    let chars = service.characteristics ?? []
    notifyChar = chars.first { $0.uuid == Self.notify16 || $0.uuid == Self.notify128 }
    writeChar = chars.first { $0.uuid == Self.write16 || $0.uuid == Self.write128 }
    guard let n = notifyChar, writeChar != nil else {
      log("Caratteristiche della penna mancanti.")
      central?.cancelPeripheralConnection(peripheral)
      return
    }
    if n.isNotifying {
      // channel already open (connection resumed by iOS after a relaunch): go
      state = "ready"
      emit("onReady")
    } else {
      peripheral.setNotifyValue(true, for: n)
    }
  }

  func peripheral(_ peripheral: CBPeripheral, didUpdateNotificationStateFor characteristic: CBCharacteristic, error: Error?) {
    guard characteristic.isNotifying else {
      log("La penna non ha aperto il canale\(error.map { " (\($0.localizedDescription))" } ?? "").")
      return
    }
    state = "ready"
    emit("onReady")
  }

  func peripheral(_ peripheral: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?) {
    guard let d = characteristic.value, !d.isEmpty else { return }
    emit("onData", ["base64": d.base64EncodedString()])
  }
}
