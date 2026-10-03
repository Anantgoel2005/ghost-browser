package com.ghost.browser.navigation

import org.junit.Assert.assertEquals
import org.junit.Test

class AddressResolverTest {
    @Test
    fun keepsFullyQualifiedUrls() {
        assertEquals("https://example.com/path", AddressResolver.resolve("https://example.com/path"))
    }

    @Test
    fun addsHttpsToHostNames() {
        assertEquals("https://example.com", AddressResolver.resolve("example.com"))
    }

    @Test
    fun supportsLocalDevelopmentHosts() {
        assertEquals("https://localhost:5173/app", AddressResolver.resolve("localhost:5173/app"))
    }

    @Test
    fun convertsTextToAnEncodedSearch() {
        assertEquals(
            "https://www.google.com/search?q=ghost%20browser",
            AddressResolver.resolve("ghost browser"),
        )
    }
}
