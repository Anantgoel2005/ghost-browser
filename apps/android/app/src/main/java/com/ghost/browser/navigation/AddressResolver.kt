package com.ghost.browser.navigation

import java.net.URLEncoder
import java.nio.charset.StandardCharsets

object AddressResolver {
    private val explicitScheme = Regex("^[a-zA-Z][a-zA-Z0-9+.-]*://")
    private val hostLike = Regex(
        "^(localhost|(?:[a-zA-Z0-9-]+\\.)+[a-zA-Z]{2,}|(?:\\d{1,3}\\.){3}\\d{1,3})(?::\\d+)?(?:[/].*)?$",
    )

    fun resolve(input: String): String {
        val value = input.trim()
        if (value.isBlank()) return "https://www.google.com/"

        if (explicitScheme.containsMatchIn(value)) return value
        if (hostLike.matches(value)) return "https://$value"

        val query = URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20")
        return "https://www.google.com/search?q=$query"
    }
}
