import Foundation
import Capacitor

/**
 * GhostShieldPlugin — Capacitor Bridge for GhostStack Shield on iOS.
 * Interacts with NETunnelProviderManager and NEDNSSettingsManager for system-wide protection.
 */
@objc(GhostShieldPlugin)
public class GhostShieldPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "GhostShieldPlugin"
    public let jsName = "GhostShield"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "startShield", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopShield", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getStatus", returnType: CAPPluginReturnPromise)
    ]

    @objc func startShield(_ call: CAPPluginCall) {
        GhostTunnelManager.shared.startShield { success, error in
            if success {
                call.resolve(["active": true])
            } else {
                call.resolve(["active": false, "error": error ?? "VPN_START_FAILED"])
            }
        }
    }

    @objc func stopShield(_ call: CAPPluginCall) {
        GhostTunnelManager.shared.stopShield { success, error in
            call.resolve(["active": false])
        }
    }

    @objc func getStatus(_ call: CAPPluginCall) {
        let active = GhostTunnelManager.shared.isActive
        call.resolve(["active": active])
    }
}
