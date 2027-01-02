package com.saferoam.app.core.network

import com.saferoam.app.core.datastore.SessionManager
import okhttp3.Authenticator
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.Route
import org.json.JSONObject
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Single-flight Bearer token authenticator for native Android clients.
 * Serializes refresh calls so parallel 401 responses wait for and reuse the rotated token.
 * Falls back to the scoped offline SOS token ONLY for SOS and batch ping routes.
 */
@Singleton
class CookieAuthenticator @Inject constructor(
    private val sessionManager: SessionManager
) : Authenticator {
    private val refreshLock = Any()
    private val refreshClient: OkHttpClient by lazy { OkHttpClient.Builder().build() }

    override fun authenticate(route: Route?, response: Response): Request? {
        if (responseCount(response) > 1 || response.request.url.encodedPath.endsWith("/auth/refresh")) {
            return null
        }

        val failedAuthHeader = response.request.header("Authorization")
        val refreshedAccessToken = synchronized(refreshLock) {
            val currentAccess = sessionManager.accessToken
            // If another thread already refreshed while we waited, reuse the new access token.
            if (!currentAccess.isNullOrBlank() && failedAuthHeader != "Bearer $currentAccess") {
                return@synchronized currentAccess
            }

            val currentRefresh = sessionManager.refreshToken
            if (currentRefresh.isNullOrBlank()) {
                return@synchronized null
            }

            val refreshUrl = response.request.url.newBuilder()
                .encodedPath("/api/v1/auth/refresh")
                .query(null)
                .build()
            val refreshRequest = Request.Builder()
                .url(refreshUrl)
                .header("X-SafeRoam-Client", "android")
                .header("Authorization", "Bearer $currentRefresh")
                .post(ByteArray(0).toRequestBody("application/json".toMediaType()))
                .build()

            try {
                refreshClient.newCall(refreshRequest).execute().use { refreshRes ->
                    if (!refreshRes.isSuccessful) {
                        if (refreshRes.code == 401 || refreshRes.code == 403) {
                            sessionManager.clearSession()
                        }
                        return@synchronized null
                    }
                    val rawBody = refreshRes.body?.string().orEmpty()
                    val data = JSONObject(rawBody).optJSONObject("data") ?: return@synchronized null
                    val nextAccess = data.optString("accessToken").takeIf { it.isNotBlank() }
                    val nextRefresh = data.optString("refreshToken").takeIf { it.isNotBlank() }
                    if (nextAccess == null || nextRefresh == null) {
                        return@synchronized null
                    }
                    sessionManager.accessToken = nextAccess
                    sessionManager.refreshToken = nextRefresh
                    nextAccess
                }
            } catch (_: Exception) {
                null
            }
        }

        if (!refreshedAccessToken.isNullOrBlank()) {
            return response.request.newBuilder()
                .header("Authorization", "Bearer $refreshedAccessToken")
                .build()
        }

        // Fallback to scoped offline SOS capability token ONLY for SOS and batch ping routes.
        val path = response.request.url.encodedPath
        val isSosOrBatchPing = SOS_OR_BATCH_PING_REGEX.matches(path)
        val sosToken = sessionManager.offlineSosToken
        if (isSosOrBatchPing && !sosToken.isNullOrBlank() && response.request.header(SOS_TOKEN_HEADER).isNullOrBlank()) {
            return response.request.newBuilder().header(SOS_TOKEN_HEADER, sosToken).build()
        }
        return null
    }

    private fun responseCount(response: Response): Int {
        var count = 1
        var prior = response.priorResponse
        while (prior != null) {
            count++
            prior = prior.priorResponse
        }
        return count
    }

    companion object {
        const val SOS_TOKEN_HEADER = "X-SafeRoam-SOS-Token"
        private val SOS_OR_BATCH_PING_REGEX = Regex("^/api(?:/v1)?/sessions/[^/]+/(?:sos|pings/batch)$")
    }
}
