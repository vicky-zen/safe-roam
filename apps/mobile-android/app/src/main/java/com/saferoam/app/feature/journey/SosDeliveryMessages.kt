package com.saferoam.app.feature.journey

data class SosDeliveryMessage(
    val isError: Boolean,
    val text: String,
    val isTerminal: Boolean
)

/**
 * Formats honest user-facing SOS delivery status text matching web-client.
 * Identical for normal and covert duress sessions — never reveals duress state.
 * Always keeps Call 112 visible.
 */
object SosDeliveryMessages {
    fun format(overallStatus: String?, emergencyNumber: String = "112"): SosDeliveryMessage {
        return when (overallStatus) {
            "delivered" -> SosDeliveryMessage(
                isError = false,
                text = "Delivered to trusted contact(s). Call $emergencyNumber if you need immediate help.",
                isTerminal = true
            )
            "sent" -> SosDeliveryMessage(
                isError = false,
                text = "Sent to provider — waiting for delivery confirmation. Call $emergencyNumber if you need immediate help.",
                isTerminal = false
            )
            "no_contacts" -> SosDeliveryMessage(
                isError = true,
                text = "Not sent. No trusted contacts configured — nobody was notified. Call $emergencyNumber.",
                isTerminal = true
            )
            "failed" -> SosDeliveryMessage(
                isError = true,
                text = "Not sent. Call $emergencyNumber.",
                isTerminal = true
            )
            else -> SosDeliveryMessage(
                isError = true,
                text = "Saved to retry. Not sent yet. Call $emergencyNumber.",
                isTerminal = false
            )
        }
    }

    fun offline(emergencyNumber: String = "112"): SosDeliveryMessage = SosDeliveryMessage(
        isError = true,
        text = "Not sent. Call $emergencyNumber.",
        isTerminal = true
    )
}
