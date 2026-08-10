package com.saferoam.app.core.utils

import timber.log.Timber

/**
 * Secure Logger wrapper around Timber that ensures no sensitive PII is logged accidentally.
 * In a production app, this could also strip emails, phone numbers, or passwords from log strings.
 */
object SecureLogger {
    fun d(message: String, vararg args: Any?) {
        Timber.d(maskPii(message), *args)
    }

    fun e(t: Throwable?, message: String, vararg args: Any?) {
        Timber.e(t, maskPii(message), *args)
    }

    fun i(message: String, vararg args: Any?) {
        Timber.i(maskPii(message), *args)
    }

    fun w(message: String, vararg args: Any?) {
        Timber.w(maskPii(message), *args)
    }

    private fun maskPii(message: String): String {
        // Simple PII masking logic:
        // Mask email addresses
        var masked = message.replace(Regex("[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}"), "***@***.***")
        // Mask potential passwords if logged as password=xyz
        masked = masked.replace(Regex("password=\\w+"), "password=***")
        // Mask phone numbers (basic heuristic)
        masked = masked.replace(Regex("\\+?\\d{10,14}"), "**********")
        return masked
    }
}
