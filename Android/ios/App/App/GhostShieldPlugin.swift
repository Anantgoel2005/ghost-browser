import Foundation
import Capacitor

/**
 * GhostShieldPlugin — Capacitor Bridge for GhostStack Shield on iOS.
 * Configures local SplitCast proxy + NEDNSSettingsManager / NETunnelProviderManager.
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
        let dohProvider = call.getString("dohProvider") ?? "cloudflare"
        let splitSize = call.getInt("splitSize") ?? 1
        let splitDelay = call.getInt("splitDelay") ?? 2

        GhostTunnelManager.shared.configure(
            dohProvider: dohProvider,
            splitSize: splitSize,
            splitDelayMs: splitDelay
        )

        GhostTunnelManager.shared.startShield { success, error in
            if success {
                call.resolve([
                    "active": true,
                    "proxyPort": Int(GhostTunnelManager.proxyPort)
                ])
            } else {
                call.resolve([
                    "active": false,
                    "error": error ?? "VPN_START_FAILED"
                ])
            }
        }
    }

    @objc func stopShield(_ call: CAPPluginCall) {
        GhostTunnelManager.shared.stopShield { _, _ in
            call.resolve(["active": false])
        }
    }

    @objc func getStatus(_ call: CAPPluginCall) {
        call.resolve([
            "active": GhostTunnelManager.shared.isActive,
            "proxyPort": Int(GhostTunnelManager.proxyPort)
        ])
    }
}
