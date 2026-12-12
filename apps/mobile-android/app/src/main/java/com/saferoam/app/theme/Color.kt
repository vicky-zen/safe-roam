package com.saferoam.app.theme

import androidx.compose.ui.graphics.Color

// ══════════════════════════════════════════════════════════════════════════════
// SAFEROAM UNIFIED PALETTE — WARM STONE, DEEP OBSIDIAN, ROSE-CRIMSON & EMERALD
// ══════════════════════════════════════════════════════════════════════════════

// --- SEMANTIC SAFETY COLORS ---

/** Primary brand accent — SafeRoam Rose-Crimson */
val SafeRed = Color(0xFFD92D4B)
val SafeRedHover = Color(0xFFBE1F3C)
val SafeRedGlow = Color(0x1AD92D4B)
val SafeRoseSoft = Color(0xFFFFF1F3)
val SafeRoseBorder = Color(0xFFFECDD3)

/** Live protection & verified safety — Forest Emerald */
val SafeGreen = Color(0xFF0F9D68)
val SafeForest = Color(0xFF0B4F37)
val SafeGreenGlow = Color(0x180F9D68)
val SafeEmeraldSoft = Color(0xFFECFDF5)

/** Informational & route navigation — Cobalt */
val SafeBlue = Color(0xFF2563EB)
val SafeBlueGlow = Color(0x162563EB)

/** Attention & active caution — Warm Amber */
val SafeAmber = Color(0xFFD97706)
val SafeAmberGlow = Color(0x18D97706)

/** Secondary utility accents (retained for compatibility) */
val SafePurple = Color(0xFF6D28D9)
val SafePurpleGlow = Color(0x166D28D9)
val SafeTeal = Color(0xFF0D9488)
val SafeTealGlow = Color(0x160D9488)
val SafePink = Color(0xFFE11D48)

// ══════════════════════════════════════════════════════════════════════════════
// DARK THEME — DEEP OBSIDIAN CANVAS & WARM IVORY INK
// ══════════════════════════════════════════════════════════════════════════════

/** Primary dark background */
val Background = Color(0xFF0F1117)

/** Secondary dark surface / inset */
val BackgroundSecondary = Color(0xFF13161F)

/** Elevated card surface */
val CardBg = Color(0xFF161922)

/** Secondary inset card surface */
val CardBgSecondary = Color(0xFF1C202B)

/** Hairline dark border */
val Border = Color(0xFF252A36)

// ══════════════════════════════════════════════════════════════════════════════
// LIGHT THEME — WARM STONE CANVAS & CRISP WHITE SURFACES
// ══════════════════════════════════════════════════════════════════════════════

/** Primary light canvas — Warm Stone */
val BackgroundLight = Color(0xFFFAF9F7)

/** Secondary light surface — Soft Warm Stone */
val BackgroundSecondaryLight = Color(0xFFF4F1EC)

/** Card surface — Pure Crisp White */
val CardBgLight = Color(0xFFFFFFFF)

/** Secondary inset surface */
val CardBgSecondaryLight = Color(0xFFF4F1EC)

/** Warm hairline border */
val BorderLight = Color(0xFFE8E3DC)

// ══════════════════════════════════════════════════════════════════════════════
// TEXT COLORS
// ══════════════════════════════════════════════════════════════════════════════

/** Primary text — Dark theme (Warm Ivory) */
val TextPrimary = Color(0xFFF5F3EF)

/** Secondary text — Dark theme */
val TextSecondary = Color(0xFFC6C1B8)

/** Muted text — Dark theme */
val TextMuted = Color(0xFF8E8980)

/** Primary text — Light theme (Deep Obsidian) */
val TextPrimaryLight = Color(0xFF111318)

/** Secondary text — Light theme (Warm Stone) */
val TextSecondaryLight = Color(0xFF57534E)

/** Muted text — Light theme */
val TextMutedLight = Color(0xFF78716C)

// ══════════════════════════════════════════════════════════════════════════════
// GRADIENT PRESETS (Restrained & Editorial)
// ══════════════════════════════════════════════════════════════════════════════

object AppGradients {
    val HeroGradient = listOf(
        Color(0xFF111318),
        Color(0xFF1B1F2A)
    )

    val ActiveProtectionGradient = listOf(
        SafeForest,
        Color(0xFF0F6A49)
    )

    val AvatarGradient = listOf(
        Color(0xFF111318),
        Color(0xFF292524)
    )

    val StatusGradient = listOf(
        SafeGreen.copy(alpha = 0.16f),
        SafeForest.copy(alpha = 0.08f)
    )

    val DangerGradient = listOf(
        Color(0xFF2A0D14),
        Color(0xFF150B0E)
    )
}
