import Capacitor
import CoreLocation
import UIKit

/// Pantalla principal de la app: registra el envío de ubicación propio de N-ruta.
class NRutaViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(RastreoPlugin())
    }
}

/// Lo mismo que el servicio de Android: envía la posición durante el turno aunque la pantalla esté
/// apagada o haya otra app al frente. No usa la sesión: solo la llave de rastreo. El servidor responde
/// "false" cuando ya no hay turno y entonces se apaga solo.
/// Diferencia con Android: si la persona cierra la app deslizándola, iOS detiene el envío.
@objc(RastreoPlugin)
public class RastreoPlugin: CAPPlugin, CAPBridgedPlugin, CLLocationManagerDelegate {
    public let identifier = "RastreoPlugin"
    public let jsName = "Rastreo"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "iniciar", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "actualizar", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "detener", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "estado", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pantalla", returnType: CAPPluginReturnPromise)
    ]

    private struct Turno {
        let url: URL
        let apikey: String
        let llave: String
    }

    // Todo se lee y se escribe en el hilo principal.
    private var gestor: CLLocationManager?
    private var turno: Turno?
    private var pendiente: CAPPluginCall?
    private var total = 0
    private var entregadas = 0
    private var ultimoIntento = Date.distantPast
    private var ultimoEnvio = 0.0
    private var fallo: String?

    @objc func iniciar(_ call: CAPPluginCall) {
        guard let base = call.getString("url"), let url = URL(string: base + "/rest/v1/rpc/reportar_posicion"),
              let apikey = call.getString("apikey"), let llave = call.getString("llave") else {
            call.reject("Faltan datos.")
            return
        }
        let total = call.getInt("total", 0)
        let entregadas = call.getInt("entregadas", 0)
        DispatchQueue.main.async {
            self.turno = Turno(url: url, apikey: apikey, llave: llave)
            self.total = total
            self.entregadas = entregadas
            self.ultimoEnvio = 0
            self.fallo = nil
            let gestor = self.gestor ?? CLLocationManager()
            self.gestor = gestor
            gestor.delegate = self
            switch gestor.authorizationStatus {
            case .notDetermined:
                self.pendiente = call
                gestor.requestWhenInUseAuthorization()
            case .denied, .restricted:
                self.turno = nil
                call.reject("Permiso de ubicación denegado.")
            default:
                self.arrancar(gestor)
                call.resolve()
            }
        }
    }

    private func arrancar(_ gestor: CLLocationManager) {
        gestor.desiredAccuracy = kCLLocationAccuracyBest
        gestor.distanceFilter = kCLDistanceFilterNone
        gestor.pausesLocationUpdatesAutomatically = false
        gestor.allowsBackgroundLocationUpdates = true
        gestor.showsBackgroundLocationIndicator = true
        ultimoIntento = .distantPast
        gestor.startUpdatingLocation()
    }

    public func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        guard let call = pendiente, manager.authorizationStatus != .notDetermined else { return }
        pendiente = nil
        if manager.authorizationStatus == .authorizedWhenInUse || manager.authorizationStatus == .authorizedAlways {
            arrancar(manager)
            call.resolve()
        } else {
            turno = nil
            call.reject("Permiso de ubicación denegado.")
        }
    }

    public func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let turno = turno, let lugar = locations.last, Date().timeIntervalSince(ultimoIntento) >= 8 else { return }
        ultimoIntento = Date()
        enviar(turno, lugar.coordinate)
    }

    public func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        fallo = "Sin señal de GPS, reintentando…"
    }

    private func enviar(_ turno: Turno, _ punto: CLLocationCoordinate2D) {
        var pedido = URLRequest(url: turno.url, timeoutInterval: 10)
        pedido.httpMethod = "POST"
        pedido.setValue(turno.apikey, forHTTPHeaderField: "apikey")
        pedido.setValue("application/json", forHTTPHeaderField: "Content-Type")
        pedido.httpBody = try? JSONSerialization.data(withJSONObject: [
            "llave": turno.llave, "lat": punto.latitude, "lng": punto.longitude,
            "total": total, "entregadas": entregadas
        ] as [String: Any])
        URLSession.shared.dataTask(with: pedido) { datos, respuesta, error in
            DispatchQueue.main.async {
                // Puede haber terminado el turno mientras la petición iba en camino.
                guard self.turno?.llave == turno.llave else { return }
                let codigo = (respuesta as? HTTPURLResponse)?.statusCode
                if error != nil {
                    self.fallo = "Sin conexión: la ubicación se envía al volver la señal."
                } else if codigo != 200 {
                    self.fallo = "No se pudo enviar la ubicación (error \(codigo ?? 0))."
                } else if datos.flatMap({ String(data: $0, encoding: .utf8) })?.trimmingCharacters(in: .whitespacesAndNewlines) == "false" {
                    self.apagar()
                } else {
                    self.ultimoEnvio = (Date().timeIntervalSince1970 * 1000).rounded()
                    self.fallo = nil
                }
            }
        }.resume()
    }

    private func apagar() {
        turno = nil
        gestor?.stopUpdatingLocation()
        gestor?.allowsBackgroundLocationUpdates = false
    }

    @objc func actualizar(_ call: CAPPluginCall) {
        let total = call.getInt("total", 0)
        let entregadas = call.getInt("entregadas", 0)
        DispatchQueue.main.async {
            self.total = total
            self.entregadas = entregadas
            call.resolve()
        }
    }

    @objc func detener(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.apagar()
            self.ultimoEnvio = 0
            self.fallo = nil
            call.resolve()
        }
    }

    @objc func estado(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            var estado: PluginCallResultData = ["activo": self.turno != nil, "ultimoEnvio": self.ultimoEnvio]
            if let fallo = self.fallo { estado["error"] = fallo }
            call.resolve(estado)
        }
    }

    @objc func pantalla(_ call: CAPPluginCall) {
        let encendida = call.getBool("encendida", false)
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = encendida
            call.resolve()
        }
    }
}
