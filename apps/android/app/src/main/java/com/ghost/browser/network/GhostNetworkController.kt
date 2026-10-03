package com.ghost.browser.network

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.compose.runtime.State
import androidx.compose.runtime.mutableStateOf
import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import androidx.webkit.WebViewFeature
import com.ghost.browser.model.GhostRouteSettings

data class GhostNetworkStatus(
    val active: Boolean = false,
    val message: String = "Ghost Route is off",
    val localPort: Int? = null,
    val encryptedDnsResolutions: Long = 0,
    val systemDnsFallbacks: Long = 0,
    val blockedRequests: Long = 0,
    val tunneledConnections: Long = 0,
)

class GhostNetworkController(context: Context) : AutoCloseable {
    private val mainHandler = Handler(Looper.getMainLooper())
    private val mainExecutor = context.mainExecutor
    private val _status = mutableStateOf(GhostNetworkStatus())
    private var engine: GhostProxyEngine? = null
    private var desiredSettings = GhostRouteSettings()

    val status: State<GhostNetworkStatus> = _status

    @Synchronized
    fun configure(settings: GhostRouteSettings) {
        desiredSettings = settings
        if (!settings.enabled) {
            disable("Ghost Route is off")
            return
        }

        engine?.let {
            it.updateSettings(settings)
            return
        }

        if (!WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) {
            _status.value = GhostNetworkStatus(message = "This Android WebView does not support proxy routing")
            return
        }

        _status.value = GhostNetworkStatus(message = "Starting Ghost Route…")
        runCatching {
            val newEngine = GhostProxyEngine(settings, ::updateMetrics)
            val port = newEngine.start()
            engine = newEngine
            val proxyConfig = ProxyConfig.Builder()
                .addProxyRule("127.0.0.1:$port", ProxyConfig.MATCH_HTTPS)
                .addBypassRule("localhost")
                .addBypassRule("127.0.0.1")
                .build()

            ProxyController.getInstance().setProxyOverride(proxyConfig, mainExecutor) {
                if (desiredSettings.enabled && engine === newEngine) {
                    _status.value = _status.value.copy(
                        active = true,
                        message = "Protected route active",
                        localPort = port,
                    )
                }
            }
        }.onFailure { error ->
            engine?.close()
            engine = null
            _status.value = GhostNetworkStatus(message = error.message ?: "Unable to start Ghost Route")
        }
    }

    private fun updateMetrics(metrics: GhostProxyMetrics) {
        mainHandler.post {
            _status.value = _status.value.copy(
                encryptedDnsResolutions = metrics.encryptedDnsResolutions,
                systemDnsFallbacks = metrics.systemDnsFallbacks,
                blockedRequests = metrics.blockedRequests,
                tunneledConnections = metrics.tunneledConnections,
            )
        }
    }

    @Synchronized
    private fun disable(message: String) {
        val oldEngine = engine
        engine = null
        if (WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) {
            ProxyController.getInstance().clearProxyOverride(mainExecutor) {
                oldEngine?.close()
            }
        } else {
            oldEngine?.close()
        }
        _status.value = GhostNetworkStatus(message = message)
    }

    override fun close() {
        desiredSettings = desiredSettings.copy(enabled = false)
        disable("Ghost Route stopped")
    }
}
