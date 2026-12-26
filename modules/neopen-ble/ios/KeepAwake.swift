import CoreLocation
import Foundation

/// Tiene l'app davvero sveglia in sottofondo (iOS altrimenti la addormenta dopo pochi secondi), così i promemoria
/// delle attività possono far cambiare la scheda dello schermo bloccato e la Dynamic Island all'ora giusta.
/// Usa la posizione (mai salvata né mandata da nessuna parte). Si accende solo se lo chiedi tu
/// (Penna → Avvisi → Promemoria delle attività) e va avviato con l'app aperta.
///
/// Prima chiedeva aggiornamenti solo ogni 3 km: da fermo iOS dopo pochi secondi smetteva di cercare la posizione
/// (la freccetta spariva) e l'app tornava ad addormentarsi. Ora: aggiornamenti continui a bassa precisione, la
/// "sessione in sottofondo" di iOS 17 (fatta apposta per le app col permesso «Mentre usi l'app»), e ripartenza se iOS
/// li mette in pausa o dà un errore. Quello che succede va nel Registro.
final class KeepAwake: NSObject, CLLocationManagerDelegate {
  static let shared = KeepAwake()
  private let manager = CLLocationManager()
  private var wanted = false
  private var running = false
  private var firstFix = false
  /// CLBackgroundActivitySession (iOS 17+), tenuta finché è acceso.
  private var session: AnyObject?

  override init() {
    super.init()
    manager.delegate = self
    manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
    manager.distanceFilter = kCLDistanceFilterNone
    manager.pausesLocationUpdatesAutomatically = false
    manager.activityType = .other
  }

  private func log(_ m: String) { PenBluetooth.shared.log("Tieni sveglia l'app: \(m)") }

  /// "on", "ask" (permesso chiesto ora), "denied".
  func start() -> String {
    wanted = true
    switch manager.authorizationStatus {
    case .notDetermined:
      manager.requestWhenInUseAuthorization()
      return "ask"
    case .denied, .restricted:
      log("la posizione è negata (Impostazioni → NeoTransfer → Posizione → «Mentre usi l'app»).")
      return "denied"
    default:
      begin()
      return "on"
    }
  }

  func stop() {
    let was = running
    wanted = false
    running = false
    manager.stopUpdatingLocation()
    manager.allowsBackgroundLocationUpdates = false
    if #available(iOS 17.0, *) { (session as? CLBackgroundActivitySession)?.invalidate() }
    session = nil
    if was { log("spento.") }
  }

  func status() -> String {
    switch manager.authorizationStatus {
    case .denied, .restricted: return "denied"
    case .notDetermined: return wanted ? "ask" : "off"
    default: return wanted && running ? "on" : wanted ? "ask" : "off"
    }
  }

  private func begin() {
    manager.allowsBackgroundLocationUpdates = true
    manager.showsBackgroundLocationIndicator = true
    if #available(iOS 17.0, *), session == nil { session = CLBackgroundActivitySession() }
    manager.startUpdatingLocation()
    if !running { log("acceso: l'app resta sveglia in sottofondo.") }
    running = true
  }

  func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    let s = manager.authorizationStatus
    guard wanted else { return }
    if s == .authorizedWhenInUse || s == .authorizedAlways { begin() }
    else if s == .denied || s == .restricted {
      running = false
      log("la posizione è stata negata: l'app non può restare sveglia.")
    }
  }

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    // la posizione non serve: basta che gli aggiornamenti siano attivi perché iOS non addormenti l'app
    if !firstFix {
      firstFix = true
      log("posizione ricevuta, attivo.")
    }
  }

  func locationManagerDidPauseLocationUpdates(_ manager: CLLocationManager) {
    guard wanted else { return }
    log("iOS ha messo in pausa la posizione: riparto.")
    manager.startUpdatingLocation()
  }

  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    guard wanted else { return }
    let code = (error as? CLError)?.code
    if code == .denied {
      running = false
      log("posizione negata da iOS.")
      return
    }
    // locationUnknown capita da fermo o al chiuso: iOS continua a provare da solo
    if code == .locationUnknown { return }
    log("errore della posizione (\(error.localizedDescription)): riparto tra poco.")
    DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak self] in
      guard let self, self.wanted else { return }
      self.manager.startUpdatingLocation()
    }
  }
}
