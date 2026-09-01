package com.saferoam.app.core.network

import okhttp3.Interceptor
import okhttp3.Response
import timber.log.Timber
import java.io.IOException
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class RetryInterceptor @Inject constructor() : Interceptor {

    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        val methodIsSafe = request.method == "GET" || request.method == "HEAD" || request.method == "OPTIONS"
        val hasIdempotencyKey = request.header("Idempotency-Key") != null

        // Authentication and other mutating requests must not be replayed after a
        // timeout: the server may already have committed the first attempt.
        if (!methodIsSafe && !hasIdempotencyKey) {
            return chain.proceed(request)
        }

        var response: Response? = null
        var exception: IOException? = null
        var tryCount = 0
        val maxRetries = 3

        while (tryCount < maxRetries) {
            try {
                response = chain.proceed(request)
                // If successful or it's a client error (except 408 Timeout or 429 Too Many Requests), break
                if (response.isSuccessful || (response.code < 500 && response.code != 408 && response.code != 429)) {
                    return response
                }
                // Close unsuccessful response before retrying
                response.close()
            } catch (e: IOException) {
                exception = e
            }

            tryCount++
            if (tryCount < maxRetries) {
                val sleepTime = Math.pow(2.0, tryCount.toDouble()).toLong() * 500L // 1s, 2s
                Timber.w("Network request failed (attempt $tryCount), retrying in ${sleepTime}ms...")
                try {
                    Thread.sleep(sleepTime)
                } catch (ie: InterruptedException) {
                    Thread.currentThread().interrupt()
                    break
                }
            }
        }

        // Return the last response or throw the last exception
        return response ?: throw exception ?: IOException("Unknown network error during retries")
    }
}
