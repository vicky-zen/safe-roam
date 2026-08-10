package com.saferoam.app.feature.contacts

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.saferoam.app.data.remote.dto.ContactResponse
import com.saferoam.app.data.remote.dto.CreateContactRequest
import com.saferoam.app.domain.repository.ContactRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

sealed interface ContactsUiState {
    object Loading : ContactsUiState
    data class Success(val contacts: List<ContactResponse>) : ContactsUiState
    data class Error(val message: String) : ContactsUiState
}

@HiltViewModel
class ContactsViewModel @Inject constructor(
    private val contactRepository: ContactRepository,
    private val authRepository: com.saferoam.app.domain.repository.AuthRepository
) : ViewModel() {

    private val _uiState = MutableStateFlow<ContactsUiState>(ContactsUiState.Loading)
    val uiState: StateFlow<ContactsUiState> = _uiState.asStateFlow()

    private val _level1Timeout = MutableStateFlow(4)
    val level1Timeout: StateFlow<Int> = _level1Timeout.asStateFlow()

    private val _level2Timeout = MutableStateFlow(3)
    val level2Timeout: StateFlow<Int> = _level2Timeout.asStateFlow()

    private val _level3Timeout = MutableStateFlow(2)
    val level3Timeout: StateFlow<Int> = _level3Timeout.asStateFlow()

    fun fetchEscalationSettings() {
        viewModelScope.launch {
            authRepository.getEscalationSettings().onSuccess { settings ->
                _level1Timeout.value = (settings.escalationLevel1TimeoutS ?: 240) / 60
                _level2Timeout.value = (settings.escalationLevel2TimeoutS ?: 180) / 60
                _level3Timeout.value = (settings.escalationLevel3TimeoutS ?: 120) / 60
            }
        }
    }

    fun updateEscalationTimeouts(level1Min: Int, level2Min: Int, level3Min: Int, onComplete: () -> Unit) {
        viewModelScope.launch {
            _level1Timeout.value = level1Min
            _level2Timeout.value = level2Min
            _level3Timeout.value = level3Min
            authRepository.updateEscalationSettings(com.saferoam.app.data.remote.dto.UpdateEscalationSettingsRequest(
                escalationLevel1TimeoutS = level1Min * 60,
                escalationLevel2TimeoutS = level2Min * 60,
                escalationLevel3TimeoutS = level3Min * 60
            )).onSuccess {
                onComplete()
            }.onFailure {
                onComplete()
            }
        }
    }

    private val _selectedContact = MutableStateFlow<ContactResponse?>(null)
    val selectedContact: StateFlow<ContactResponse?> = _selectedContact.asStateFlow()

    fun fetchContacts() {
        viewModelScope.launch {
            _uiState.value = ContactsUiState.Loading
            contactRepository.getContacts()
                .onSuccess {
                    _uiState.value = ContactsUiState.Success(it.sortedBy { c -> c.priorityLevel })
                }
                .onFailure {
                    _uiState.value = ContactsUiState.Error(it.message ?: "Failed to load contacts")
                }
        }
    }

    fun fetchContactDetails(id: String) {
        viewModelScope.launch {
            contactRepository.getContactDetails(id)
                .onSuccess { _selectedContact.value = it }
                .onFailure { /* fallback or handle error */ }
        }
    }

    fun addContact(
        name: String,
        phone: String,
        email: String,
        priority: Int,
        notifyVia: List<String> = listOf("sms"),
        activeHoursStart: String? = null,
        activeHoursEnd: String? = null,
        onComplete: () -> Unit
    ) {
        viewModelScope.launch {
            if (name.isBlank() || phone.isBlank()) {
                _uiState.value = ContactsUiState.Error("Validation failed: Contact name and phone are required.")
                return@launch
            }
            _uiState.value = ContactsUiState.Loading
            val request = CreateContactRequest(
                contactName = name,
                contactPhone = phone,
                contactEmail = if (email.isBlank()) null else email,
                priorityLevel = priority,
                notifyVia = notifyVia,
                activeHoursStart = activeHoursStart,
                activeHoursEnd = activeHoursEnd
            )
            contactRepository.createContact(request)
                .onSuccess {
                    fetchContacts()
                    onComplete()
                }
                .onFailure {
                    _uiState.value = ContactsUiState.Error(it.message ?: "Failed to add contact")
                }
        }
    }

    fun updateContact(
        id: String,
        name: String,
        phone: String,
        email: String,
        priority: Int,
        notifyVia: List<String> = listOf("sms"),
        activeHoursStart: String? = null,
        activeHoursEnd: String? = null,
        onComplete: () -> Unit
    ) {
        viewModelScope.launch {
            if (name.isBlank() || phone.isBlank()) {
                _uiState.value = ContactsUiState.Error("Validation failed: Contact name and phone are required.")
                return@launch
            }
            _uiState.value = ContactsUiState.Loading
            val request = CreateContactRequest(
                contactName = name,
                contactPhone = phone,
                contactEmail = if (email.isBlank()) null else email,
                priorityLevel = priority,
                notifyVia = notifyVia,
                activeHoursStart = activeHoursStart,
                activeHoursEnd = activeHoursEnd
            )
            contactRepository.updateContact(id, request)
                .onSuccess {
                    fetchContacts()
                    onComplete()
                }
                .onFailure {
                    _uiState.value = ContactsUiState.Error(it.message ?: "Failed to update contact")
                }
        }
    }

    fun clearError() {
        if (_uiState.value is ContactsUiState.Error) {
            fetchContacts()
        }
    }

    fun updatePriorities(orderedIds: List<String>) {
        viewModelScope.launch {
            _uiState.value = ContactsUiState.Loading
            contactRepository.updatePriorities(orderedIds)
                .onSuccess {
                    fetchContacts()
                }
                .onFailure {
                    _uiState.value = ContactsUiState.Error(it.message ?: "Failed to update priorities")
                }
        }
    }

    fun deleteContact(id: String) {
        viewModelScope.launch {
            _uiState.value = ContactsUiState.Loading
            contactRepository.deleteContact(id)
                .onSuccess {
                    fetchContacts()
                }
                .onFailure {
                    _uiState.value = ContactsUiState.Error(it.message ?: "Failed to delete contact")
                }
        }
    }
}
