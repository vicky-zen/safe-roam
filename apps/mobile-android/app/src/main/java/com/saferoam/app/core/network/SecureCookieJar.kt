package com.saferoam.app.core.network

import android.content.Context
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import dagger.hilt.android.qualifiers.ApplicationContext
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import javax.inject.Inject
import javax.inject.Singleton

/** Access cookies live only in process memory; the rotated refresh cookie is Keystore-encrypted. */
@Singleton
class SecureCookieJar @Inject constructor(@ApplicationContext context: Context) : CookieJar {
    private val masterKey = MasterKey.Builder(context).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build()
    private val preferences = EncryptedSharedPreferences.create(
        context, "saferoam_refresh_cookie", masterKey,
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
    )
    @Volatile private var accessCookie: Cookie? = null

    override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
        cookies.forEach { cookie ->
            when (cookie.name) {
                "srf_at" -> accessCookie = cookie.takeUnless { it.expiresAt <= System.currentTimeMillis() }
                "srf_rt" -> if (cookie.expiresAt <= System.currentTimeMillis()) preferences.edit().remove("refresh").apply()
                            else preferences.edit().putString("refresh", cookie.toString()).apply()
            }
        }
    }

    override fun loadForRequest(url: HttpUrl): List<Cookie> {
        val result = mutableListOf<Cookie>()
        accessCookie?.takeIf { it.matches(url) && it.expiresAt > System.currentTimeMillis() }?.let(result::add)
        preferences.getString("refresh", null)?.let { encoded -> Cookie.parse(url, encoded)?.takeIf { it.matches(url) && it.expiresAt > System.currentTimeMillis() }?.let(result::add) }
        return result
    }

    fun clear() { accessCookie = null; preferences.edit().clear().apply() }
}
