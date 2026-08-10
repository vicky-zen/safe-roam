package com.saferoam.app.core.permission

sealed class AppPermission(
    val id: String,
    val title: String,
    val description: String,
    val benefit: String,
    val privacyExplanation: String
) {
    object Location : AppPermission(
        id = "LOCATION",
        title = "Location Tracking",
        description = "Provides precise location tracking for your journeys.",
        benefit = "Ensures we can monitor your route and alert your contacts if you deviate or stop unexpectedly.",
        privacyExplanation = "Your coordinates are encrypted and only sent to the server while an active journey is running."
    )

    object BackgroundLocation : AppPermission(
        id = "BACKGROUND_LOCATION",
        title = "Background Location",
        description = "Allows passive location tracking even when the app is closed or minimized.",
        benefit = "Enables continuous active protection and anomaly detection when your phone is in your pocket.",
        privacyExplanation = "Background location tracking is only active during a scheduled journey. We never track you otherwise."
    )

    object Notifications : AppPermission(
        id = "NOTIFICATIONS",
        title = "Push Notifications",
        description = "Sends real-time alerts and safety check reminders.",
        benefit = "Keeps you updated on safety check windows and ensures you receive urgent alerts from the server.",
        privacyExplanation = "We only use notifications for critical safety alerts, countdown timers, and active status updates."
    )

    object Microphone : AppPermission(
        id = "MICROPHONE",
        title = "Microphone Access",
        description = "Captures audio statements inside your Evidence Journal.",
        benefit = "Allows you to record voice statements that are encrypted and saved as secure incident records.",
        privacyExplanation = "Audio statements are stored in secure cache and uploaded directly to your encrypted vault."
    )

    object Camera : AppPermission(
        id = "CAMERA",
        title = "Camera Access",
        description = "Captures profile photos and scans QR verification codes or secure documents.",
        benefit = "Enables document verification scanning and direct profile photo captures.",
        privacyExplanation = "Camera is only accessed when you explicitly capture a photo or trigger verification scanning."
    )

    object Contacts : AppPermission(
        id = "CONTACTS",
        title = "Contacts Integration",
        description = "Imports trusted safety contacts directly from your phone directory.",
        benefit = "Saves you from manual typing and ensures phone numbers are selected perfectly for emergency notifications.",
        privacyExplanation = "We only read details of contacts you explicitly select to import. We never upload your full address book."
    )

    object Media : AppPermission(
        id = "MEDIA",
        title = "Media Storage",
        description = "Allows selecting attachment files and uploading incident statement files.",
        benefit = "Enables exporting PDF evidence and attaching files to your vault.",
        privacyExplanation = "Only files you select for upload or export are accessed by the application."
    )

    object SMS : AppPermission(
        id = "SMS",
        title = "SMS Backup Alerts",
        description = "Sends offline distress coordinates via standard SMS text messaging.",
        benefit = "Enables emergency alerts to reach your contacts even when mobile network data is completely offline.",
        privacyExplanation = "We only send automated SMS alerts to your pre-authorized trusted contacts when SOS is explicitly triggered."
    )

    object Phone : AppPermission(
        id = "PHONE",
        title = "Emergency Dialing",
        description = "Allows dialing local dispatch and emergency support lines directly.",
        benefit = "Allows you to bridge directly to local emergency responders or simulate incoming reassurance calls.",
        privacyExplanation = "The application only places calls when you explicitly tap call buttons or initiate fake calls."
    )

    object Biometric : AppPermission(
        id = "BIOMETRIC",
        title = "Biometric Lock",
        description = "Protects your safety settings and duress options with fingerprint or face unlock.",
        benefit = "Prevents unauthorized users from tampering with your emergency configurations.",
        privacyExplanation = "Your biometric data is processed entirely by the Android system's secure hardware. SafeRoam never accesses or stores your biological templates."
    )
}

fun android.content.Context.findActivity(): android.app.Activity? {
    var currentContext = this
    while (currentContext is android.content.ContextWrapper) {
        if (currentContext is android.app.Activity) {
            return currentContext
        }
        currentContext = currentContext.baseContext
    }
    return null
}
