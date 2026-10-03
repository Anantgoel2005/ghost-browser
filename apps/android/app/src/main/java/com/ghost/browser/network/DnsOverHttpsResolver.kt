package com.ghost.browser.network

import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.URL
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.util.concurrent.ConcurrentHashMap

internal class DnsOverHttpsResolver {
    private data class CachedAddress(
        val address: InetAddress,
        val expiresAt: Long,
        val usedEncryptedDns: Boolean,
    )

    private val cache = ConcurrentHashMap<String, CachedAddress>()

    fun resolve(host: String, encryptedDns: Boolean): Resolution {
        if (isIpAddress(host)) return Resolution(InetAddress.getByName(host), true)

        val key = host.lowercase()
        cache[key]?.takeIf { it.expiresAt > System.currentTimeMillis() }?.let {
            return Resolution(it.address, it.usedEncryptedDns)
        }

        if (encryptedDns) {
            runCatching { queryCloudflare(key) }.getOrNull()?.let { address ->
                cache[key] = CachedAddress(
                    address = address,
                    expiresAt = System.currentTimeMillis() + CACHE_TTL_MS,
                    usedEncryptedDns = true,
                )
                return Resolution(address, true)
            }
        }

        val address = InetAddress.getAllByName(key).first()
        cache[key] = CachedAddress(
            address = address,
            expiresAt = System.currentTimeMillis() + FALLBACK_TTL_MS,
            usedEncryptedDns = false,
        )
        return Resolution(address, false)
    }

    private fun queryCloudflare(host: String): InetAddress? {
        val encoded = URLEncoder.encode(host, StandardCharsets.UTF_8.name())
        val connection = URL("https://1.1.1.1/dns-query?name=$encoded&type=A").openConnection() as HttpURLConnection
        return try {
            connection.connectTimeout = 4_000
            connection.readTimeout = 4_000
            connection.setRequestProperty("Accept", "application/dns-json")
            connection.setRequestProperty("Host", "cloudflare-dns.com")
            connection.setRequestProperty("User-Agent", "GhostBrowser-Android")
            if (connection.responseCode !in 200..299) return null

            val response = connection.inputStream.bufferedReader().use { it.readText() }
            IPV4_DATA.findAll(response)
                .map { match -> match.groupValues[1] }
                .firstOrNull(::isIpAddress)
                ?.let(InetAddress::getByName)
        } finally {
            connection.disconnect()
        }
    }

    private fun isIpAddress(value: String): Boolean = IPV4.matches(value) || value.contains(':')

    data class Resolution(val address: InetAddress, val usedEncryptedDns: Boolean)

    companion object {
        private val IPV4 = Regex("^(?:[0-9]{1,3}\\.){3}[0-9]{1,3}$")
        private val IPV4_DATA = Regex("\\\"data\\\"\\s*:\\s*\\\"((?:[0-9]{1,3}\\.){3}[0-9]{1,3})\\\"")
        private const val CACHE_TTL_MS = 5 * 60 * 1000L
        private const val FALLBACK_TTL_MS = 60 * 1000L
    }
}
