package com.saferoam.app.core.network

import com.saferoam.app.core.datastore.SessionManager
import okhttp3.Authenticator
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.Route
import javax.inject.Inject

class CookieAuthenticator @Inject constructor(
    private val cookieJar: SecureCookieJar,
    private val sessionManager: SessionManager? = null
) : Authenticator {
    override fun authenticate(route: Route?, response: Response): Request? {
        if (responseCount(response) > 1 || response.request.url.encodedPath.endsWith("/auth/refresh")) return null
        val refreshUrl = response.request.url.newBuilder().encodedPath("/api/v1/auth/refresh").query(null).build()
        val refresh = Request.Builder().url(refreshUrl).header("X-SafeRoam-Client", "android")
            .post(ByteArray(0).toRequestBody("application/json".toMediaType())).build()
        val refreshed = OkHttpClient.Builder().cookieJar(cookieJar).build().newCall(refresh).execute().use { it.isSuccessful }
        if (refreshed) {
            return response.request.newBuilder().build()
        }
        // Fallback to scoped offline SOS capability token ONLY for SOS and batch ping routes.
        val path = response.request.url.encodedPath
        val isSosOrBatchPing = SOS_OR_BATCH_PING_REGEX.matches(path)
        val sosToken = sessionManager?.offlineSosToken
        if (isSosOrBatchPing && !sosToken.isNullOrBlank() && response.request.header(SOS_TOKEN_HEADER).isNullOrBlank()) {
            return response.request.newBuilder().header(SOS_TOKEN_HEADER, sosToken).build()
        }
        return null
    }
    private fun responseCount(response: Response): Int { var count = 1; var prior = response.priorResponse; while (prior != null) { count++; prior = prior.priorResponse }; return count }

    companion object {
        const val SOS_TOKEN_HEADER = "X-SafeRoam-SOS-Token"
        private val SOS_OR_BATCH_PING_REGEX = Regex("^/api(?:/v1)?/sessions/[^/]+/(?:sos|pings/batch)$")
    }
}
