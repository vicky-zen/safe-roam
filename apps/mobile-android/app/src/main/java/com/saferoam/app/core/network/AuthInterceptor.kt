package com.saferoam.app.core.network

import com.saferoam.app.core.datastore.SessionManager
import com.saferoam.app.data.remote.SafeRoamApi
import dagger.Lazy
import okhttp3.Interceptor
import okhttp3.Response
import timber.log.Timber
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class AuthInterceptor @Inject constructor(
    private val sessionManagerLazy: Lazy<SessionManager>,
    private val apiLazy: Lazy<SafeRoamApi>
) : Interceptor {

    override fun intercept(chain: Interceptor.Chain): Response {
        val sessionManager = sessionManagerLazy.get()
        val originalRequest = chain.request()

        // 1. Add Access Token to Header if available
        val requestBuilder = originalRequest.newBuilder()
        val token = sessionManager.accessToken
        if (token != null && originalRequest.header("Authorization") == null) {
            requestBuilder.addHeader("Authorization", "Bearer $token")
        }

        val request = requestBuilder.build()
        var response = chain.proceed(request)

        // 2. Handle 401 Unauthorized - Refresh token and retry request
        if (response.code == 401 && sessionManager.refreshToken != null) {
            synchronized(this) {
                // Check if token was refreshed by another thread while waiting
                val currentToken = sessionManager.accessToken
                if (currentToken != token) {
                    // Retry with the already-refreshed token
                    response.close()
                    return chain.proceed(
                        originalRequest.newBuilder()
                            .header("Authorization", "Bearer $currentToken")
                            .build()
                    )
                }

                Timber.d("Access token expired (401). Attempting token refresh...")
                val refreshToken = sessionManager.refreshToken
                if (refreshToken != null) {
                    try {
                        // Perform synchronous token refresh call
                        val refreshCall = apiLazy.get().refreshAccessToken("refresh=$refreshToken")
                        val refreshResponse = refreshCall.execute()

                        if (refreshResponse.isSuccessful) {
                            val responseBody = refreshResponse.body()
                            val newData = responseBody?.data
                            if (newData != null) {
                                Timber.d("Token refreshed successfully.")
                                sessionManager.accessToken = newData.accessToken
                                // If the server rotated the refresh token, store the new one
                                // Since we pass it via cookie jar or header, OkHttp will capture cookie,
                                // or if server returns it in body, let's see what responseBody contains.
                                // Our LoginResponseData/RefreshResponseData doesn't contain refresh token in body,
                                // but rather the server sets a new cookie automatically which is handled by OkHttp cookie support.
                                // Or we can parse the Set-Cookie header manually if needed!
                                val setCookieHeader = refreshResponse.headers()["Set-Cookie"]
                                if (setCookieHeader != null) {
                                    val newRefreshToken = parseRefreshTokenFromCookie(setCookieHeader)
                                    if (newRefreshToken != null) {
                                        sessionManager.refreshToken = newRefreshToken
                                        Timber.d("New rotated refresh token stored.")
                                    }
                                }

                                response.close()
                                return chain.proceed(
                                    originalRequest.newBuilder()
                                        .header("Authorization", "Bearer ${newData.accessToken}")
                                        .build()
                                )
                            }
                        }
                    } catch (e: Exception) {
                        Timber.e(e, "Synchronous token refresh failed.")
                    }
                }

                // If refresh fails, clear session and log user out
                Timber.w("Token refresh failed. Logging user out.")
                sessionManager.clearSession()
            }
        }

        return response
    }

    private fun parseRefreshTokenFromCookie(cookieHeader: String): String? {
        // Example: refresh=xyz; Path=/; HttpOnly; SameSite=Strict
        val parts = cookieHeader.split(";")
        for (part in parts) {
            val trimmed = part.trim()
            if (trimmed.startsWith("refresh=")) {
                return trimmed.substringAfter("refresh=")
            }
        }
        return null
    }
}
