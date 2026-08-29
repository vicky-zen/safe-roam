package com.saferoam.app.di

import com.saferoam.app.core.network.CookieAuthenticator
import com.saferoam.app.core.network.NativeClientInterceptor
import com.saferoam.app.core.network.SecureCookieJar
import com.saferoam.app.data.remote.SafeRoamApi
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import kotlinx.serialization.json.Json
import okhttp3.CertificatePinner
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.util.concurrent.TimeUnit
import javax.inject.Singleton

import com.saferoam.app.BuildConfig

@Module
@InstallIn(SingletonComponent::class)
object NetworkModule {

    // Default to the BuildConfig base URL set in build.gradle.kts
    private const val BASE_URL = BuildConfig.BASE_URL

    @Provides
    @Singleton
    fun provideJson(): Json = Json {
        ignoreUnknownKeys = true
        coerceInputValues = true
        isLenient = true
        encodeDefaults = true
    }

    @Provides
    @Singleton
    fun provideHttpLoggingInterceptor(): HttpLoggingInterceptor {
        return HttpLoggingInterceptor().apply {
            level = HttpLoggingInterceptor.Level.BASIC
        }
    }

    @Provides
    @Singleton
    fun provideCertificatePinner(): CertificatePinner {
        return CertificatePinner.Builder()
            // Add certificate hashes for production backend if SSL is enabled
            // Example: .add("saferoam.app", "sha256/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=")
            .build()
    }

    @Provides
    @Singleton
    fun provideOkHttpClient(
        nativeClientInterceptor: NativeClientInterceptor,
        cookieAuthenticator: CookieAuthenticator,
        secureCookieJar: SecureCookieJar,
        retryInterceptor: com.saferoam.app.core.network.RetryInterceptor,
        loggingInterceptor: HttpLoggingInterceptor,
        certificatePinner: CertificatePinner
    ): OkHttpClient {
        val builder = OkHttpClient.Builder()
            .addInterceptor(retryInterceptor)
            .addInterceptor(nativeClientInterceptor)
        
        if (com.saferoam.app.BuildConfig.DEBUG) {
            builder.addInterceptor(loggingInterceptor)
        }

        return builder
            .cookieJar(secureCookieJar)
            .authenticator(cookieAuthenticator)
            .certificatePinner(certificatePinner)
            .connectTimeout(30, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .writeTimeout(30, TimeUnit.SECONDS)
            .build()
    }

    @Provides
    @Singleton
    fun provideRetrofit(
        okHttpClient: OkHttpClient,
        json: Json
    ): Retrofit {
        val contentType = "application/json".toMediaType()
        return Retrofit.Builder()
            .baseUrl(BASE_URL)
            .client(okHttpClient)
            .addConverterFactory(json.asConverterFactory(contentType))
            .build()
    }

    @Provides
    @Singleton
    fun provideSafeRoamApi(retrofit: Retrofit): SafeRoamApi {
        return retrofit.create(SafeRoamApi::class.java)
    }
}
