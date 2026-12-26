import CoreLocation
import Foundation

/// Tiene l'app davvero sveglia in sottofondo (iOS altrimenti la addormenta dopo pochi secondi), così i promemoria
/// delle attività possono far cambiare la scheda dello schermo bloccato e la Dynamic Island all'ora giusta.
/// Usa la posizione a bassa precisione (solo celle e Wi-Fi, niente GPS fisso): mai salvata né mandata da nessuna parte.
/// Si accende solo se lo chiedi tu (Penna → Avvisi → Promemoria delle attività) e va avviato con l'app aperta.
final class KeepAwake: NSObject, CLLocationManagerDelegate {
  static let shared = KeepAwake()
  private let manager = CLLocationManager()
  private var wanted = false

  override init() {
    super.init()
    manager.delegate = self
    manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
    manager.distanceFilter = 3000
    manager.pausesLocationUpdatesAutomatically = false
    manager.activityType = .other
  }

  /// "on", "ask" (permesso chiesto ora), "denied", "off".
  func start() -> String {
    wanted = true
    switch manager.authorizationStatus {
    case .notDetermined:
      manager.requestWhenInUseAuthorization()
      return "ask"
    case .denied, .restricted:
      return "denied"
    default:
      begin()
      return "on"
    }
  }

  func stop() {
    wanted = false
    manager.stopUpdatingLocation()
    manager.allowsBackgroundLocationUpdates = false
  }

  func status() -> String {
    switch manager.authorizationStatus {
    case .denied, .restricted: return "denied"
    case .notDetermined: return wanted ? "ask" : "off"
    default: return wanted ? "on" : "off"
    }
  }

  private func begin() {
    manager.allowsBackgroundLocationUpdates = true
    manager.showsBackgroundLocationIndicator = true
    manager.startUpdatingLocation()
  }

  func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    let s = manager.authorizationStatus
    if wanted && (s == .authorizedWhenInUse || s == .authorizedAlways) { begin() }
  }

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    // la posizione non serve: basta che gli aggiornamenti siano attivi perché iOS non addormenti l'app
  }

  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {}
}
