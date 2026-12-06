# GhostStack Shield

GhostStack Shield is a cross-platform Deep Packet Inspection (DPI) circumvention tool and encrypted DNS proxy. It allows desktop and mobile operating systems to bypass middlebox filtering and Server Name Indication (SNI) blocking through client-side TCP segmentation and DNS-over-HTTPS.

---

## Key Features

- **Strictly Zero Telemetry & Zero Disk Logs**: No remote telemetry workers, no persistent device IDs, no external IP/geolocation tracking, and no browsing history written to disk. Ephemeral UI windows launch in isolated InPrivate mode and wipe temporary artifacts on exit.
- **High-Speed SplitCast TLS Fragmentation**: Splits outgoing TLS ClientHello records across TCP segments with `TCP_NODELAY` and a 2ms micro-gap (configurable 0–150ms), evading SNI inspection at near-native speed.
- **RFC 8484 HTTP/2 Wire DoH**: Resolves domains using binary wire-format `application/dns-message` over multiplexed HTTP/2 directly to Anycast IPs (Mullvad Zero-Log Adblock, Cloudflare, Quad9, AdGuard, Google) — eliminating OS DNS leaks and query-string exposure.
- **True IP Anonymity Mode (Fail-Closed Tor SOCKS5h)**: Optional Onion routing chains TCP and DNS resolution remotely through a local Tor SOCKS5h circuit with a fail-closed kill-switch.
- **Tracker Blocking & Header Hardening**: Blocks third-party analytics/telemetry domains at proxy level, strips URL tracking parameters (`utm_*`, `fbclid`, `gclid`), and enforces `Sec-GPC: 1`.
- **Zero Kernel Drivers Required**: Operates in userland, compatible with Windows Smart App Control.
- **Cross-Platform Support**:
  - **Windows**: Portable zero-install bundle and standard setup wizard.
  - **Android**: Standalone APK utilizing Android `VpnService` with zero-log Anycast DoH and tracker blocking.
  - **iOS**: Apple zero-log ad-blocking encrypted DNS profile (`.mobileconfig`).

---

## Technical Overview

```
[ Application (Browser/Client) ]
               │
               ▼
   [ GhostStack Local Proxy ]
         │               │
         │ (DoH Query)   │ (TCP Connect + Fragmentation)
         ▼               ▼
  [ Encrypted DNS ]   [ Target Server ]
  (Bypasses Poison)   (Bypasses Middlebox SNI Inspection)
```

1. **DNS Resolution**: The target domain is looked up via an encrypted HTTPS query directly to Anycast DoH resolvers. Local ISP DNS servers are never queried.
2. **TCP Connection**: The proxy connects to the remote server IP and establishes a transparent tunnel.
3. **Fragmentation (SplitCast)**: Upon intercepting the TLS ClientHello packet (`0x16`), the proxy transmits the initial segment (1 or 2 bytes), pauses for a configurable delay (`10–150ms`), and transmits the remainder. Middleboxes inspecting shallow packet buffers fail to parse the incomplete SNI and pass the stream unhindered.

---

## Quick Start (Windows)

### Running from Source
```bash
# Clone the repository
git clone https://github.com/ghoststack/ghoststack-shield.git
cd ghoststack-shield

# Install dependencies
npm install

# Start the HUD and local proxy
npm run shield
```

### Building the Portable Release
```bash
npm run shield:build
```
Build outputs are generated in the `release/` directory:
- `GhostStack-Shield-Setup-v1.1.exe`
- `GhostStack-Shield-v1.1-win-x64.zip`

---

## Project Structure

- `scripts/ghoststack-gui.mjs`: Core local proxy, DoH engine, and WebSocket broadcaster.
- `scripts/ghoststack-gui.html`: Standalone cyberpunk dashboard interface.
- `scripts/build-portable.mjs`: Bundling script producing portable distribution packages.
- `Android/`: Android application integrating SplitCast over local VpnService.
- `release/`: Ready-to-deploy installers, archives, and configuration profiles.
