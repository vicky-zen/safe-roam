package com.saferoam.app.theme

import androidx.compose.ui.graphics.Color

// ══════════════════════════════════════════════════════════════════════════════
// BASE COLORS
// ══════════════════════════════════════════════════════════════════════════════

// --- SAFE STATUS COLORS ---
// Used throughout the app to indicate safety states

/** Primary red - Safety actions, alerts, critical CTAs */
val SafeRed = Color(0xFFE8354A)
val SafeRedGlow = Color(0x1FE8354A)

/** Primary green - Safe status, success states */
val SafeGreen = Color(0xFF00D97E)
val SafeGreenGlow = Color(0x1A00D97E)

/** Primary blue - Trust, info, navigation */
val SafeBlue = Color(0xFF3D8BFF)
val SafeBlueGlow = Color(0x1A3D8BFF)

/** Amber/Yellow - Warning states */
val SafeAmber = Color(0xFFF59E0B)
val SafeAmberGlow = Color(0x1AF59E0B)

/** Purple - Premium, special features */
val SafePurple = Color(0xFFA855F7)
val SafePurpleGlow = Color(0x1AA855F7)

/** Teal - Alternative info color */
val SafeTeal = Color(0xFF06B6D4)
val SafeTealGlow = Color(0x1406B6D4)

/** Pink - Accent color for special states */
val SafePink = Color(0xFFEC4899)

// ══════════════════════════════════════════════════════════════════════════════
// DARK THEME
// ══════════════════════════════════════════════════════════════════════════════

/** Primary dark background */
val Background = Color(0xFF09090E)

/** Secondary dark background */
val BackgroundSecondary = Color(0xFF0F0F17)

/** Card background */
val CardBg = Color(0xFF181826)

/** Secondary card background */
val CardBgSecondary = Color(0xFF1D1D2E)

/** Subtle border (7% white) */
val Border = Color(0x12FFFFFF)

// ══════════════════════════════════════════════════════════════════════════════
// LIGHT THEME
// ══════════════════════════════════════════════════════════════════════════════

/** Primary light background - Warm off-white */
val BackgroundLight = Color(0xFFF8F9FA)

/** Secondary light background */
val BackgroundSecondaryLight = Color(0xFFE9ECEF)

/** Card background - Pure white */
val CardBgLight = Color(0xFFFFFFFF)

/** Secondary card background - Light gray */
val CardBgSecondaryLight = Color(0xFFF1F3F5)

/** Subtle border (10% black) */
val BorderLight = Color(0x1A000000)

// ══════════════════════════════════════════════════════════════════════════════
// TEXT COLORS
// ══════════════════════════════════════════════════════════════════════════════

/** Primary text - Dark theme */
val TextPrimary = Color(0xFFDDDDF0)

/** Primary text - Light theme */
val TextPrimaryLight = Color(0xFF1A1A24)

/** Muted text - Dark theme (32% white) */
val TextMuted = Color(0x52FFFFFF)

/** Muted text - Light theme (54% black) */
val TextMutedLight = Color(0x8A000000)

// ══════════════════════════════════════════════════════════════════════════════
// GRADIENT PRESETS
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Gradient used for hero sections and premium features.
 */
object AppGradients {
    val HeroGradient = listOf(
        SafeRed.copy(alpha = 0.3f),
        SafePurple.copy(alpha = 0.2f)
    )

    val AvatarGradient = listOf(
        SafeRed.copy(alpha = 0.6f),
        SafePurple.copy(alpha = 0.6f)
    )

    val StatusGradient = listOf(
        SafeGreen.copy(alpha = 0.2f),
        SafeBlue.copy(alpha = 0.1f)
    )

    val DangerGradient = listOf(
        SafeRed.copy(alpha = 0.3f),
        SafeAmber.copy(alpha = 0.1f)
    )
}