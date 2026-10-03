package com.ghost.browser.state

import android.app.Application
import androidx.compose.runtime.State
import androidx.compose.runtime.mutableStateOf
import androidx.lifecycle.AndroidViewModel
import com.ghost.browser.data.BrowserSessionRepository
import com.ghost.browser.model.Bookmark
import com.ghost.browser.model.BrowserPanel
import com.ghost.browser.model.BrowserState
import com.ghost.browser.model.BrowserTab
import com.ghost.browser.model.HOME_URL
import com.ghost.browser.model.HistoryEntry
import com.ghost.browser.model.GhostRouteSettings
import com.ghost.browser.navigation.AddressResolver
import com.ghost.browser.network.GhostNetworkController

class BrowserViewModel(application: Application) : AndroidViewModel(application) {
    private val repository = BrowserSessionRepository(application)
    private val networkController = GhostNetworkController(application)
    private val _state = mutableStateOf(BrowserState())
    private var pendingInitialUrl: String? = null

    val state: State<BrowserState> = _state
    val networkStatus = networkController.status

    init {
        val stored = repository.load()
        val tabs = stored.tabs.ifEmpty { listOf(BrowserTab()) }
        val activeId = stored.activeTabId?.takeIf { id -> tabs.any { it.id == id } } ?: tabs.first().id
        _state.value = BrowserState(
            tabs = tabs,
            activeTabId = activeId,
            bookmarks = stored.bookmarks,
            history = stored.history,
            ghostRoute = stored.ghostRoute,
            isRestored = true,
        )
        networkController.configure(stored.ghostRoute)

        pendingInitialUrl?.let {
            pendingInitialUrl = null
            newTab(it)
        }
    }

    fun openInitialUrl(url: String?) {
        if (url.isNullOrBlank()) return
        if (!_state.value.isRestored) {
            pendingInitialUrl = url
        } else {
            newTab(url)
        }
    }

    fun navigate(input: String) {
        updateActive { it.copy(url = AddressResolver.resolve(input), isLoading = true) }
        showPanel(BrowserPanel.BROWSER)
        persistSoon()
    }

    fun newTab(url: String = HOME_URL) {
        val tab = BrowserTab(url = AddressResolver.resolve(url))
        _state.value = _state.value.copy(
            tabs = _state.value.tabs + tab,
            activeTabId = tab.id,
            panel = BrowserPanel.BROWSER,
        )
        persistSoon()
    }

    fun selectTab(id: String) {
        if (_state.value.tabs.none { it.id == id }) return
        _state.value = _state.value.copy(activeTabId = id, panel = BrowserPanel.BROWSER)
        persistSoon()
    }

    fun closeTab(id: String) {
        val current = _state.value
        val index = current.tabs.indexOfFirst { it.id == id }
        if (index < 0) return

        val remaining = current.tabs.filterNot { it.id == id }.ifEmpty { listOf(BrowserTab()) }
        val nextActive = if (id == current.activeTabId) {
            remaining.getOrElse(index.coerceAtMost(remaining.lastIndex)) { remaining.first() }.id
        } else {
            current.activeTabId
        }

        _state.value = current.copy(tabs = remaining, activeTabId = nextActive)
        persistSoon()
    }

    fun showPanel(panel: BrowserPanel) {
        _state.value = _state.value.copy(panel = panel)
    }

    fun toggleBookmark() {
        val current = _state.value
        val tab = current.activeTab
        val existing = current.bookmarks.firstOrNull { it.url == tab.url }
        val updated = if (existing != null) {
            current.bookmarks.filterNot { it.id == existing.id }
        } else {
            listOf(Bookmark(url = tab.url, title = tab.title)) + current.bookmarks
        }
        _state.value = current.copy(bookmarks = updated)
        persistSoon()
    }

    fun removeBookmark(id: String) {
        _state.value = _state.value.copy(bookmarks = _state.value.bookmarks.filterNot { it.id == id })
        persistSoon()
    }

    fun clearHistory() {
        _state.value = _state.value.copy(history = emptyList())
        persistSoon()
    }

    fun updateGhostRoute(settings: GhostRouteSettings) {
        _state.value = _state.value.copy(ghostRoute = settings)
        repository.save(_state.value)
        networkController.configure(settings)
    }

    fun updatePage(
        url: String? = null,
        title: String? = null,
        progress: Int? = null,
        canGoBack: Boolean? = null,
        canGoForward: Boolean? = null,
    ) {
        val previous = _state.value.activeTab
        updateActive {
            it.copy(
                url = url ?: it.url,
                title = title?.takeIf(String::isNotBlank) ?: it.title,
                progress = progress ?: it.progress,
                isLoading = (progress ?: it.progress) in 0..99,
                canGoBack = canGoBack ?: it.canGoBack,
                canGoForward = canGoForward ?: it.canGoForward,
            )
        }

        val active = _state.value.activeTab
        if ((url != null && url != previous.url) || (title != null && title != previous.title)) persistSoon()
        if (progress == 100 && active.url.startsWith("http")) recordHistory(active)
    }

    private fun recordHistory(tab: BrowserTab) {
        val current = _state.value
        val newest = current.history.firstOrNull()
        if (newest?.url == tab.url && System.currentTimeMillis() - newest.visitedAt < 10_000) return

        val entry = HistoryEntry(url = tab.url, title = tab.title)
        _state.value = current.copy(
            history = (listOf(entry) + current.history.filterNot { it.url == tab.url })
                .take(BrowserSessionRepository.MAX_HISTORY_ITEMS),
        )
        persistSoon()
    }

    private fun updateActive(transform: (BrowserTab) -> BrowserTab) {
        val current = _state.value
        _state.value = current.copy(
            tabs = current.tabs.map { if (it.id == current.activeTabId) transform(it) else it },
        )
    }

    private fun persistSoon() {
        if (!_state.value.isRestored) return
        repository.save(_state.value)
    }


    override fun onCleared() {
        networkController.close()
        super.onCleared()
    }
}
