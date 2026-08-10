package com.saferoam.app.feature.zones

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.saferoam.app.data.remote.dto.CreateZoneRequest
import com.saferoam.app.data.remote.dto.ZoneResponse
import com.saferoam.app.domain.repository.ZoneRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

sealed interface ZonesUiState {
    object Loading : ZonesUiState
    data class Success(val zones: List<ZoneResponse>) : ZonesUiState
    data class Error(val message: String) : ZonesUiState
}

@HiltViewModel
class ZonesViewModel @Inject constructor(
    private val zoneRepository: ZoneRepository,
    private val safeZoneDao: com.saferoam.app.data.local.dao.SafeZoneDao
) : ViewModel() {

    private val _uiState = MutableStateFlow<ZonesUiState>(ZonesUiState.Loading)
    val uiState: StateFlow<ZonesUiState> = _uiState.asStateFlow()

    private val _selectedZone = MutableStateFlow<ZoneResponse?>(null)
    val selectedZone: StateFlow<ZoneResponse?> = _selectedZone.asStateFlow()

    private val _localSafeZones = MutableStateFlow<List<com.saferoam.app.data.local.entity.SafeZone>>(emptyList())
    val localSafeZones: StateFlow<List<com.saferoam.app.data.local.entity.SafeZone>> = _localSafeZones.asStateFlow()

    init {
        fetchLocalSafeZones()
    }

    fun fetchLocalSafeZones() {
        viewModelScope.launch {
            try {
                _localSafeZones.value = safeZoneDao.getAllSafeZones()
            } catch (e: Exception) {
                // ignore
            }
        }
    }

    fun addSafeZone(name: String, latitude: Double, longitude: Double, radius: Double) {
        viewModelScope.launch {
            val safeZone = com.saferoam.app.data.local.entity.SafeZone(
                name = name,
                latitude = latitude,
                longitude = longitude,
                radiusMeters = radius,
                notifyOnEnter = true,
                notifyOnExit = true
            )
            safeZoneDao.insertSafeZone(safeZone)
            fetchLocalSafeZones()
        }
    }

    fun deleteSafeZone(safeZone: com.saferoam.app.data.local.entity.SafeZone) {
        viewModelScope.launch {
            safeZoneDao.deleteSafeZone(safeZone)
            fetchLocalSafeZones()
        }
    }

    fun fetchZones() {
        viewModelScope.launch {
            _uiState.value = ZonesUiState.Loading
            zoneRepository.getZones()
                .onSuccess {
                    _uiState.value = ZonesUiState.Success(it)
                }
                .onFailure {
                    _uiState.value = ZonesUiState.Error(it.message ?: "Failed to fetch hazard zones")
                }
        }
    }

    fun fetchZoneDetails(id: String) {
        viewModelScope.launch {
            zoneRepository.getZoneDetails(id)
                .onSuccess {
                    _selectedZone.value = it
                }
                .onFailure {
                    // Fallback or ignore
                }
        }
    }

    fun voteZone(id: String, type: String) {
        viewModelScope.launch {
            zoneRepository.voteZone(id, type)
                .onSuccess {
                    fetchZoneDetails(id)
                }
                .onFailure {
                    // Fail silently or update UI state
                }
        }
    }

    fun flagZone(id: String, reason: String, note: String?) {
        viewModelScope.launch {
            zoneRepository.flagZone(id, reason, note)
                .onSuccess {
                    fetchZoneDetails(id)
                }
                .onFailure {
                    // Fail silently
                }
        }
    }

    fun reportUnsafeZone(lat: Double, lng: Double, title: String, description: String, category: String, onComplete: () -> Unit) {
        viewModelScope.launch {
            if (title.isBlank() || description.isBlank()) {
                _uiState.value = ZonesUiState.Error("Validation failed: Title and Description are required.")
                return@launch
            }
            _uiState.value = ZonesUiState.Loading
            val request = CreateZoneRequest(
                lat = lat,
                lng = lng,
                title = title,
                description = description,
                category = category,
                isAnonymous = true,
                radiusMeters = 200
            )
            zoneRepository.reportZone(request)
                .onSuccess {
                    fetchZones()
                    onComplete()
                }
                .onFailure {
                    _uiState.value = ZonesUiState.Error(it.message ?: "Failed to report unsafe zone")
                }
        }
    }
}
