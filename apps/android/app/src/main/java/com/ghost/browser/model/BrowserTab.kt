package com.ghost.browser.model

import java.util.UUID
import kotlinx.serialization.Serializable

const val HOME_URL = "https://www.google.com/"

@Serializable
data class BrowserTab(
    val id: String = UUID.randomUUID().toString(),
    val url: String = HOME_URL,
    val title: String = "New tab",
    val isLoading: Boolean = false,
    val progress: Int = 0,
    val canGoBack: Boolean = false,
    val canGoForward: Boolean = false,
)

@Serializable
data class Bookmark(
    val id: String = UUID.randomUUID().toString(),
    val url: String,
    val title: String,
    val createdAt: Long = System.currentTimeMillis(),
)

@Serializable
data class HistoryEntry(
    val id: String = UUID.randomUUID().toString(),
    val url: String,
    val title: String,
    val visitedAt: Long = System.currentTimeMillis(),
)

enum class BrowserPanel {
    BROWSER,
    TABS,
    BOOKMARKS,
    HISTORY,
    SETTINGS,
}

@Serializable
data class GhostRouteSettings(
    val enabled: Boolean = false,
    val encryptedDns: Boolean = true,
    val trackerBlocking: Boolean = true,
    val tlsFragmentation: Boolean = false,
)

data class BrowserState(
    val tabs: List<BrowserTab> = listOf(BrowserTab()),
    val activeTabId: String = tabs.first().id,
    val bookmarks: List<Bookmark> = emptyList(),
    val history: List<HistoryEntry> = emptyList(),
    val ghostRoute: GhostRouteSettings = GhostRouteSettings(),
    val panel: BrowserPanel = BrowserPanel.BROWSER,
    val isRestored: Boolean = false,
) {
    val activeTab: BrowserTab
        get() = tabs.firstOrNull { it.id == activeTabId } ?: tabs.first()

    val isActivePageBookmarked: Boolean
        get() = bookmarks.any { it.url == activeTab.url }
}
