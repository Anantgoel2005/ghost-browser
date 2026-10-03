package com.ghost.browser.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val GhostColors = darkColorScheme(
    primary = Color(0xFF8BE9FD),
    onPrimary = Color(0xFF002A32),
    secondary = Color(0xFFB8A1FF),
    background = Color(0xFF090B11),
    onBackground = Color(0xFFF1F4FA),
    surface = Color(0xFF11141D),
    surfaceVariant = Color(0xFF1A1E2A),
    onSurface = Color(0xFFF1F4FA),
    onSurfaceVariant = Color(0xFFABB3C5),
    outline = Color(0xFF343B4D),
    error = Color(0xFFFF6B81),
)

@Composable
fun GhostTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = GhostColors,
        content = content,
    )
}
