package com.saferoam.app.theme

import android.app.Activity
import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.core.view.WindowCompat
import com.saferoam.app.core.ui.AppElevation
import com.saferoam.app.core.ui.AppIconSize
import com.saferoam.app.core.ui.AppRadius
import com.saferoam.app.core.ui.AppSpacing
import com.saferoam.app.core.ui.AppTouchTarget
import com.saferoam.app.core.ui.LocalAppElevation
import com.saferoam.app.core.ui.LocalAppIconSize
import com.saferoam.app.core.ui.LocalAppRadius
import com.saferoam.app.core.ui.LocalAppSpacing
import com.saferoam.app.core.ui.LocalAppTouchTarget

private val DarkColorScheme = darkColorScheme(
    // Everyday primary actions: warm off-white in dark mode; SafeRed reserved for SOS/Call 112/error
    primary = TextPrimary,
    onPrimary = Background,
    primaryContainer = CardBgSecondary,
    onPrimaryContainer = TextPrimary,

    secondary = Color(0xFF22C58B),
    onSecondary = Color(0xFF072B1E),
    secondaryContainer = Color(0x2222C58B),
    onSecondaryContainer = Color(0xFF6EE7B7),

    tertiary = Color(0xFF60A5FA),
    onTertiary = Color(0xFF0B2246),
    tertiaryContainer = Color(0x2260A5FA),
    onTertiaryContainer = Color(0xFF93C5FD),

    background = Background,
    onBackground = TextPrimary,

    surface = CardBg,
    onSurface = TextPrimary,
    surfaceVariant = CardBgSecondary,
    onSurfaceVariant = TextSecondary,

    error = SafeRed,
    onError = Color.White,
    errorContainer = Color(0xFF2A0E14),
    onErrorContainer = Color(0xFFFF8FA3),

    outline = Border,
    outlineVariant = Color(0xFF27272C),

    inverseSurface = CardBgLight,
    inverseOnSurface = TextPrimaryLight,
    inversePrimary = SafeRed,

    scrim = Color.Black.copy(alpha = 0.65f)
)

private val LightColorScheme = lightColorScheme(
    // Everyday primary actions: near-black in light mode; SafeRed reserved for SOS/Call 112/error
    primary = TextPrimaryLight,
    onPrimary = Color.White,
    primaryContainer = BackgroundSecondaryLight,
    onPrimaryContainer = TextPrimaryLight,

    secondary = SafeGreen,
    onSecondary = Color.White,
    secondaryContainer = SafeEmeraldSoft,
    onSecondaryContainer = Color(0xFF065F46),

    tertiary = SafeBlue,
    onTertiary = Color.White,
    tertiaryContainer = Color(0xFFEFF6FF),
    onTertiaryContainer = Color(0xFF1E40AF),

    background = BackgroundLight,
    onBackground = TextPrimaryLight,

    surface = CardBgLight,
    onSurface = TextPrimaryLight,
    surfaceVariant = BackgroundSecondaryLight,
    onSurfaceVariant = TextSecondaryLight,

    error = SafeRed,
    onError = Color.White,
    errorContainer = SafeRoseSoft,
    onErrorContainer = Color(0xFF9F1239),

    outline = BorderLight,
    outlineVariant = Color(0xFFEFECE6),

    inverseSurface = Background,
    inverseOnSurface = TextPrimary,
    inversePrimary = Color(0xFFF04462),

    scrim = Color(0xFF111318).copy(alpha = 0.45f)
)

@Composable
fun SafeRoamTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    dynamicColor: Boolean = false,
    content: @Composable () -> Unit
) {
    val context = LocalContext.current

    val colorScheme = when {
        dynamicColor && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S -> {
            if (darkTheme) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
        }
        darkTheme -> DarkColorScheme
        else -> LightColorScheme
    }

    val view = LocalView.current
    if (!view.isInEditMode) {
        SideEffect {
            val window = (view.context as Activity).window
            window.statusBarColor = colorScheme.background.toArgb()
            window.navigationBarColor = colorScheme.surface.toArgb()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                window.isNavigationBarContrastEnforced = false
            }

            val controller = WindowCompat.getInsetsController(window, view)
            controller.isAppearanceLightStatusBars = !darkTheme
            controller.isAppearanceLightNavigationBars = !darkTheme
        }
    }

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

fun Color.getContrastingTextColor(): Color {
    val luminance = (0.299f * red + 0.587f * green + 0.114f * blue)
    return if (luminance > 0.5f) TextPrimaryLight else TextPrimary
}

object SafetyColors {
    val Safe = SafeGreen
    val Warning = SafeAmber
    val Danger = SafeRed
    val Info = SafeBlue

    fun fromRiskLevel(level: Int): Color {
        return when {
            level < 30 -> SafeGreen
            level < 60 -> SafeAmber
            level < 80 -> Color(0xFFEA580C)
            else -> SafeRed
        }
    }
}
