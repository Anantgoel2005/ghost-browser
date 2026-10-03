package com.ghost.browser.data

import android.content.Context
import com.ghost.browser.model.Bookmark
import com.ghost.browser.model.BrowserState
import com.ghost.browser.model.BrowserTab
import com.ghost.browser.model.HistoryEntry
import com.ghost.browser.model.GhostRouteSettings
import kotlinx.serialization.Serializable
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

@Serializable
data class StoredBrowserSession(
    val tabs: List<BrowserTab> = emptyList(),
    val activeTabId: String? = null,
    val bookmarks: List<Bookmark> = emptyList(),
    val history: List<HistoryEntry> = emptyList(),
    val ghostRoute: GhostRouteSettings = GhostRouteSettings(),
)

object BrowserSessionCodec {
    private val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
    }

    fun encode(session: StoredBrowserSession): String = json.encodeToString(session)

    fun decode(value: String): StoredBrowserSession = json.decodeFromString(value)
}

class BrowserSessionRepository(private val context: Context) {
    private val preferences = context.getSharedPreferences(PREFERENCES_NAME, Context.MODE_PRIVATE)

    fun load(): StoredBrowserSession = preferences.getString(SESSION_KEY, null)
        ?.let { encoded -> runCatching { BrowserSessionCodec.decode(encoded) }.getOrNull() }
        ?: StoredBrowserSession()

    fun save(state: BrowserState) {
        val stableTabs = state.tabs.map {
            it.copy(isLoading = false, progress = 0, canGoBack = false, canGoForward = false)
        }
        val stored = StoredBrowserSession(
            tabs = stableTabs,
            activeTabId = state.activeTabId,
            bookmarks = state.bookmarks,
            history = state.history.take(MAX_HISTORY_ITEMS),
            ghostRoute = state.ghostRoute,
        )

        preferences.edit().putString(SESSION_KEY, BrowserSessionCodec.encode(stored)).commit()
    }

    companion object {
        const val MAX_HISTORY_ITEMS = 500
        private const val PREFERENCES_NAME = "ghost_browser_state"
        private const val SESSION_KEY = "session_json"
    }
}
