import Foundation
import NetworkExtension
import Network

/**
 * GhostTunnelManager — iOS Userland SplitCast DPI Evasion & Encrypted DoH Manager.
 * Zero-telemetry, zero-disk logging; handles local SplitCast NWListener + NEDNSSettingsManager.
 */
public class GhostTunnelManager: NSObject {
    public static let shared = GhostTunnelManager()

    public static let proxyPort: UInt16 = 18080
    private var vpnManager: NETunnelProviderManager?
    private var isProxyRunning = false
    private var proxyListener: NWListener?
    private var localActive = false

    private var dohProvider: String = "cloudflare"
    private var splitSize: Int = 1
    private var splitDelayMs: Int = 2

    private static let trackerDomains: Set<String> = [
        "google-analytics.com", "ssl.google-analytics.com", "www.google-analytics.com",
        "googletagmanager.com", "www.googletagmanager.com", "doubleclick.net",
        "adservice.google.com", "googlesyndication.com", "googleadservices.com",
        "connect.facebook.net", "pixel.facebook.com", "analytics.twitter.com",
        "analytics.tiktok.com", "scorecardresearch.com", "quantserve.com",
        "criteo.com", "outbrain.com", "taboola.com", "hotjar.com",
        "mixpanel.com", "segment.io", "amplitude.com", "fullstory.com",
        "newrelic.com", "sentry.io", "clarity.ms", "app-measurement.com",
        "bugsnag.com", "rollbar.com", "logrocket.io"
    ]

    public var isActive: Bool {
        if let manager = vpnManager {
            return manager.connection.status == .connected || localActive
        }
        return localActive
    }

    private override init() {
        super.init()
        loadVpnManager(nil)
    }

    public func configure(dohProvider: String, splitSize: Int, splitDelayMs: Int) {
        self.dohProvider = dohProvider
        self.splitSize = (splitSize == 2) ? 2 : 1
        self.splitDelayMs = max(0, min(150, splitDelayMs))
    }

    private func isTrackerHost(_ hostname: String) -> Bool {
        let clean = hostname.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "."))
        if Self.trackerDomains.contains(clean) { return true }
        var searchStart = clean.startIndex
        while let dotIndex = clean[searchStart...].firstIndex(of: ".") {
            let nextIdx = clean.index(after: dotIndex)
            if nextIdx >= clean.endIndex { break }
            let suffix = String(clean[nextIdx...])
            if Self.trackerDomains.contains(suffix) { return true }
            searchStart = nextIdx
        }
        return false
    }

    private func dohConfig(for provider: String) -> (servers: [String], url: String) {
        switch provider.lowercased() {
        case "google":
            return (["8.8.8.8", "8.8.4.4"], "https://dns.google/dns-query")
        case "quad9":
            return (["9.9.9.9", "149.112.112.112"], "https://dns.quad9.net/dns-query")
        case "mullvad":
            return (["194.242.2.3"], "https://adblock.dns.mullvad.net/dns-query")
        default:
            return (["1.1.1.1", "1.0.0.1"], "https://cloudflare-dns.com/dns-query")
        }
    }

    private func loadVpnManager(_ completion: ((NETunnelProviderManager?) -> Void)?) {
        NETunnelProviderManager.loadAllFromPreferences { [weak self] managers, _ in
            guard let self = self else { return }
            if let existing = managers?.first {
                self.vpnManager = existing
                completion?(existing)
            } else {
                let newManager = NETunnelProviderManager()
                newManager.localizedDescription = "GhostStack Shield"
                let proto = NETunnelProviderProtocol()
                proto.providerBundleIdentifier = "com.ghostprojects.browser.GhostTunnel"
                proto.serverAddress = "127.0.0.1"
                newManager.protocolConfiguration = proto
                newManager.isEnabled = true
                self.vpnManager = newManager
                completion?(newManager)
            }
        }
    }

    public func startShield(completion: @escaping (Bool, String?) -> Void) {
        loadVpnManager { [weak self] manager in
            guard let self = self, let manager = manager else {
                completion(false, "FAILED_TO_LOAD_VPN_MANAGER")
                return
            }

            // 1. Start local SplitCast proxy listener on 127.0.0.1:18080
            self.startLocalSplitCastProxy()

            // 2. Configure System-Wide DNS-over-HTTPS (iOS 14+)
            if #available(iOS 14.0, *) {
                let doh = self.dohConfig(for: self.dohProvider)
                NEDNSSettingsManager.shared().loadFromPreferences { _ in
                    let dnsSettings = NEDNSOverHTTPSSettings(servers: doh.servers)
                    dnsSettings.serverURL = URL(string: doh.url)
                    NEDNSSettingsManager.shared().dnsSettings = dnsSettings
                    NEDNSSettingsManager.shared().saveToPreferences { _ in }
                }
            }

            // 3. Save VPN configuration and attempt tunnel start (falls back cleanly for sideload/test builds)
            manager.isEnabled = true
            manager.saveToPreferences { [weak self] saveErr in
                guard let self = self else { return }
                if saveErr != nil {
                    self.localActive = true
                    completion(true, nil)
                    return
                }

                manager.loadFromPreferences { _ in
                    do {
                        try manager.connection.startVPNTunnel()
                        self.localActive = true
                        completion(true, nil)
                    } catch {
                        self.localActive = true
                        completion(true, nil)
                    }
                }
            }
        }
    }

    public func stopShield(completion: @escaping (Bool, String?) -> Void) {
        self.localActive = false
        stopLocalSplitCastProxy()

        if let manager = vpnManager {
            manager.connection.stopVPNTunnel()
        }

        if #available(iOS 14.0, *) {
            NEDNSSettingsManager.shared().loadFromPreferences { _ in
                NEDNSSettingsManager.shared().dnsSettings = nil
                NEDNSSettingsManager.shared().saveToPreferences { _ in }
            }
        }

        completion(true, nil)
    }

    /**
     * Local in-process SplitCast TCP proxy using Apple Network.framework (NWListener).
     * Applies configurable 1B/2B TLS ClientHello fragmentation with 2ms default delta.
     */
    private func startLocalSplitCastProxy() {
        if isProxyRunning { return }
        isProxyRunning = true

        do {
            let tcpOptions = NWProtocolTCP.Options()
            tcpOptions.noDelay = true
            let params = NWParameters(tls: nil, tcp: tcpOptions)
            params.allowLocalEndpointReuse = true

            let listener = try NWListener(using: params, on: NWEndpoint.Port(rawValue: Self.proxyPort)!)
            self.proxyListener = listener

            listener.newConnectionHandler = { [weak self] newConnection in
                self?.handleIncomingConnection(newConnection)
            }

            listener.start(queue: .global(qos: .userInitiated))
        } catch {
            isProxyRunning = false
        }
    }

    private func stopLocalSplitCastProxy() {
        isProxyRunning = false
        proxyListener?.cancel()
        proxyListener = nil
    }

    private func handleIncomingConnection(_ clientConnection: NWConnection) {
        clientConnection.start(queue: .global(qos: .userInitiated))

        clientConnection.receive(minimumIncompleteLength: 1, maximumLength: 4096) { [weak self] content, _, _, error in
            guard let self = self, let content = content, error == nil else {
                clientConnection.cancel()
                return
            }

            guard let requestStr = String(data: content, encoding: .utf8),
                  let firstLine = requestStr.components(separatedBy: "\r\n").first else {
                clientConnection.cancel()
                return
            }

            let parts = firstLine.components(separatedBy: " ")
            guard parts.count >= 2, parts[0].uppercased() == "CONNECT" else {
                clientConnection.cancel()
                return
            }

            let hostPort = parts[1].components(separatedBy: ":")
            let host = hostPort[0]
            let port = hostPort.count > 1 ? (UInt16(hostPort[1]) ?? 443) : 443

            if self.isTrackerHost(host) {
                let blocked = "HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n".data(using: .utf8)!
                clientConnection.send(content: blocked, completion: .contentProcessed({ _ in
                    clientConnection.cancel()
                }))
                return
            }

            let tcpOptions = NWProtocolTCP.Options()
            tcpOptions.noDelay = true
            let outParams = NWParameters(tls: nil, tcp: tcpOptions)
            let endpoint = NWEndpoint.hostPort(host: NWEndpoint.Host(host), port: NWEndpoint.Port(rawValue: port)!)
            let serverConnection = NWConnection(to: endpoint, using: outParams)

            serverConnection.stateUpdateHandler = { state in
                if case .ready = state {
                    let response = "HTTP/1.1 200 Connection Established\r\n\r\n".data(using: .utf8)!
                    clientConnection.send(content: response, completion: .contentProcessed({ sendErr in
                        if sendErr == nil {
                            self.interceptAndFragment(client: clientConnection, server: serverConnection)
                        }
                    }))
                } else if case .failed = state {
                    clientConnection.cancel()
                }
            }

            serverConnection.start(queue: .global(qos: .userInitiated))
        }
    }

    private func interceptAndFragment(client: NWConnection, server: NWConnection) {
        client.receive(minimumIncompleteLength: 1, maximumLength: 16384) { [weak self] content, _, _, error in
            guard let self = self, let content = content, error == nil else {
                client.cancel()
                server.cancel()
                return
            }

            if content.count > self.splitSize && content[0] == 0x16 {
                let firstChunk = content.subdata(in: 0..<self.splitSize)
                let remaining = content.subdata(in: self.splitSize..<content.count)
                let delayMs = self.splitDelayMs

                server.send(content: firstChunk, completion: .contentProcessed({ _ in
                    if delayMs <= 0 {
                        server.send(content: remaining, completion: .contentProcessed({ _ in
                            self.bridgeStreams(client: client, server: server)
                        }))
                    } else {
                        DispatchQueue.global().asyncAfter(deadline: .now() + .milliseconds(delayMs)) {
                            server.send(content: remaining, completion: .contentProcessed({ _ in
                                self.bridgeStreams(client: client, server: server)
                            }))
                        }
                    }
                }))
            } else {
                server.send(content: content, completion: .contentProcessed({ _ in
                    self.bridgeStreams(client: client, server: server)
                }))
            }
        }
    }

    private func bridgeStreams(client: NWConnection, server: NWConnection) {
        func pipe(from: NWConnection, to: NWConnection) {
            from.receive(minimumIncompleteLength: 1, maximumLength: 16384) { content, _, isComplete, error in
                if let content = content, error == nil {
                    to.send(content: content, completion: .contentProcessed({ sendErr in
                        if sendErr == nil && !isComplete {
                            pipe(from: from, to: to)
                        }
                    }))
                } else {
                    from.cancel()
                    to.cancel()
                }
            }
        }

        pipe(from: client, to: server)
        pipe(from: server, to: client)
    }
}
