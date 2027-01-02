package com.saferoam.app.feature.journey

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.saferoam.app.data.remote.dto.*
import com.saferoam.app.domain.repository.AlertRepository
import com.saferoam.app.domain.repository.SessionRepository
import com.saferoam.app.core.hardware.SafetyHardwareManager
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

sealed interface JourneyUiState {
    object Idle : JourneyUiState
    object Loading : JourneyUiState
    data class Success(val activeSession: StartSessionResponse) : JourneyUiState
    data class Active(val sessionDetail: SessionDetailResponse) : JourneyUiState
    data class Error(val message: String) : JourneyUiState
}

@HiltViewModel
class JourneyViewModel @Inject constructor(
    private val sessionRepository: SessionRepository,
    private val alertRepository: AlertRepository,
    private val safetyHardwareManager: SafetyHardwareManager
) : ViewModel() {

    private val _uiState = MutableStateFlow<JourneyUiState>(JourneyUiState.Idle)
    val uiState: StateFlow<JourneyUiState> = _uiState.asStateFlow()

    private val _sosState = MutableStateFlow<Boolean>(false)
    val sosState: StateFlow<Boolean> = _sosState.asStateFlow()

    private val _sosStatusMessage = MutableStateFlow<String?>(null)
    val sosStatusMessage: StateFlow<String?> = _sosStatusMessage.asStateFlow()

    private var sosPollingJob: Job? = null

    private val _sessionHistory = MutableStateFlow<List<SessionListItem>>(emptyList())
    val sessionHistory: StateFlow<List<SessionListItem>> = _sessionHistory.asStateFlow()

    private val _isHistoryLoading = MutableStateFlow<Boolean>(false)
    val isHistoryLoading: StateFlow<Boolean> = _isHistoryLoading.asStateFlow()

    private val _activeEmergency = MutableStateFlow<ActiveEmergencyResponse?>(null)
    val activeEmergency: StateFlow<ActiveEmergencyResponse?> = _activeEmergency.asStateFlow()

    private val _currentSessionDetails = MutableStateFlow<SessionDetailResponse?>(null)
    val currentSessionDetails: StateFlow<SessionDetailResponse?> = _currentSessionDetails.asStateFlow()

    private val _searchResults = MutableStateFlow<List<GeocodeSearchResult>>(emptyList())
    val searchResults: StateFlow<List<GeocodeSearchResult>> = _searchResults.asStateFlow()

    private val _routeGeometry = MutableStateFlow<RouteGeometry?>(null)
    val routeGeometry: StateFlow<RouteGeometry?> = _routeGeometry.asStateFlow()

    private val _nearbyServices = MutableStateFlow<List<EmergencyServiceDto>>(emptyList())
    val nearbyServices: StateFlow<List<EmergencyServiceDto>> = _nearbyServices.asStateFlow()

    private val _isNearbyServicesLoading = MutableStateFlow(false)
    val isNearbyServicesLoading: StateFlow<Boolean> = _isNearbyServicesLoading.asStateFlow()

    private val _nearbyServicesError = MutableStateFlow<String?>(null)
    val nearbyServicesError: StateFlow<String?> = _nearbyServicesError.asStateFlow()


    fun startJourney(
        originLat: Double,
        originLng: Double,
        originAddress: String?,
        destLat: Double,
        destLng: Double,
        destAddress: String?,
        transportMode: String,
        onStarted: (sessionId: String) -> Unit
    ) {
        viewModelScope.launch {
            _uiState.value = JourneyUiState.Loading
            sessionRepository.startSession(
                originLat = originLat,
                originLng = originLng,
                originAddress = originAddress,
                destLat = destLat,
                destLng = destLng,
                destAddress = destAddress,
                transportMode = transportMode
            ).onSuccess {
                _uiState.value = JourneyUiState.Success(it)
                onStarted(it.sessionId)
            }.onFailure {
                _uiState.value = JourneyUiState.Error(it.message ?: "Failed to start journey")
            }
        }
    }

    fun loadJourneyHistory() {
        viewModelScope.launch {
            _isHistoryLoading.value = true
            sessionRepository.getSessionHistory()
                .onSuccess {
                    _sessionHistory.value = it
                    _isHistoryLoading.value = false
                }
                .onFailure {
                    // Fallback to empty
                    _sessionHistory.value = emptyList()
                    _isHistoryLoading.value = false
                }
        }
    }

    fun loadActiveEmergency() {
        viewModelScope.launch {
            sessionRepository.getActiveEmergency()
                .onSuccess {
                    _activeEmergency.value = it
                }
                .onFailure {
                    _activeEmergency.value = null
                }
        }
    }

    fun loadJourneyDetails(id: String) {
        viewModelScope.launch {
            _uiState.value = JourneyUiState.Loading
            sessionRepository.getSessionDetails(id)
                .onSuccess {
                    _currentSessionDetails.value = it
                    _uiState.value = JourneyUiState.Active(it)
                }
                .onFailure {
                    _uiState.value = JourneyUiState.Error(it.message ?: "Failed to load journey details")
                }
        }
    }

    fun endJourney(id: String, onEnded: () -> Unit) {
        viewModelScope.launch {
            _uiState.value = JourneyUiState.Loading
            safetyHardwareManager.stopEmergencySignals()
            sessionRepository.endSession(id)
                .onSuccess {
                    _uiState.value = JourneyUiState.Idle
                    onEnded()
                }
                .onFailure {
                    _uiState.value = JourneyUiState.Error(it.message ?: "Failed to end journey")
                }
        }
    }

    fun triggerSos(id: String) {
        viewModelScope.launch {
            _sosState.value = true
            safetyHardwareManager.startEmergencySignals(id)
            sessionRepository.triggerSos(id, "Emergency trigger via mobile shake or button press")
                .onSuccess { res ->
                    _sosState.value = false
                    _sosStatusMessage.value = if (res.deliveryStatus == "dispatched") {
                        "Checking delivery status. Call 112 if you need immediate help."
                    } else {
                        SosDeliveryMessages.offline().text
                    }
                    if (!res.alertId.isNullOrBlank()) {
                        pollAlertDeliveryStatus(res.alertId)
                    }
                }
                .onFailure {
                    _sosState.value = false
                    _sosStatusMessage.value = SosDeliveryMessages.offline().text
                }
        }
    }

    private fun pollAlertDeliveryStatus(alertId: String) {
        sosPollingJob?.cancel()
        sosPollingJob = viewModelScope.launch {
            var attempt = 0
            var consecutiveErrors = 0
            while (attempt < 60) {
                alertRepository.getAlertDetails(alertId)
                    .onSuccess { alert ->
                        consecutiveErrors = 0
                        val msg = SosDeliveryMessages.format(alert.deliverySummary?.overallStatus)
                        _sosStatusMessage.value = msg.text
                        if (msg.isTerminal || alert.status == "resolved") {
                            return@launch
                        }
                    }
                    .onFailure {
                        consecutiveErrors += 1
                        _sosStatusMessage.value = SosDeliveryMessages.unknown().text
                        if (consecutiveErrors >= 5) {
                            return@launch
                        }
                    }
                delay(SosDeliveryMessages.nextPollDelayMs(attempt))
                attempt += 1
            }
            _sosStatusMessage.value = SosDeliveryMessages.unknown().text
        }
    }

    override fun onCleared() {
        sosPollingJob?.cancel()
        super.onCleared()
    }

    fun snoozeJourney(id: String, minutes: Int) {
        viewModelScope.launch {
            _uiState.value = JourneyUiState.Loading
            sessionRepository.snoozeSession(id, minutes)
                .onSuccess {
                    loadJourneyDetails(id)
                }
                .onFailure {
                    _uiState.value = JourneyUiState.Error(it.message ?: "Failed to snooze")
                }
        }
    }

    fun confirmCheckin(id: String) {
        viewModelScope.launch {
            _uiState.value = JourneyUiState.Loading
            sessionRepository.sessionCheckin(id)
                .onSuccess {
                    loadJourneyDetails(id)
                }
                .onFailure {
                    _uiState.value = JourneyUiState.Error(it.message ?: "Failed to check-in")
                }
        }
    }

    fun searchDestination(query: String) {
        viewModelScope.launch {
            sessionRepository.searchAddress(query)
                .onSuccess { _searchResults.value = it }
                .onFailure { _searchResults.value = emptyList() }
        }
    }

    fun fetchRouteDetails(originLat: Double, originLng: Double, destLat: Double, destLng: Double) {
        viewModelScope.launch {
            sessionRepository.getRoute(originLat, originLng, destLat, destLng)
                .onSuccess { _routeGeometry.value = it }
                .onFailure { _routeGeometry.value = null }
        }
    }

    fun loadNearbyServices(lat: Double, lng: Double) {
        viewModelScope.launch {
            _isNearbyServicesLoading.value = true
            _nearbyServicesError.value = null
            sessionRepository.getNearbyServices(lat, lng)
                .onSuccess { _nearbyServices.value = it }
                .onFailure {
                    _nearbyServices.value = emptyList()
                    _nearbyServicesError.value = it.message ?: "Nearby services are unavailable"
                }
            _isNearbyServicesLoading.value = false
        }
    }

    // ── T11: Session summary (for JourneyCompletedScreen) ─────────────────────
    private val _sessionSummary = MutableStateFlow<SessionSummaryResponse?>(null)
    val sessionSummary: StateFlow<SessionSummaryResponse?> = _sessionSummary.asStateFlow()

    fun loadSessionSummary(id: String) {
        viewModelScope.launch {
            sessionRepository.getSessionSummary(id)
                .onSuccess { _sessionSummary.value = it }
                .onFailure { _sessionSummary.value = null }
        }
    }

    // ── T09: Delete session (wired to JourneyDetailsScreen) ────────────────────
    fun deleteSession(id: String, onDeleted: () -> Unit) {
        viewModelScope.launch {
            sessionRepository.deleteSession(id)
                .onSuccess { onDeleted() }
                .onFailure {
                    _uiState.value = JourneyUiState.Error(it.message ?: "Failed to delete journey")
                }
        }
    }
}
