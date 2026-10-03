package com.ghost.browser

import android.graphics.Color
import android.os.Bundle
import androidx.activity.SystemBarStyle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.viewmodel.compose.viewModel
import com.ghost.browser.state.BrowserViewModel
import com.ghost.browser.ui.GhostBrowserApp
import com.ghost.browser.ui.theme.GhostTheme

class MainActivity : ComponentActivity() {
    private var incomingUrl by mutableStateOf<String?>(null)
    private var incomingRequestId by mutableLongStateOf(0L)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
        )

        if (savedInstanceState == null) acceptIncomingUrl(intent?.dataString)

        setContent {
            GhostTheme {
                val browserViewModel: BrowserViewModel = viewModel()
                GhostBrowserApp(
                    viewModel = browserViewModel,
                    incomingUrl = incomingUrl,
                    incomingRequestId = incomingRequestId,
                )
            }
        }
    }

    override fun onNewIntent(intent: android.content.Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        acceptIncomingUrl(intent.dataString)
    }

    private fun acceptIncomingUrl(url: String?) {
        if (url.isNullOrBlank()) return
        incomingUrl = url
        incomingRequestId += 1
    }
}
