package com.saferoam.app.core.hardware

import android.content.Context
import android.media.MediaRecorder
import android.os.Build
import dagger.hilt.android.qualifiers.ApplicationContext
import timber.log.Timber
import java.io.File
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
        private const val FILE_PREFIX = "sos_audio_"
    }

    data class RecordingResult(val file: File)

    @Synchronized
    fun startRecording(sessionId: String) {
        if (mediaRecorder != null) {
            Timber.w("Audio recording is already in progress.")
            return
        }

        try {
            activeSessionId = sessionId
            val outputDir = context.cacheDir
            tempFile = File.createTempFile(FILE_PREFIX, ".mp4", outputDir)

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

        tempFile = null
        activeSessionId = null
        Timber.i("SOS audio recording finished and is ready for encrypted server storage.")
        return RecordingResult(sourceFile)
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
