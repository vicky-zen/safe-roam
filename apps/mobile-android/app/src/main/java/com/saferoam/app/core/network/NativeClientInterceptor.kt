package com.saferoam.app.core.network

import com.saferoam.app.core.datastore.SessionManager
import okhttp3.Interceptor
import okhttp3.Response
import javax.inject.Inject

class NativeClientInterceptor @Inject constructor(
    private val sessionManager: SessionManager
) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        val path = request.url.encodedPath
        val canonical = if (path.startsWith("/api/") && !path.startsWith("/api/v1/")) {
            request.url.newBuilder().encodedPath(path.replaceFirst("/api/", "/api/v1/")).build()
        } else {
            request.url
        }
        val builder = request.newBuilder()
            .url(canonical)
            .header("X-SafeRoam-Client", "android")
        val accessToken = sessionManager.accessToken
        if (request.header("Authorization").isNullOrBlank() && !accessToken.isNullOrBlank()) {
            builder.header("Authorization", "Bearer $accessToken")
        }
        return chain.proceed(builder.build())
    }
}
