package com.saferoam.app.core.network

import okhttp3.Authenticator
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.Route
import javax.inject.Inject

class CookieAuthenticator @Inject constructor(private val cookieJar: SecureCookieJar) : Authenticator {
    override fun authenticate(route: Route?, response: Response): Request? {
        if (responseCount(response) > 1 || response.request.url.encodedPath.endsWith("/auth/refresh")) return null
        val refreshUrl = response.request.url.newBuilder().encodedPath("/api/v1/auth/refresh").query(null).build()
        val refresh = Request.Builder().url(refreshUrl).header("X-SafeRoam-Client", "android")
            .post(ByteArray(0).toRequestBody("application/json".toMediaType())).build()
        OkHttpClient.Builder().cookieJar(cookieJar).build().newCall(refresh).execute().use { if (!it.isSuccessful) return null }
        return response.request.newBuilder().build()
    }
    private fun responseCount(response: Response): Int { var count = 1; var prior = response.priorResponse; while (prior != null) { count++; prior = prior.priorResponse }; return count }
}
