package com.ghost.browser.ui

import android.content.Intent
import android.webkit.WebView
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.automirrored.rounded.OpenInNew
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Bookmark
import androidx.compose.material.icons.rounded.BookmarkBorder
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.MoreVert
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.ghost.browser.model.Bookmark
import com.ghost.browser.model.BrowserPanel
import com.ghost.browser.model.BrowserTab
import com.ghost.browser.model.HOME_URL
import com.ghost.browser.model.HistoryEntry
import com.ghost.browser.model.GhostRouteSettings
import com.ghost.browser.network.GhostNetworkStatus
import com.ghost.browser.state.BrowserViewModel
import com.ghost.browser.ui.components.BrowserWebView
import java.text.DateFormat
import java.util.Date

@Composable
fun GhostBrowserApp(
    viewModel: BrowserViewModel,
    incomingUrl: String?,
    incomingRequestId: Long,
) {
    val state by viewModel.state
    val networkStatus by viewModel.networkStatus
    val context = LocalContext.current
    var webView by remember { mutableStateOf<WebView?>(null) }

    LaunchedEffect(incomingRequestId) {
        viewModel.openInitialUrl(incomingUrl)
    }

    if (!state.isRestored) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            CircularProgressIndicator()
        }
        return
    }

    BackHandler(enabled = state.panel != BrowserPanel.BROWSER || webView?.canGoBack() == true) {
        if (state.panel != BrowserPanel.BROWSER) {
            viewModel.showPanel(BrowserPanel.BROWSER)
        } else {
            webView?.goBack()
        }
    }

    fun shareCurrentPage() {
        val share = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_SUBJECT, state.activeTab.title)
            putExtra(Intent.EXTRA_TEXT, state.activeTab.url)
        }
        context.startActivity(Intent.createChooser(share, "Share page"))
    }

    BoxWithConstraints(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background),
    ) {
        val expanded = maxWidth >= 840.dp

        Row(Modifier.fillMaxSize()) {
            AnimatedVisibility(visible = expanded) {
                DesktopTabRail(
                    tabs = state.tabs,
                    activeTabId = state.activeTabId,
                    onSelect = viewModel::selectTab,
                    onClose = viewModel::closeTab,
                    onNewTab = viewModel::newTab,
                )
            }

            Column(Modifier.weight(1f).fillMaxHeight()) {
                AddressBar(
                    tab = state.activeTab,
                    tabCount = state.tabs.size,
                    showNavigationControls = expanded,
                    isBookmarked = state.isActivePageBookmarked,
                    onNavigate = viewModel::navigate,
                    onBack = { webView?.goBack() },
                    onForward = { webView?.goForward() },
                    onReload = { webView?.reload() },
                    onHome = { viewModel.navigate(HOME_URL) },
                    onShowTabs = { viewModel.showPanel(BrowserPanel.TABS) },
                    onNewTab = viewModel::newTab,
                    onToggleBookmark = viewModel::toggleBookmark,
                    onShowBookmarks = { viewModel.showPanel(BrowserPanel.BOOKMARKS) },
                    onShowHistory = { viewModel.showPanel(BrowserPanel.HISTORY) },
                    onShowSettings = { viewModel.showPanel(BrowserPanel.SETTINGS) },
                    onShare = ::shareCurrentPage,
                )

                if (state.activeTab.isLoading && state.panel == BrowserPanel.BROWSER) {
                    LinearProgressIndicator(
                        progress = { state.activeTab.progress / 100f },
                        modifier = Modifier.fillMaxWidth().height(2.dp),
                    )
                } else {
                    Spacer(Modifier.height(2.dp))
                }

                Crossfade(
                    targetState = state.panel,
                    animationSpec = tween(180),
                    label = "browser-content",
                    modifier = Modifier.weight(1f).fillMaxWidth(),
                ) { panel ->
                    when (panel) {
                        BrowserPanel.TABS -> TabSwitcher(
                            tabs = state.tabs,
                            activeTabId = state.activeTabId,
                            onSelect = viewModel::selectTab,
                            onClose = viewModel::closeTab,
                            onNewTab = viewModel::newTab,
                            onDismiss = { viewModel.showPanel(BrowserPanel.BROWSER) },
                        )

                        BrowserPanel.BOOKMARKS -> BookmarkPanel(
                            bookmarks = state.bookmarks,
                            onOpen = viewModel::newTab,
                            onRemove = viewModel::removeBookmark,
                            onDismiss = { viewModel.showPanel(BrowserPanel.BROWSER) },
                        )

                        BrowserPanel.HISTORY -> HistoryPanel(
                            history = state.history,
                            onOpen = viewModel::newTab,
                            onClear = viewModel::clearHistory,
                            onDismiss = { viewModel.showPanel(BrowserPanel.BROWSER) },
                        )

                        BrowserPanel.SETTINGS -> GhostRoutePanel(
                            settings = state.ghostRoute,
                            status = networkStatus,
                            onSettingsChanged = viewModel::updateGhostRoute,
                            onDismiss = { viewModel.showPanel(BrowserPanel.BROWSER) },
                        )

                        BrowserPanel.BROWSER -> BrowserWebView(
                            url = state.activeTab.url,
                            modifier = Modifier.fillMaxSize(),
                            onWebViewReady = { webView = it },
                            onUrlChanged = { viewModel.updatePage(url = it) },
                            onTitleChanged = { viewModel.updatePage(title = it) },
                            onProgressChanged = { viewModel.updatePage(progress = it) },
                            onNavigationStateChanged = { back, forward ->
                                viewModel.updatePage(canGoBack = back, canGoForward = forward)
                            },
                            onOpenNewTab = viewModel::newTab,
                        )
                    }
                }

                if (!expanded && state.panel == BrowserPanel.BROWSER) {
                    CompactNavigationBar(
                        tab = state.activeTab,
                        onBack = { webView?.goBack() },
                        onForward = { webView?.goForward() },
                        onReload = { webView?.reload() },
                        onHome = { viewModel.navigate(HOME_URL) },
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AddressBar(
    tab: BrowserTab,
    tabCount: Int,
    showNavigationControls: Boolean,
    isBookmarked: Boolean,
    onNavigate: (String) -> Unit,
    onBack: () -> Unit,
    onForward: () -> Unit,
    onReload: () -> Unit,
    onHome: () -> Unit,
    onShowTabs: () -> Unit,
    onNewTab: (String) -> Unit,
    onToggleBookmark: () -> Unit,
    onShowBookmarks: () -> Unit,
    onShowHistory: () -> Unit,
    onShowSettings: () -> Unit,
    onShare: () -> Unit,
) {
    var address by remember(tab.id, tab.url) { mutableStateOf(tab.url) }
    var editing by remember { mutableStateOf(false) }
    var menuOpen by remember { mutableStateOf(false) }
    val focusManager = LocalFocusManager.current
    val keyboardController = LocalSoftwareKeyboardController.current

    Surface(color = MaterialTheme.colorScheme.surface) {
        Column(Modifier.statusBarsPadding()) {
            Row(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 7.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (showNavigationControls) {
                    IconButton(onClick = onBack, enabled = tab.canGoBack) {
                        Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back")
                    }
                    IconButton(onClick = onForward, enabled = tab.canGoForward) {
                        Icon(Icons.AutoMirrored.Rounded.ArrowForward, contentDescription = "Forward")
                    }
                }

                TextField(
                    value = if (editing) address else tab.url,
                    onValueChange = { address = it },
                    modifier = Modifier
                        .weight(1f)
                        .onFocusChanged { focusState ->
                            if (focusState.isFocused) {
                                address = tab.url
                                editing = true
                            } else {
                                editing = false
                            }
                        },
                    singleLine = true,
                    shape = RoundedCornerShape(24.dp),
                    leadingIcon = {
                        Icon(
                            if (tab.url.startsWith("https://")) Icons.Rounded.Lock else Icons.Rounded.Info,
                            contentDescription = "Connection information",
                            modifier = Modifier.size(17.dp),
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    },
                    placeholder = { Text("Search or enter address") },
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Go),
                    keyboardActions = KeyboardActions(onGo = {
                        onNavigate(address)
                        editing = false
                        focusManager.clearFocus()
                        keyboardController?.hide()
                    }),
                    colors = TextFieldDefaults.colors(
                        focusedContainerColor = MaterialTheme.colorScheme.surfaceVariant,
                        unfocusedContainerColor = MaterialTheme.colorScheme.surfaceVariant,
                        focusedIndicatorColor = Color.Transparent,
                        unfocusedIndicatorColor = Color.Transparent,
                    ),
                )

                if (showNavigationControls) {
                    IconButton(onClick = onReload) {
                        Icon(Icons.Rounded.Refresh, contentDescription = "Reload")
                    }
                }
                TabCountButton(count = tabCount, onClick = onShowTabs)
                if (showNavigationControls) {
                    IconButton(onClick = onHome) {
                        Icon(Icons.Rounded.Home, contentDescription = "Home")
                    }
                }
                Box {
                    IconButton(onClick = {
                        focusManager.clearFocus()
                        keyboardController?.hide()
                        menuOpen = true
                    }) {
                        Icon(Icons.Rounded.MoreVert, contentDescription = "Browser menu")
                    }
                    DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                        DropdownMenuItem(
                            text = { Text("New tab") },
                            leadingIcon = { Icon(Icons.Rounded.Add, contentDescription = null) },
                            onClick = {
                                menuOpen = false
                                onNewTab(HOME_URL)
                            },
                        )
                        DropdownMenuItem(
                            text = { Text(if (isBookmarked) "Remove bookmark" else "Bookmark page") },
                            leadingIcon = {
                                Icon(
                                    if (isBookmarked) Icons.Rounded.Bookmark else Icons.Rounded.BookmarkBorder,
                                    contentDescription = null,
                                )
                            },
                            onClick = {
                                menuOpen = false
                                onToggleBookmark()
                            },
                        )
                        DropdownMenuItem(
                            text = { Text("Bookmarks") },
                            leadingIcon = { Icon(Icons.Rounded.Bookmark, contentDescription = null) },
                            onClick = {
                                menuOpen = false
                                onShowBookmarks()
                            },
                        )
                        DropdownMenuItem(
                            text = { Text("History") },
                            leadingIcon = { Icon(Icons.Rounded.History, contentDescription = null) },
                            onClick = {
                                menuOpen = false
                                onShowHistory()
                            },
                        )
                        DropdownMenuItem(
                            text = { Text("Share") },
                            leadingIcon = { Icon(Icons.Rounded.Share, contentDescription = null) },
                            onClick = {
                                menuOpen = false
                                onShare()
                            },
                        )
                        DropdownMenuItem(
                            text = { Text("Ghost Route") },
                            leadingIcon = { Icon(Icons.Rounded.Shield, contentDescription = null) },
                            onClick = {
                                menuOpen = false
                                onShowSettings()
                            },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun GhostRoutePanel(
    settings: GhostRouteSettings,
    status: GhostNetworkStatus,
    onSettingsChanged: (GhostRouteSettings) -> Unit,
    onDismiss: () -> Unit,
) {
    Surface(
        modifier = Modifier.fillMaxSize(),
        color = MaterialTheme.colorScheme.background,
        contentColor = MaterialTheme.colorScheme.onBackground,
    ) {
        Column(
            modifier = Modifier.fillMaxSize().navigationBarsPadding().padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            PanelHeader(title = "Ghost Route", onDismiss = onDismiss)

            Surface(
                shape = RoundedCornerShape(20.dp),
                color = if (status.active) {
                    MaterialTheme.colorScheme.primaryContainer
                } else {
                    MaterialTheme.colorScheme.surfaceVariant
                },
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(18.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    Icon(Icons.Rounded.Shield, contentDescription = null, modifier = Modifier.size(30.dp))
                    Column(Modifier.weight(1f)) {
                        Text(status.message, fontWeight = FontWeight.SemiBold)
                        Text(
                            if (status.active) "HTTPS traffic is routed through the on-device privacy engine."
                            else "Enable it to use encrypted DNS and optional compatibility routing.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }

            GhostRouteSwitch(
                title = "Enable Ghost Route",
                description = "Routes HTTPS through a loopback-only proxy. Certificate validation remains enabled.",
                checked = settings.enabled,
                onCheckedChange = { onSettingsChanged(settings.copy(enabled = it)) },
            )
            HorizontalDivider(color = MaterialTheme.colorScheme.outline.copy(alpha = 0.35f))
            GhostRouteSwitch(
                title = "Encrypted DNS",
                description = "Resolves tunnel destinations over HTTPS, with system DNS as a fallback.",
                checked = settings.encryptedDns,
                enabled = settings.enabled,
                onCheckedChange = { onSettingsChanged(settings.copy(encryptedDns = it)) },
            )
            GhostRouteSwitch(
                title = "Block known trackers",
                description = "Rejects connections to a conservative built-in tracker list before they leave the device.",
                checked = settings.trackerBlocking,
                enabled = settings.enabled,
                onCheckedChange = { onSettingsChanged(settings.copy(trackerBlocking = it)) },
            )
            GhostRouteSwitch(
                title = "TLS compatibility fragmentation",
                description = "Splits the first encrypted handshake write. Experimental; use only on networks where normal loading fails.",
                checked = settings.tlsFragmentation,
                enabled = settings.enabled,
                onCheckedChange = { onSettingsChanged(settings.copy(tlsFragmentation = it)) },
            )

            if (settings.enabled) {
                Surface(shape = RoundedCornerShape(16.dp), color = MaterialTheme.colorScheme.surface) {
                    Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("This session", fontWeight = FontWeight.SemiBold)
                        Text("Secure tunnels: ${status.tunneledConnections}")
                        Text("Encrypted DNS resolutions: ${status.encryptedDnsResolutions}")
                        Text("System DNS fallbacks: ${status.systemDnsFallbacks}")
                        Text("Tracker connections blocked: ${status.blockedRequests}")
                    }
                }
            }

            Text(
                "Ghost Route never disables TLS certificate checks and does not decrypt page contents.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

@Composable
private fun GhostRouteSwitch(
    title: String,
    description: String,
    checked: Boolean,
    enabled: Boolean = true,
    onCheckedChange: (Boolean) -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(Modifier.weight(1f)) {
            Text(title, fontWeight = FontWeight.Medium)
            Text(
                description,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Switch(checked = checked, onCheckedChange = onCheckedChange, enabled = enabled)
    }
}

@Composable
private fun CompactNavigationBar(
    tab: BrowserTab,
    onBack: () -> Unit,
    onForward: () -> Unit,
    onReload: () -> Unit,
    onHome: () -> Unit,
) {
    Surface(color = MaterialTheme.colorScheme.surface) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = 22.dp, vertical = 4.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onBack, enabled = tab.canGoBack) {
                Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back")
            }
            IconButton(onClick = onForward, enabled = tab.canGoForward) {
                Icon(Icons.AutoMirrored.Rounded.ArrowForward, contentDescription = "Forward")
            }
            IconButton(onClick = onHome) {
                Icon(Icons.Rounded.Home, contentDescription = "Home")
            }
            IconButton(onClick = onReload) {
                Icon(Icons.Rounded.Refresh, contentDescription = "Reload")
            }
        }
    }
}

@Composable
private fun TabCountButton(count: Int, onClick: () -> Unit) {
    Box(
        modifier = Modifier.size(42.dp).clip(CircleShape).clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Box(
            modifier = Modifier
                .size(24.dp)
                .clip(RoundedCornerShape(7.dp))
                .background(MaterialTheme.colorScheme.surfaceVariant),
            contentAlignment = Alignment.Center,
        ) {
            Text(count.coerceAtMost(99).toString(), style = MaterialTheme.typography.labelMedium)
        }
    }
}

@Composable
private fun PanelHeader(title: String, action: @Composable (() -> Unit)? = null, onDismiss: () -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(title, style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.SemiBold)
        Row(verticalAlignment = Alignment.CenterVertically) {
            action?.invoke()
            IconButton(onClick = onDismiss) {
                Icon(Icons.Rounded.Close, contentDescription = "Close $title")
            }
        }
    }
}

@Composable
private fun TabSwitcher(
    tabs: List<BrowserTab>,
    activeTabId: String,
    onSelect: (String) -> Unit,
    onClose: (String) -> Unit,
    onNewTab: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    Surface(
        modifier = Modifier.fillMaxSize(),
        color = MaterialTheme.colorScheme.background,
        contentColor = MaterialTheme.colorScheme.onBackground,
    ) {
        Column(
            modifier = Modifier.fillMaxSize().navigationBarsPadding().padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            PanelHeader(
                title = "Tabs",
                action = {
                    IconButton(onClick = { onNewTab(HOME_URL) }) {
                        Icon(Icons.Rounded.Add, contentDescription = "New tab")
                    }
                },
                onDismiss = onDismiss,
            )
            LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(tabs, key = BrowserTab::id) { tab ->
                    TabCard(
                        tab = tab,
                        selected = tab.id == activeTabId,
                        onSelect = { onSelect(tab.id) },
                        onClose = { onClose(tab.id) },
                    )
                }
            }
        }
    }
}

@Composable
private fun BookmarkPanel(
    bookmarks: List<Bookmark>,
    onOpen: (String) -> Unit,
    onRemove: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    CollectionPanel(
        title = "Bookmarks",
        emptyMessage = "Bookmark a page from the browser menu and it will appear here.",
        items = bookmarks,
        itemId = Bookmark::id,
        itemTitle = Bookmark::title,
        itemUrl = Bookmark::url,
        itemTime = Bookmark::createdAt,
        onOpen = { onOpen(it.url) },
        onRemove = { onRemove(it.id) },
        onDismiss = onDismiss,
    )
}

@Composable
private fun HistoryPanel(
    history: List<HistoryEntry>,
    onOpen: (String) -> Unit,
    onClear: () -> Unit,
    onDismiss: () -> Unit,
) {
    CollectionPanel(
        title = "History",
        emptyMessage = "Pages you visit will appear here.",
        items = history,
        itemId = HistoryEntry::id,
        itemTitle = HistoryEntry::title,
        itemUrl = HistoryEntry::url,
        itemTime = HistoryEntry::visitedAt,
        onOpen = { onOpen(it.url) },
        onRemove = null,
        headerAction = if (history.isEmpty()) null else {
            {
                IconButton(onClick = onClear) {
                    Icon(Icons.Rounded.Delete, contentDescription = "Clear history")
                }
            }
        },
        onDismiss = onDismiss,
    )
}

@Composable
private fun <T> CollectionPanel(
    title: String,
    emptyMessage: String,
    items: List<T>,
    itemId: (T) -> String,
    itemTitle: (T) -> String,
    itemUrl: (T) -> String,
    itemTime: (T) -> Long,
    onOpen: (T) -> Unit,
    onRemove: ((T) -> Unit)?,
    headerAction: @Composable (() -> Unit)? = null,
    onDismiss: () -> Unit,
) {
    Surface(
        modifier = Modifier.fillMaxSize(),
        color = MaterialTheme.colorScheme.background,
        contentColor = MaterialTheme.colorScheme.onBackground,
    ) {
        Column(
            modifier = Modifier.fillMaxSize().navigationBarsPadding().padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            PanelHeader(title = title, action = headerAction, onDismiss = onDismiss)
            if (items.isEmpty()) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Text(
                        text = emptyMessage,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(32.dp),
                    )
                }
            } else {
                LazyColumn {
                    items(items, key = itemId) { item ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable { onOpen(item) }
                                .padding(vertical = 14.dp, horizontal = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(Modifier.weight(1f)) {
                                Text(
                                    itemTitle(item),
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    fontWeight = FontWeight.Medium,
                                )
                                Text(
                                    itemUrl(item),
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    style = MaterialTheme.typography.bodySmall,
                                )
                                Text(
                                    DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT)
                                        .format(Date(itemTime(item))),
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    style = MaterialTheme.typography.labelSmall,
                                )
                            }
                            IconButton(onClick = { onOpen(item) }) {
                                Icon(Icons.AutoMirrored.Rounded.OpenInNew, contentDescription = "Open in new tab")
                            }
                            onRemove?.let { remove ->
                                IconButton(onClick = { remove(item) }) {
                                    Icon(Icons.Rounded.Delete, contentDescription = "Remove")
                                }
                            }
                        }
                        HorizontalDivider(color = MaterialTheme.colorScheme.outline.copy(alpha = 0.35f))
                    }
                }
            }
        }
    }
}

@Composable
private fun DesktopTabRail(
    tabs: List<BrowserTab>,
    activeTabId: String,
    onSelect: (String) -> Unit,
    onClose: (String) -> Unit,
    onNewTab: (String) -> Unit,
) {
    Surface(
        modifier = Modifier.width(280.dp).fillMaxHeight(),
        color = MaterialTheme.colorScheme.surface,
    ) {
        Column(Modifier.statusBarsPadding().padding(12.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("GHOST", fontWeight = FontWeight.Black, color = MaterialTheme.colorScheme.primary)
                IconButton(onClick = { onNewTab(HOME_URL) }) {
                    Icon(Icons.Rounded.Add, contentDescription = "New tab")
                }
            }
            Spacer(Modifier.height(8.dp))
            LazyColumn(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                items(tabs, key = BrowserTab::id) { tab ->
                    TabCard(
                        tab = tab,
                        selected = tab.id == activeTabId,
                        onSelect = { onSelect(tab.id) },
                        onClose = { onClose(tab.id) },
                    )
                }
            }
        }
    }
}

@Composable
private fun TabCard(
    tab: BrowserTab,
    selected: Boolean,
    onSelect: () -> Unit,
    onClose: () -> Unit,
) {
    val background = if (selected) MaterialTheme.colorScheme.surfaceVariant else Color.Transparent
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(background)
            .clickable(onClick = onSelect)
            .padding(start = 16.dp, top = 12.dp, bottom = 12.dp, end = 5.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (tab.isLoading) {
            CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
        } else {
            Box(Modifier.size(18.dp).clip(CircleShape).background(MaterialTheme.colorScheme.secondary))
        }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(
                text = tab.title,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
            )
            Text(
                text = tab.url,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                style = MaterialTheme.typography.labelSmall,
            )
        }
        IconButton(onClick = onClose) {
            Icon(Icons.Rounded.Close, contentDescription = "Close tab", modifier = Modifier.size(18.dp))
        }
    }
}
