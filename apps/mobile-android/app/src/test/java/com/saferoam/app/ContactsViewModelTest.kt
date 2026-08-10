package com.saferoam.app

import com.saferoam.app.data.remote.dto.ContactResponse
import com.saferoam.app.data.remote.dto.CreateContactRequest
import com.saferoam.app.data.remote.dto.ReorderContactsResponse
import com.saferoam.app.domain.repository.ContactRepository
import com.saferoam.app.feature.contacts.ContactsUiState
import com.saferoam.app.feature.contacts.ContactsViewModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.*
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class ContactsViewModelTest {

    private val testDispatcher = StandardTestDispatcher()
    private lateinit var mockRepository: FakeContactRepository
    private lateinit var viewModel: ContactsViewModel

    @Before
    fun setUp() {
        Dispatchers.setMain(testDispatcher)
        mockRepository = FakeContactRepository()
        val fakeAuthRepository = object : com.saferoam.app.domain.repository.AuthRepository {
            override suspend fun register(
                name: String,
                email: String,
                phone: String,
                password: String,
                duressPassword: String?,
                termsAccepted: Boolean,
                privacyAccepted: Boolean
            ): Result<com.saferoam.app.data.remote.dto.RegisterResponseData> = Result.failure(Exception())
            override suspend fun login(email: String, password: String): Result<com.saferoam.app.data.remote.dto.LoginResponseData> = Result.failure(Exception())
            override suspend fun logout(): Result<Unit> = Result.failure(Exception())
            override suspend fun sendOtp(phone: String): Result<Unit> = Result.failure(Exception())
            override suspend fun verifyOtp(phone: String, code: String): Result<Unit> = Result.failure(Exception())
            override suspend fun forgotPassword(email: String): Result<Unit> = Result.failure(Exception())
            override suspend fun resetPassword(token: String, password: String): Result<Unit> = Result.failure(Exception())
            override suspend fun getProfile(): Result<com.saferoam.app.data.remote.dto.UserProfile> = Result.failure(Exception())
            override suspend fun updateProfile(profile: com.saferoam.app.data.remote.dto.UserProfile): Result<com.saferoam.app.data.remote.dto.UserProfile> = Result.failure(Exception())
            override suspend fun isUserLoggedIn(): Boolean = false
            override suspend fun getNotificationSettings(): Result<com.saferoam.app.data.remote.dto.NotificationSettingsResponse> = Result.failure(Exception())
            override suspend fun updateNotificationSettings(request: com.saferoam.app.data.remote.dto.UpdateNotificationSettingsRequest): Result<com.saferoam.app.data.remote.dto.NotificationSettingsResponse> = Result.failure(Exception())
            override suspend fun getPrivacySettings(): Result<com.saferoam.app.data.remote.dto.PrivacySettingsResponse> = Result.failure(Exception())
            override suspend fun updatePrivacySettings(request: com.saferoam.app.data.remote.dto.UpdatePrivacySettingsRequest): Result<com.saferoam.app.data.remote.dto.PrivacySettingsResponse> = Result.failure(Exception())
            override suspend fun getEscalationSettings(): Result<com.saferoam.app.data.remote.dto.EscalationSettingsResponse> = Result.success(com.saferoam.app.data.remote.dto.EscalationSettingsResponse(240, 180, 120))
            override suspend fun updateEscalationSettings(request: com.saferoam.app.data.remote.dto.UpdateEscalationSettingsRequest): Result<com.saferoam.app.data.remote.dto.EscalationSettingsResponse> = Result.failure(Exception())
            override suspend fun getActiveDevices(): Result<List<com.saferoam.app.data.remote.dto.ActiveSessionResponse>> = Result.failure(Exception())
            override suspend fun revokeAllDevices(): Result<Unit> = Result.failure(Exception())
            override suspend fun purgeLocationHistory(): Result<Unit> = Result.failure(Exception())
            override suspend fun changePassword(request: com.saferoam.app.data.remote.dto.ChangePasswordRequest): Result<Unit> = Result.failure(Exception())
            override suspend fun getDuressStatus(): Result<com.saferoam.app.data.remote.dto.DuressStatusResponse> = Result.failure(Exception())
            override suspend fun updateDuressPassword(request: com.saferoam.app.data.remote.dto.UpdateDuressPasswordRequest): Result<Unit> = Result.failure(Exception())
            override suspend fun removeDuressPassword(request: com.saferoam.app.data.remote.dto.RemoveDuressPasswordRequest): Result<Unit> = Result.failure(Exception())
            override suspend fun deleteAccount(): Result<Unit> = Result.failure(Exception())
            override suspend fun getAppVersion(): Result<String> = Result.failure(Exception())
        }
        viewModel = ContactsViewModel(mockRepository, fakeAuthRepository)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    @Test
    fun testFetchContactsSuccess() = runTest(testDispatcher) {
        val contactsList = listOf(
            ContactResponse(
                id = "1",
                userId = "1",
                contactName = "Alice",
                contactPhone = "123",
                contactEmail = "alice@test.com",
                notifyVia = listOf("sms"),
                priorityLevel = 2,
                activeHoursStart = null,
                activeHoursEnd = null,
                createdAt = "2026-06-05T00:00:00Z",
                updatedAt = "2026-06-05T00:00:00Z"
            ),
            ContactResponse(
                id = "2",
                userId = "1",
                contactName = "Bob",
                contactPhone = "456",
                contactEmail = "bob@test.com",
                notifyVia = listOf("sms"),
                priorityLevel = 1,
                activeHoursStart = null,
                activeHoursEnd = null,
                createdAt = "2026-06-05T00:00:00Z",
                updatedAt = "2026-06-05T00:00:00Z"
            )
        )
        mockRepository.contactsResult = Result.success(contactsList)

        viewModel.fetchContacts()

        assertTrue(viewModel.uiState.value is ContactsUiState.Loading)

        testScheduler.advanceUntilIdle()

        assertTrue(viewModel.uiState.value is ContactsUiState.Success)
        val sortedList = (viewModel.uiState.value as ContactsUiState.Success).contacts
        assertEquals(2, sortedList.size)
        assertEquals("Bob", sortedList[0].contactName) // Priority 1 comes first
        assertEquals("Alice", sortedList[1].contactName) // Priority 2 comes second
    }

    @Test
    fun testFetchContactsFailure() = runTest(testDispatcher) {
        mockRepository.contactsResult = Result.failure(Exception("Failed to fetch"))

        viewModel.fetchContacts()

        testScheduler.advanceUntilIdle()

        assertTrue(viewModel.uiState.value is ContactsUiState.Error)
        assertEquals("Failed to fetch", (viewModel.uiState.value as ContactsUiState.Error).message)
    }

    @Test
    fun testAddContactSuccess() = runTest(testDispatcher) {
        val addedContact = ContactResponse(
            id = "3",
            userId = "1",
            contactName = "Charlie",
            contactPhone = "789",
            contactEmail = "charlie@test.com",
            notifyVia = listOf("sms"),
            priorityLevel = 3,
            activeHoursStart = null,
            activeHoursEnd = null,
            createdAt = "2026-06-05T00:00:00Z",
            updatedAt = "2026-06-05T00:00:00Z"
        )
        mockRepository.createContactResult = Result.success(addedContact)
        mockRepository.contactsResult = Result.success(emptyList())

        var completed = false
        viewModel.addContact("Charlie", "789", "charlie@test.com", 3) {
            completed = true
        }

        testScheduler.advanceUntilIdle()

        assertTrue(completed)
        assertTrue(viewModel.uiState.value is ContactsUiState.Success)
    }

    @Test
    fun testAddContactFailure() = runTest(testDispatcher) {
        mockRepository.createContactResult = Result.failure(Exception("Could not create"))

        var completed = false
        viewModel.addContact("Charlie", "789", "charlie@test.com", 3) {
            completed = true
        }

        testScheduler.advanceUntilIdle()

        assertTrue(!completed)
        assertTrue(viewModel.uiState.value is ContactsUiState.Error)
        assertEquals("Could not create", (viewModel.uiState.value as ContactsUiState.Error).message)
    }

    // ── FAKE CONTACT REPOSITORY ───────────────────────────────────
    private class FakeContactRepository : ContactRepository {
        var contactsResult: Result<List<ContactResponse>> = Result.failure(Exception("Not implemented"))
        var createContactResult: Result<ContactResponse> = Result.failure(Exception("Not implemented"))

        override suspend fun getContacts(): Result<List<ContactResponse>> = contactsResult

        override suspend fun createContact(request: CreateContactRequest): Result<ContactResponse> = createContactResult

        override suspend fun updatePriorities(orderedIds: List<String>): Result<ReorderContactsResponse> {
            return Result.success(ReorderContactsResponse(orderedIds.size))
        }

        override suspend fun getContactDetails(id: String): Result<ContactResponse> {
            return Result.failure(Exception("Not implemented"))
        }

        override suspend fun updateContact(id: String, request: CreateContactRequest): Result<ContactResponse> {
            return Result.failure(Exception("Not implemented"))
        }

        override suspend fun deleteContact(id: String): Result<Unit> = Result.success(Unit)
    }
}
