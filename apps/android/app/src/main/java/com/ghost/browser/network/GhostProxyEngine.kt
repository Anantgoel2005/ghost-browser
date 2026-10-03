package com.ghost.browser.network

import com.ghost.browser.model.GhostRouteSettings
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketException
import java.nio.charset.StandardCharsets
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

internal class GhostProxyEngine(
    initialSettings: GhostRouteSettings,
    private val onMetricsChanged: (GhostProxyMetrics) -> Unit,
) : AutoCloseable {
    @Volatile
    private var settings = initialSettings
    private val resolver = DnsOverHttpsResolver()
    private val running = AtomicBoolean(false)
    private val workers = Executors.newCachedThreadPool()
    private var serverSocket: ServerSocket? = null
    private val encryptedDnsResolutions = AtomicLong()
    private val systemDnsFallbacks = AtomicLong()
    private val blockedRequests = AtomicLong()
    private val tunneledConnections = AtomicLong()

    val port: Int
        get() = serverSocket?.localPort ?: 0

    fun start(): Int {
        check(running.compareAndSet(false, true)) { "Ghost proxy is already running" }
        val server = ServerSocket(0, 50, InetAddress.getByName(LOOPBACK))
        server.reuseAddress = true
        serverSocket = server
        workers.execute { acceptLoop(server) }
        publishMetrics()
        return server.localPort
    }

    fun updateSettings(value: GhostRouteSettings) {
        settings = value
    }

    private fun acceptLoop(server: ServerSocket) {
        while (running.get()) {
            try {
                val client = server.accept()
                client.tcpNoDelay = true
                workers.execute { handleClient(client) }
            } catch (_: SocketException) {
                if (running.get()) continue
            } catch (_: Exception) {
                // A malformed or interrupted connection must not stop the proxy.
            }
        }
    }

    private fun handleClient(client: Socket) {
        client.use { browserSocket ->
            val browserInput = BufferedInputStream(browserSocket.getInputStream())
            val browserOutput = BufferedOutputStream(browserSocket.getOutputStream())
            val requestLine = readAsciiLine(browserInput) ?: return
            val requestParts = requestLine.split(' ', limit = 3)
            if (requestParts.size < 3 || requestParts[0] != "CONNECT") {
                writeResponse(browserOutput, "405 Method Not Allowed", "Ghost Route only accepts HTTPS tunnels")
                return
            }

            while (true) {
                val header = readAsciiLine(browserInput) ?: return
                if (header.isEmpty()) break
            }

            val target = parseTarget(requestParts[1]) ?: run {
                writeResponse(browserOutput, "400 Bad Request", "Invalid tunnel target")
                return
            }

            if (settings.trackerBlocking && TrackerBlocklist.matches(target.host)) {
                blockedRequests.incrementAndGet()
                publishMetrics()
                writeResponse(browserOutput, "403 Forbidden", "Blocked by Ghost Route")
                return
            }

            val resolution = runCatching { resolver.resolve(target.host, settings.encryptedDns) }.getOrElse {
                writeResponse(browserOutput, "502 Bad Gateway", "Unable to resolve host")
                return
            }
            if (resolution.usedEncryptedDns) encryptedDnsResolutions.incrementAndGet()
            else systemDnsFallbacks.incrementAndGet()

            val upstream = Socket()
            try {
                upstream.tcpNoDelay = true
                upstream.connect(InetSocketAddress(resolution.address, target.port), CONNECT_TIMEOUT_MS)
                browserOutput.write("HTTP/1.1 200 Connection Established\r\n\r\n".toByteArray(StandardCharsets.US_ASCII))
                browserOutput.flush()
                tunneledConnections.incrementAndGet()
                publishMetrics()
                bridge(browserInput, browserOutput, upstream)
            } catch (_: Exception) {
                if (!upstream.isConnected) {
                    runCatching { writeResponse(browserOutput, "502 Bad Gateway", "Tunnel connection failed") }
                }
            } finally {
                runCatching { upstream.close() }
            }
        }
    }

    private fun bridge(
        browserInput: InputStream,
        browserOutput: OutputStream,
        upstream: Socket,
    ) {
        val upstreamInput = BufferedInputStream(upstream.getInputStream())
        val upstreamOutput = BufferedOutputStream(upstream.getOutputStream())
        val responsePump = workers.submit {
            runCatching { copy(upstreamInput, browserOutput) }
            runCatching { upstream.shutdownInput() }
        }

        try {
            copyBrowserToUpstream(browserInput, upstreamOutput)
        } finally {
            runCatching { upstream.shutdownOutput() }
            runCatching { responsePump.get() }
        }
    }

    private fun copyBrowserToUpstream(input: InputStream, output: OutputStream) {
        val buffer = ByteArray(BUFFER_SIZE)
        var firstWrite = true
        while (true) {
            val count = input.read(buffer)
            if (count < 0) break
            if (firstWrite && settings.tlsFragmentation && count > 1) {
                output.write(buffer, 0, 1)
                output.flush()
                Thread.sleep(FRAGMENT_DELAY_MS)
                output.write(buffer, 1, count - 1)
            } else {
                output.write(buffer, 0, count)
            }
            output.flush()
            firstWrite = false
        }
    }

    private fun copy(input: InputStream, output: OutputStream) {
        val buffer = ByteArray(BUFFER_SIZE)
        while (true) {
            val count = input.read(buffer)
            if (count < 0) break
            output.write(buffer, 0, count)
            output.flush()
        }
    }

    private fun readAsciiLine(input: InputStream): String? {
        val bytes = ArrayList<Byte>(64)
        while (bytes.size < MAX_LINE_BYTES) {
            val value = input.read()
            if (value < 0) return if (bytes.isEmpty()) null else bytes.toByteArray().toString(StandardCharsets.US_ASCII)
            if (value == '\n'.code) {
                if (bytes.lastOrNull() == '\r'.code.toByte()) bytes.removeAt(bytes.lastIndex)
                return bytes.toByteArray().toString(StandardCharsets.US_ASCII)
            }
            bytes.add(value.toByte())
        }
        return null
    }

    private fun parseTarget(authority: String): Target? {
        if (authority.startsWith('[')) {
            val closing = authority.indexOf(']')
            if (closing < 0) return null
            val host = authority.substring(1, closing)
            val port = authority.substring(closing + 1).removePrefix(":").toIntOrNull() ?: 443
            return Target(host, port)
        }
        val separator = authority.lastIndexOf(':')
        val host = if (separator > 0) authority.substring(0, separator) else authority
        val port = if (separator > 0) authority.substring(separator + 1).toIntOrNull() ?: 443 else 443
        return host.takeIf(String::isNotBlank)?.let { Target(it, port) }
    }

    private fun writeResponse(output: OutputStream, status: String, message: String) {
        val body = message.toByteArray(StandardCharsets.UTF_8)
        val headers = "HTTP/1.1 $status\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n"
        output.write(headers.toByteArray(StandardCharsets.US_ASCII))
        output.write(body)
        output.flush()
    }

    private fun publishMetrics() {
        onMetricsChanged(
            GhostProxyMetrics(
                encryptedDnsResolutions = encryptedDnsResolutions.get(),
                systemDnsFallbacks = systemDnsFallbacks.get(),
                blockedRequests = blockedRequests.get(),
                tunneledConnections = tunneledConnections.get(),
            ),
        )
    }

    override fun close() {
        if (!running.compareAndSet(true, false)) return
        runCatching { serverSocket?.close() }
        workers.shutdownNow()
    }

    private data class Target(val host: String, val port: Int)

    companion object {
        private const val LOOPBACK = "127.0.0.1"
        private const val CONNECT_TIMEOUT_MS = 10_000
        private const val BUFFER_SIZE = 16 * 1024
        private const val MAX_LINE_BYTES = 16 * 1024
        private const val FRAGMENT_DELAY_MS = 8L
    }
}

internal data class GhostProxyMetrics(
    val encryptedDnsResolutions: Long = 0,
    val systemDnsFallbacks: Long = 0,
    val blockedRequests: Long = 0,
    val tunneledConnections: Long = 0,
)

private object TrackerBlocklist {
    private val domains = setOf(
        "doubleclick.net",
        "googlesyndication.com",
        "googleadservices.com",
        "google-analytics.com",
        "app-measurement.com",
        "facebook.net",
        "connect.facebook.net",
        "scorecardresearch.com",
        "hotjar.com",
        "segment.io",
        "mixpanel.com",
        "amplitude.com",
    )

    fun matches(host: String): Boolean {
        val normalized = host.lowercase().trimEnd('.')
        return domains.any { normalized == it || normalized.endsWith(".$it") }
    }
}
