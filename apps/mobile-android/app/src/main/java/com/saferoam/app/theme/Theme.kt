package com.saferoam.app.theme

import android.app.Activity
import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.core.view.WindowCompat
import com.saferoam.app.core.ui.AppSpacing
import com.saferoam.app.core.ui.AppRadius
import com.saferoam.app.core.ui.AppElevation
import com.saferoam.app.core.ui.AppTouchTarget
import com.saferoam.app.core.ui.AppIconSize
import com.saferoam.app.core.ui.LocalAppSpacing
import com.saferoam.app.core.ui.LocalAppRadius
import com.saferoam.app.core.ui.LocalAppElevation
import com.saferoam.app.core.ui.LocalAppTouchTarget
import com.saferoam.app.core.ui.LocalAppIconSize
import androidx.compose.runtime.CompositionLocalProvider

/**
 * Dark theme color palette - Deep slate with safety-focused accents.
 * Optimized for nighttime use with reduced eye strain.
 */
private val DarkColorScheme = darkColorScheme(
    // Primary - Safety Red for critical actions
    primary = SafeRed,
    onPrimary = Color.White,
    primaryContainer = SafeRed.copy(alpha = 0.15f),
    onPrimaryContainer = SafeRed,

    // Secondary - Safe Green for positive/success states
    secondary = SafeGreen,
    onSecondary = Color.White,
    secondaryContainer = SafeGreen.copy(alpha = 0.15f),
    onSecondaryContainer = SafeGreen,

    // Tertiary - Trust Blue for informational elements
    tertiary = SafeBlue,
    onTertiary = Color.White,
    tertiaryContainer = SafeBlue.copy(alpha = 0.15f),
    onTertiaryContainer = SafeBlue,

    // Background layers
    background = Background,
    onBackground = TextPrimary,

    // Surface cards and containers
    surface = CardBg,
    onSurface = TextPrimary,
    surfaceVariant = CardBgSecondary,
    onSurfaceVariant = TextPrimary.copy(alpha = 0.8f),

    // Error states
    error = SafeRed,
    onError = Color.White,
    errorContainer = SafeRed.copy(alpha = 0.15f),
    onErrorContainer = SafeRed,

    // Borders and dividers
    outline = Border,
    outlineVariant = Border.copy(alpha = 0.5f),

    // Inverse colors for contrasted elements
    inverseSurface = CardBgLight,
    inverseOnSurface = TextPrimaryLight,
    inversePrimary = SafeRed.copy(alpha = 0.8f),

    // Scrim for dialogs/overlays
    scrim = Color.Black.copy(alpha = 0.6f)
)

/**
 * Light theme color palette - Clean, premium slate styling.
 * Follows modern SaaS/fintech aesthetic with high contrast.
 */
private val LightColorScheme = lightColorScheme(
    // Primary - Safety Red
    primary = SafeRed,
    onPrimary = Color.White,
    primaryContainer = SafeRed.copy(alpha = 0.08f),
    onPrimaryContainer = SafeRed,

    // Secondary - Safe Green
    secondary = SafeGreen,
    onSecondary = Color.White,
    secondaryContainer = SafeGreen.copy(alpha = 0.08f),
    onSecondaryContainer = SafeGreen,

    // Tertiary - Trust Blue
    tertiary = SafeBlue,
    onTertiary = Color.White,
    tertiaryContainer = SafeBlue.copy(alpha = 0.08f),
    onTertiaryContainer = SafeBlue,

    // Background layers
    background = BackgroundLight,
    onBackground = TextPrimaryLight,

    // Surface cards and containers
    surface = CardBgLight,
    onSurface = TextPrimaryLight,
    surfaceVariant = CardBgSecondaryLight,
    onSurfaceVariant = TextPrimaryLight.copy(alpha = 0.7f),

    // Error states
    error = SafeRed,
    onError = Color.White,
    errorContainer = SafeRed.copy(alpha = 0.08f),
    onErrorContainer = SafeRed,

    // Borders and dividers
    outline = BorderLight,
    outlineVariant = BorderLight.copy(alpha = 0.5f),

    // Inverse colors
    inverseSurface = Background,
    inverseOnSurface = TextPrimary,
    inversePrimary = SafeRed.copy(alpha = 0.9f),

    // Scrim
    scrim = Color.Black.copy(alpha = 0.4f)
)

/**
 * SafeRoam Theme Configuration
 *
 * Provides Material 3 theming with:
 * - Automatic dark/light mode based on system settings
 * - Optional dynamic color (Material You) on Android 12+
 * - Complete design token integration
 * - WCAG-compliant color contrast
 */
@Composable
fun SafeRoamTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    dynamicColor: Boolean = false,
    content: @Composable () -> Unit
) {
    val context = LocalContext.current

    // Select color scheme based on settings
    val colorScheme = when {
        dynamicColor && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S -> {
            if (darkTheme) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
        }
        darkTheme -> DarkColorScheme
        else -> LightColorScheme
    }

    // Update system bars to match theme
    val view = LocalView.current
    if (!view.isInEditMode) {
        SideEffect {
            val window = (view.context as Activity).window
            window.statusBarColor = colorScheme.background.toArgb()
            window.navigationBarColor = colorScheme.background.toArgb()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                window.isNavigationBarContrastEnforced = false
            }

            // Light or dark icons based on theme
            val controller = WindowCompat.getInsetsController(window, view)
            controller.isAppearanceLightStatusBars = !darkTheme
            controller.isAppearanceLightNavigationBars = !darkTheme
        }
    }

    // Provide all design tokens through CompositionLocalProvider
    CompositionLocalProvider(
        LocalAppSpacing provides AppSpacing,
        LocalAppRadius provides AppRadius,
        LocalAppElevation provides AppElevation,
        LocalAppTouchTarget provides AppTouchTarget,
        LocalAppIconSize provides AppIconSize
    ) {
        MaterialTheme(
            colorScheme = colorScheme,
            typography = SafeRoamTypography,
            content = content
        )
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Design System Color Extensions
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Get contrasting text color for a background.
 * Useful for dynamic backgrounds where text color needs to adapt.
 */
fun Color.getContrastingTextColor(): Color {
    val luminance = (0.299f * red + 0.587f * green + 0.114f * blue)
    return if (luminance > 0.5f) TextPrimaryLight else TextPrimary
}

/**
 * Safety status colors - semantic colors for user safety features.
 */
object SafetyColors {
    val Safe = SafeGreen
    val Warning = SafeAmber
    val Danger = SafeRed
    val Info = SafeBlue

    /**
     * Get safety status color based on risk level.
     * @param level 0-100 where 0=safe, 100=critical
     */
    fun fromRiskLevel(level: Int): Color {
        return when {
            level < 30 -> SafeGreen
            level < 60 -> SafeAmber
            level < 80 -> Color(0xFFFF8C00) // Orange
            else -> SafeRed
        }
    }
}
