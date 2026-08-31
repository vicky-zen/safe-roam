package com.saferoam.app.core.ui

import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * Comprehensive spacing system following 4dp base grid.
 * All spacing values are multiples of 4 for visual harmony.
 */
object AppSpacing {
    /** 4dp - Minimum gap, icon-text spacing */
    val Space4: Dp = 4.dp

    /** 8dp - Tight spacing between related elements */
    val Space8: Dp = 8.dp

    /** 12dp - Standard small gap */
    val Space12: Dp = 12.dp

    /** 16dp - Primary content padding (horizontal screen margins) */
    val Space16: Dp = 16.dp

    /** 20dp - Alternative screen padding */
    val Space20: Dp = 20.dp

    /** 24dp - Section spacing, large gaps */
    val Space24: Dp = 24.dp

    /** 32dp - Major section dividers */
    val Space32: Dp = 32.dp

    /** 40dp - Screen-level vertical spacing */
    val Space40: Dp = 40.dp

    /** 48dp - Maximum comfortable touch target */
    val Space48: Dp = 48.dp

    /** 56dp - Large card/padding */
    val Space56: Dp = 56.dp

    /** 64dp - Hero section spacing */
    val Space64: Dp = 64.dp
}

/**
 * Standardized corner radius tokens.
 * Following Material Design 3 guidelines for visual consistency.
 */
object AppRadius {
    /** 4dp - Subtle rounding for small elements */
    val XSmall: Dp = 4.dp

    /** 8dp - Small chips, tags */
    val Small: Dp = 8.dp

    /** 12dp - Medium elements, input fields */
    val Medium: Dp = 12.dp

    /** 16dp - Cards, bottom sheets */
    val Large: Dp = 16.dp

    /** 20dp - Large buttons, wide containers */
    val XLarge: Dp = 20.dp

    /** 24dp - Extra large buttons, hero elements */
    val XXLarge: Dp = 24.dp

    /** 28dp - Full rounded for circular buttons */
    val Full: Dp = 28.dp

    // Aliases for common usage patterns
    /** Alias for XLarge (20dp) for backward compatibility */
    val XL: Dp = XLarge
}

/**
 * Standardized elevation tokens following Material Design 3.
 * Used for creating visual hierarchy through shadows.
 */
object AppElevation {
    /** 0dp - Flat elements, no shadow */
    val Level0: Dp = 0.dp

    /** 1dp - Subtle lift for cards at rest */
    val Level1: Dp = 1.dp

    /** 3dp - Cards with slight elevation */
    val Level2: Dp = 3.dp

    /** 6dp - Raised cards, FAB at rest */
    val Level3: Dp = 6.dp

    /** 8dp - FAB while pressed */
    val Level4: Dp = 8.dp

    /** 12dp - Navigation drawer, modal sheets */
    val Level5: Dp = 12.dp
}

/**
 * Touch target specifications following WCAG 2.1 guidelines.
 * Minimum 48dp for accessibility compliance.
 */
object AppTouchTarget {
    /** 44dp - Minimum touch target (below WCAG but acceptable for icons) */
    val Minimum: Dp = 44.dp

    /** 48dp - WCAG 2.1 compliant touch target */
    val Standard: Dp = 48.dp

    /** 56dp - Large action touch targets */
    val Large: Dp = 56.dp
}

/**
 * Icon sizing standards for visual consistency.
 */
object AppIconSize {
    /** 16dp - Small inline icons */
    val XSmall: Dp = 16.dp

    /** 20dp - Input field icons */
    val Small: Dp = 20.dp

    /** 24dp - Standard action icons */
    val Medium: Dp = 24.dp

    /** 32dp - Large icons */
    val Large: Dp = 32.dp

    /** 40dp - Feature icons */
    val XLarge: Dp = 40.dp

    /** 48dp - Hero/empty state icons */
    val Hero: Dp = 48.dp

    /** 64dp - Empty state illustration backing */
    val Display: Dp = 64.dp
}

/**
 * Screen horizontal padding standards.
 * Use these for consistent screen margins.
 */
object AppScreenPadding {
    /** 16dp - Standard horizontal padding */
    val Compact: Dp = 16.dp

    /** 20dp - Comfortable horizontal padding */
    val Medium: Dp = 20.dp

    /** 24dp - Large screen padding */
    val Expanded: Dp = 24.dp
}

/**
 * Content maximum width for readable content on large screens.
 */
object AppContentWidth {
    /** 400dp - Text-focused content */
    val Text: Dp = 400.dp

    /** 560dp - Standard card/content */
    val Standard: Dp = 560.dp

    /** 640dp - Wide content */
    val Wide: Dp = 640.dp

    /** 840dp - Maximum application canvas on tablets and foldables. */
    val Screen: Dp = 840.dp
}

/** Responsive horizontal screen margin based on the current window width. */
@Composable
fun responsiveHorizontalPadding(): Dp = when (LocalConfiguration.current.screenWidthDp) {
    in 0..359 -> AppScreenPadding.Compact
    in 360..599 -> AppScreenPadding.Medium
    else -> AppScreenPadding.Expanded
}

// Composition locals for providing design tokens through the tree
val LocalAppSpacing = staticCompositionLocalOf { AppSpacing }
val LocalAppRadius = staticCompositionLocalOf { AppRadius }
val LocalAppElevation = staticCompositionLocalOf { AppElevation }
val LocalAppTouchTarget = staticCompositionLocalOf { AppTouchTarget }
val LocalAppIconSize = staticCompositionLocalOf { AppIconSize }
