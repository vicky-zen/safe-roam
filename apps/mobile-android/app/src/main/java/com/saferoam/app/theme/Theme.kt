package com.saferoam.app.theme

import android.app.Activity
import android.os.Build
import android.provider.Settings
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.remember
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
    surfaceContainerLowest = Color(0xFF070708),
    surfaceContainerLow = Color(0xFF101012),
    surfaceContainer = CardBg,
    surfaceContainerHigh = Color(0xFF1D1D21),
    surfaceContainerHighest = Color(0xFF26262B),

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
    surfaceContainerLowest = Color.White,
    surfaceContainerLow = BackgroundLight,
    surfaceContainer = BackgroundSecondaryLight,
    surfaceContainerHigh = Color(0xFFEDEAE3),
    surfaceContainerHighest = Color(0xFFE5E0D7),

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

    val targetColorScheme = when {
        dynamicColor && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S -> {
            if (darkTheme) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
        }
        darkTheme -> DarkColorScheme
        else -> LightColorScheme
    }

    val animationsEnabled = remember(context, darkTheme) {
        try {
            Settings.Global.getFloat(
                context.contentResolver,
                Settings.Global.ANIMATOR_DURATION_SCALE,
                1f
            ) > 0f
        } catch (_: Exception) {
            true
        }
    }

    val colorScheme = if (animationsEnabled) {
        animateColorScheme(targetColorScheme)
    } else {
        targetColorScheme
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

@Composable
private fun animateColorScheme(target: ColorScheme): ColorScheme {
    val spec = tween<Color>(durationMillis = 300, easing = FastOutSlowInEasing)
    return target.copy(
        primary = animateColorAsState(target.primary, spec, label = "primary").value,
        onPrimary = animateColorAsState(target.onPrimary, spec, label = "onPrimary").value,
        primaryContainer = animateColorAsState(target.primaryContainer, spec, label = "primaryContainer").value,
        onPrimaryContainer = animateColorAsState(target.onPrimaryContainer, spec, label = "onPrimaryContainer").value,
        secondary = animateColorAsState(target.secondary, spec, label = "secondary").value,
        onSecondary = animateColorAsState(target.onSecondary, spec, label = "onSecondary").value,
        background = animateColorAsState(target.background, spec, label = "background").value,
        onBackground = animateColorAsState(target.onBackground, spec, label = "onBackground").value,
        surface = animateColorAsState(target.surface, spec, label = "surface").value,
        onSurface = animateColorAsState(target.onSurface, spec, label = "onSurface").value,
        surfaceVariant = animateColorAsState(target.surfaceVariant, spec, label = "surfaceVariant").value,
        onSurfaceVariant = animateColorAsState(target.onSurfaceVariant, spec, label = "onSurfaceVariant").value,
        surfaceContainerLowest = animateColorAsState(target.surfaceContainerLowest, spec, label = "surfaceContainerLowest").value,
        surfaceContainerLow = animateColorAsState(target.surfaceContainerLow, spec, label = "surfaceContainerLow").value,
        surfaceContainer = animateColorAsState(target.surfaceContainer, spec, label = "surfaceContainer").value,
        surfaceContainerHigh = animateColorAsState(target.surfaceContainerHigh, spec, label = "surfaceContainerHigh").value,
        surfaceContainerHighest = animateColorAsState(target.surfaceContainerHighest, spec, label = "surfaceContainerHighest").value,
        outline = animateColorAsState(target.outline, spec, label = "outline").value,
        outlineVariant = animateColorAsState(target.outlineVariant, spec, label = "outlineVariant").value,
        error = target.error,
        onError = target.onError
    )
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
