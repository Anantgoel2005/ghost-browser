package com.ghost.browser.data

import com.ghost.browser.model.Bookmark
import com.ghost.browser.model.BrowserTab
import com.ghost.browser.model.HistoryEntry
import org.junit.Assert.assertEquals
import org.junit.Test

class BrowserSessionCodecTest {
    @Test
    fun roundTripsTabsBookmarksAndHistory() {
        val session = StoredBrowserSession(
            tabs = listOf(BrowserTab(id = "tab-1", url = "https://example.com", title = "Example")),
            activeTabId = "tab-1",
            bookmarks = listOf(Bookmark(id = "bookmark-1", url = "https://example.com", title = "Example")),
            history = listOf(HistoryEntry(id = "history-1", url = "https://example.com", title = "Example")),
        )

        assertEquals(session, BrowserSessionCodec.decode(BrowserSessionCodec.encode(session)))
    }
}
