package com.saferoam.app.feature.evidence

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.saferoam.app.data.remote.dto.CreateEvidenceRequest
import com.saferoam.app.data.remote.dto.EvidenceResponse
import com.saferoam.app.domain.repository.EvidenceRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.asRequestBody
import java.io.File
import javax.inject.Inject

sealed interface EvidenceUiState {
    object Idle : EvidenceUiState
    object Loading : EvidenceUiState
    data class Success(val entries: List<EvidenceResponse>) : EvidenceUiState
    data class PdfExported(val downloadUrl: String) : EvidenceUiState
    class Error(val message: String) : EvidenceUiState
}

@HiltViewModel
class EvidenceViewModel @Inject constructor(
    private val evidenceRepository: EvidenceRepository,
    private val sessionManager: com.saferoam.app.core.datastore.SessionManager
) : ViewModel() {

    private val _uiState = MutableStateFlow<EvidenceUiState>(EvidenceUiState.Idle)
    val uiState: StateFlow<EvidenceUiState> = _uiState.asStateFlow()

    fun fetchEvidence() {
        viewModelScope.launch {
            _uiState.value = EvidenceUiState.Loading
            evidenceRepository.getEvidence()
                .onSuccess {
                    _uiState.value = EvidenceUiState.Success(it)
                }
                .onFailure {
                    _uiState.value = EvidenceUiState.Success(emptyList())
                }
        }
    }

    fun addTextEvidence(title: String, content: String) {
        viewModelScope.launch {
            val sessionId = sessionManager.activeTripId
            if (sessionId.isNullOrBlank()) {
                _uiState.value = EvidenceUiState.Error("Validation failed: Active session required for evidence.")
                return@launch
            }
            _uiState.value = EvidenceUiState.Loading
            val request = CreateEvidenceRequest(
                type = "text",
                sessionId = sessionId,
                title = title,
                content = content
            )
            evidenceRepository.createEvidence(request)
                .onSuccess {
                    fetchEvidence()
                }
                .onFailure {
                    _uiState.value = EvidenceUiState.Error(it.message ?: "Failed to save entry")
                }
        }
    }

    fun uploadAudioEvidence(title: String, audioFile: File) {
        viewModelScope.launch {
            _uiState.value = EvidenceUiState.Loading
            val requestBody = audioFile.asRequestBody("audio/mp4".toMediaTypeOrNull())
            val multipartBody = MultipartBody.Part.createFormData("file", audioFile.name, requestBody)

            evidenceRepository.uploadEvidenceFile(multipartBody)
                .onSuccess { uploadResponse ->
                    // Now create evidence entry with uploaded URL
                    val sessionId = sessionManager.activeTripId
                    if (sessionId.isNullOrBlank()) {
                        _uiState.value = EvidenceUiState.Error("Validation failed: Active session required for evidence.")
                        return@onSuccess
                    }
                    val request = CreateEvidenceRequest(
                        type = "audio",
                        sessionId = sessionId,
                        title = title,
                        fileUrl = uploadResponse.fileUrl,
                        fileSizeBytes = uploadResponse.fileSizeBytes,
                        mimeType = uploadResponse.mimeType
                    )
                    evidenceRepository.createEvidence(request)
                        .onSuccess {
                            fetchEvidence()
                        }
                        .onFailure {
                            _uiState.value = EvidenceUiState.Error(it.message ?: "Failed to save upload reference")
                        }
                }
                .onFailure {
                    _uiState.value = EvidenceUiState.Error(it.message ?: "Failed to upload audio file")
                }
        }
    }

    fun uploadPhotoEvidence(title: String, photoFile: File) {
        viewModelScope.launch {
            _uiState.value = EvidenceUiState.Loading
            val requestBody = photoFile.asRequestBody("image/jpeg".toMediaTypeOrNull())
            val multipartBody = MultipartBody.Part.createFormData("file", photoFile.name, requestBody)

            evidenceRepository.uploadEvidenceFile(multipartBody)
                .onSuccess { uploadResponse ->
                    val sessionId = sessionManager.activeTripId
                    if (sessionId.isNullOrBlank()) {
                        _uiState.value = EvidenceUiState.Error("Validation failed: Active session required for evidence.")
                        return@onSuccess
                    }
                    val request = CreateEvidenceRequest(
                        type = "image",
                        sessionId = sessionId,
                        title = title,
                        fileUrl = uploadResponse.fileUrl,
                        fileSizeBytes = uploadResponse.fileSizeBytes,
                        mimeType = uploadResponse.mimeType
                    )
                    evidenceRepository.createEvidence(request)
                        .onSuccess {
                            fetchEvidence()
                        }
                        .onFailure {
                            _uiState.value = EvidenceUiState.Error(it.message ?: "Failed to save photo reference")
                        }
                }
                .onFailure {
                    _uiState.value = EvidenceUiState.Error(it.message ?: "Failed to upload photo file")
                }
        }
    }

    fun uploadVideoEvidence(title: String, videoFile: File) {
        viewModelScope.launch {
            _uiState.value = EvidenceUiState.Loading
            val requestBody = videoFile.asRequestBody("video/mp4".toMediaTypeOrNull())
            val multipartBody = MultipartBody.Part.createFormData("file", videoFile.name, requestBody)

            evidenceRepository.uploadEvidenceFile(multipartBody)
                .onSuccess { uploadResponse ->
                    val sessionId = sessionManager.activeTripId
                    if (sessionId.isNullOrBlank()) {
                        _uiState.value = EvidenceUiState.Error("Validation failed: Active session required for evidence.")
                        return@onSuccess
                    }
                    val request = CreateEvidenceRequest(
                        type = "video",
                        sessionId = sessionId,
                        title = title,
                        fileUrl = uploadResponse.fileUrl,
                        fileSizeBytes = uploadResponse.fileSizeBytes,
                        mimeType = uploadResponse.mimeType
                    )
                    evidenceRepository.createEvidence(request)
                        .onSuccess {
                            fetchEvidence()
                        }
                        .onFailure {
                            _uiState.value = EvidenceUiState.Error(it.message ?: "Failed to save video reference")
                        }
                }
                .onFailure {
                    _uiState.value = EvidenceUiState.Error(it.message ?: "Failed to upload video file")
                }
        }
    }

    fun exportPdf(entryIds: List<String>) {
        viewModelScope.launch {
            _uiState.value = EvidenceUiState.Loading
            evidenceRepository.exportEvidencePdf(entryIds)
                .onSuccess {
                    _uiState.value = EvidenceUiState.PdfExported(it.downloadUrl)
                }
                .onFailure {
                    _uiState.value = EvidenceUiState.Error(it.message ?: "Failed to export PDF")
                }
        }
    }

    fun resetState() {
        _uiState.value = EvidenceUiState.Idle
    }
}
