package com.saferoam.app.core.hardware

import android.content.Context
import android.hardware.camera2.CameraManager
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.net.Uri
import com.saferoam.app.data.remote.dto.CreateEvidenceRequest
import com.saferoam.app.domain.repository.EvidenceRepository
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.*
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.asRequestBody
import timber.log.Timber
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class SafetyHardwareManager @Inject constructor(
    @ApplicationContext private val context: Context,
    private val audioRecorder: AudioRecorder,
    private val evidenceRepository: EvidenceRepository
) {
    private var mediaPlayer: MediaPlayer? = null
    private var strobeJob: Job? = null
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private var activeSessionId: String? = null

    private val cameraManager by lazy {
        context.getSystemService(Context.CAMERA_SERVICE) as? CameraManager
    }

    private var cameraId: String? = null

    init {
        try {
            cameraId = cameraManager?.cameraIdList?.firstOrNull()
        } catch (e: Exception) {
            Timber.e(e, "Failed to get camera ID for flashlight")
        }
    }

    @Synchronized
    fun startAlarm() {
        if (mediaPlayer?.isPlaying == true) return
        stopAlarm()
        try {
            val alarmUri: Uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
                ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
            mediaPlayer = MediaPlayer().apply {
                setDataSource(context, alarmUri)
                setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build()
                )
                isLooping = true
                prepare()
                start()
            }
            Timber.d("Loud alarm/siren started playing.")
        } catch (e: Exception) {
            Timber.e(e, "Error starting alarm player")
        }
    }

    @Synchronized
    fun stopAlarm() {
        try {
            mediaPlayer?.let {
                if (it.isPlaying) {
                    it.stop()
                }
                it.release()
            }
            mediaPlayer = null
            Timber.d("Alarm/siren stopped.")
        } catch (e: Exception) {
            Timber.e(e, "Error stopping alarm player")
        }
    }

    fun startStrobe() {
        if (strobeJob?.isActive == true) return
        val id = cameraId ?: return
        val manager = cameraManager ?: return

        strobeJob = scope.launch {
            var state = false
            try {
                while (isActive) {
                    state = !state
                    manager.setTorchMode(id, state)
                    delay(200) // 5Hz frequency strobe
                }
            } catch (e: Exception) {
                Timber.e(e, "Error during flashlight strobe")
            } finally {
                // Ensure torch is off when stopped
                try {
                    manager.setTorchMode(id, false)
                } catch (e: Exception) {
                    Timber.e(e, "Failed to turn off flashlight in clean up")
                }
            }
        }
        Timber.d("Flashlight strobe started.")
    }

    fun stopStrobe() {
        strobeJob?.cancel()
        strobeJob = null
        Timber.d("Flashlight strobe stopped.")
    }

    fun startEmergencySignals(sessionId: String? = null) {
        activeSessionId = sessionId
        startAlarm()
        startStrobe()
        audioRecorder.startRecording(sessionId ?: "SOS_UNASSOCIATED")
    }

    fun stopEmergencySignals() {
        stopAlarm()
        stopStrobe()
        
        val result = audioRecorder.stopRecording()
        val sessionId = activeSessionId
        activeSessionId = null

        if (result != null) {
            scope.launch {
                try {
                    val file = result.file
                    val requestBody = file.asRequestBody("audio/mp4".toMediaTypeOrNull())
                    val multipartBody = MultipartBody.Part.createFormData("file", file.name, requestBody)

                    evidenceRepository.uploadEvidenceFile(multipartBody)
                        .onSuccess { uploadResponse ->
                            val request = CreateEvidenceRequest(
                                type = "audio",
                                title = "Emergency SOS Recording",
                                fileUrl = uploadResponse.fileUrl,
                                fileSizeBytes = uploadResponse.fileSizeBytes,
                                mimeType = uploadResponse.mimeType,
                                encryptionIv = result.ivBase64,
                                encryptionKeyId = result.keyId,
                                sessionId = sessionId ?: "SOS_UNASSOCIATED"
                            )
                            evidenceRepository.createEvidence(request)
                                .onSuccess {
                                    Timber.i("SOS audio uploaded and saved to Evidence Journal successfully!")
                                    // Remove the local encrypted file now that it's uploaded
                                    try {
                                        file.delete()
                                    } catch (e: Exception) {
                                        // Ignore
                                    }
                                }
                                .onFailure {
                                    Timber.e(it, "Failed to create evidence entry for SOS audio")
                                }
                        }
                        .onFailure {
                            Timber.e(it, "Failed to upload SOS audio file")
                        }
                } catch (e: Exception) {
                    Timber.e(e, "Error uploading SOS audio recording")
                }
            }
        }
    }
}
