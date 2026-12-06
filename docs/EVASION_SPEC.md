# Technical Specification: SplitCast DPI Circumvention

## 1. Problem Statement

Commercial and state-level censorship appliances (Deep Packet Inspection middleboxes) intercept network traffic passing through internet exchange points (IXPs) and local Internet Service Providers (ISPs).

These middleboxes commonly rely on two inspection mechanisms:
1. **Unencrypted DNS Interception**: Intercepting plaintext UDP port 53 traffic to inject false IP responses (DNS poisoning).
2. **Plaintext SNI Filtering**: Passively inspecting the first packet of a TLS handshake (the ClientHello record) to extract the Server Name Indication (SNI) extension. If the hostname matches a blacklist, the middlebox injects TCP RST packets to tear down the connection.

## 2. SplitCast Architecture

GhostStack Shield resolves both vectors client-side without relying on remote VPN infrastructure.

### 2.1 Encrypted DNS Pipeline
- Domain queries bypass local network resolvers by transmitting DNS-over-HTTPS (RFC 8484) requests over TLS to Anycast endpoints (`1.1.1.1`, `8.8.8.8`, `9.9.9.9`).
- Successful A-record responses are cached in memory (TTL 300 seconds) to reduce latency on repeated requests.

### 2.2 TCP Stream Segmentation (SplitCast)

When a client initiates an outbound HTTPS connection through the proxy:
1. The proxy performs an encrypted DoH lookup to acquire the legitimate destination IP address.
2. The proxy initiates a direct TCP connection with the target server with `TCP_NODELAY` enabled to disable Nagle's coalescing algorithm.
3. Upon receiving the initial data block from the client socket, the proxy inspects the TLS record header:
   - Byte 0: `0x16` (TLS Handshake Record)
   - Byte 1–2: Protocol version (`0x03, 0x01` through `0x03, 0x03`)
4. When a TLS ClientHello is confirmed, the proxy splits the buffer:
   - **Segment 1**: The first $N$ bytes (where $N \in \{1, 2\}$ depending on configured stealth mode).
   - **Inter-segment Delay**: A brief pause ($\Delta t \in [10\text{ms}, 150\text{ms}]$) during which client socket reads are paused.
   - **Segment 2**: The remaining payload containing the cipher suites, extensions, and SNI.

### 2.3 Middlebox Failure Mechanism
Most high-throughput DPI devices operate with shallow per-connection state buffers to minimize memory consumption across millions of concurrent flows:
- The first packet received by the middlebox contains an incomplete TLS record header without an SNI extension.
- The middlebox classifies the packet as incomplete or non-matching and allows it to pass.
- By the time the second packet arrives, the middlebox session tracker has either expired the flow lookup state or treated the ongoing session as already permitted.
- The end destination web server's TCP stack reassembles the stream transparently, completing the standard TLS handshake.
