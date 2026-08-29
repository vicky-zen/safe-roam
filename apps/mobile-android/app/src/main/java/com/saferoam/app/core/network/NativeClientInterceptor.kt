package com.saferoam.app.core.network

import okhttp3.Interceptor
import okhttp3.Response
import javax.inject.Inject

class NativeClientInterceptor @Inject constructor() : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        val path = request.url.encodedPath
        val canonical = if (path.startsWith("/api/") && !path.startsWith("/api/v1/")) request.url.newBuilder().encodedPath(path.replaceFirst("/api/", "/api/v1/")).build() else request.url
        return chain.proceed(request.newBuilder().url(canonical).header("X-SafeRoam-Client", "android").build())
    }
}
