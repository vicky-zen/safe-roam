package com.saferoam.app.core.hardware

import android.content.Context
import android.media.MediaRecorder
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import dagger.hilt.android.qualifiers.ApplicationContext
import timber.log.Timber
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class AudioRecorder @Inject constructor(
    @ApplicationContext private val context: Context
) {
    private var mediaRecorder: MediaRecorder? = null
    private var tempFile: File? = null
    private var activeSessionId: String? = null

    companion object {
        private const val KEY_ALIAS = "saferoam_audio_key_v1"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val KEY_STORE_PROVIDER = "AndroidKeyStore"
    }

    data class RecordingResult(
        val file: File,
        val ivBase64: String,
        val keyId: String
    )

    private fun getOrCreateSecretKey(): SecretKey {
        val keyStore = KeyStore.getInstance(KEY_STORE_PROVIDER).apply { load(null) }
        val existingKey = keyStore.getKey(KEY_ALIAS, null)
        if (existingKey != null) {
            return existingKey as SecretKey
        }

        val keyGenerator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEY_STORE_PROVIDER)
        val spec = KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        keyGenerator.init(spec)
        return keyGenerator.generateKey()
    }

    @Synchronized
    fun startRecording(sessionId: String) {
        if (mediaRecorder != null) {
            Timber.w("Audio recording is already in progress.")
            return
        }

        try {
            activeSessionId = sessionId
            val outputDir = context.cacheDir
            tempFile = File.createTempFile("sos_audio_temp_", ".mp4", outputDir)

            val recorder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                MediaRecorder(context)
            } else {
                @Suppress("DEPRECATION")
                MediaRecorder()
            }

            recorder.apply {
                setAudioSource(MediaRecorder.AudioSource.MIC)
                setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
                setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
                setAudioEncodingBitRate(64000)
                setAudioSamplingRate(16000)
                setOutputFile(tempFile?.absolutePath)
                prepare()
                start()
            }

            mediaRecorder = recorder
            Timber.i("Background SOS audio recording started for session: $sessionId")
        } catch (e: Exception) {
            Timber.e(e, "Failed to start audio recording")
            cleanupTempFile()
        }
    }

    @Synchronized
    fun stopRecording(): RecordingResult? {
        val recorder = mediaRecorder ?: return null
        val session = activeSessionId ?: return null
        val sourceFile = tempFile ?: return null

        try {
            recorder.stop()
            recorder.release()
        } catch (e: Exception) {
            Timber.e(e, "Error stopping media recorder")
        } finally {
            mediaRecorder = null
        }

        var result: RecordingResult? = null
        try {
            val encryptedFile = File(context.cacheDir, "sos_audio_encrypted_${session}_${System.currentTimeMillis()}.enc")
            val iv = encryptFile(sourceFile, encryptedFile)
            val ivBase64 = Base64.encodeToString(iv, Base64.NO_WRAP)

            result = RecordingResult(
                file = encryptedFile,
                ivBase64 = ivBase64,
                keyId = KEY_ALIAS
            )
            Timber.i("Background audio recording finished, encrypted successfully (AES-GCM). Path: ${encryptedFile.absolutePath}")
        } catch (e: Exception) {
            Timber.e(e, "Encryption of audio recording failed")
        } finally {
            cleanupTempFile()
            activeSessionId = null
        }

        return result
    }

    private fun encryptFile(source: File, destination: File): ByteArray {
        val key = getOrCreateSecretKey()
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, key)
        val iv = cipher.iv

        source.inputStream().use { input ->
            destination.outputStream().use { output ->
                val buffer = ByteArray(4096)
                var bytesRead = input.read(buffer)
                while (bytesRead != -1) {
                    val encryptedChunk = cipher.update(buffer, 0, bytesRead)
                    if (encryptedChunk != null) {
                        output.write(encryptedChunk)
                    }
                    bytesRead = input.read(buffer)
                }
                val finalChunk = cipher.doFinal()
                if (finalChunk != null) {
                    output.write(finalChunk)
                }
            }
        }
        return iv
    }

    private fun cleanupTempFile() {
        try {
            tempFile?.let {
                if (it.exists()) {
                    it.delete()
                }
            }
        } catch (e: Exception) {
            Timber.e(e, "Error clearing temporary recording file")
        } finally {
            tempFile = null
        }
    }
}
