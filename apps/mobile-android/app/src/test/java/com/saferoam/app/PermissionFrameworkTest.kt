package com.saferoam.app

import com.saferoam.app.core.permission.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.*
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class PermissionFrameworkTest {

    private val testDispatcher = StandardTestDispatcher()

    @Before
    fun setUp() {
        Dispatchers.setMain(testDispatcher)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    @Test
    fun testPermissionManagerMappings() {
        // Test Location mapping
        val locationPerms = PermissionManager.getAndroidPermissions(AppPermission.Location)
        assertEquals(2, locationPerms.size)
        assertTrue(locationPerms.contains("android.permission.ACCESS_FINE_LOCATION"))
        assertTrue(locationPerms.contains("android.permission.ACCESS_COARSE_LOCATION"))

        // Test Microphone mapping
        val micPerms = PermissionManager.getAndroidPermissions(AppPermission.Microphone)
        assertEquals(1, micPerms.size)
        assertEquals("android.permission.RECORD_AUDIO", micPerms.first())

        // Test Camera mapping
        val cameraPerms = PermissionManager.getAndroidPermissions(AppPermission.Camera)
        assertEquals(1, cameraPerms.size)
        assertEquals("android.permission.CAMERA", cameraPerms.first())

        // Test Contacts mapping
        val contactPerms = PermissionManager.getAndroidPermissions(AppPermission.Contacts)
        assertEquals(1, contactPerms.size)
        assertEquals("android.permission.READ_CONTACTS", contactPerms.first())
    }

    @Test
    fun testPermissionViewModelStateTransitions() = runTest(testDispatcher) {
        val mockRepo = object : PermissionRepository {
            var requestHistory = mutableSetOf<String>()
            var systemStatus = PermissionStatus.NOT_DETERMINED
            var settingsOpened = false

            override fun getPermissionStatus(permission: AppPermission, activity: android.app.Activity?): PermissionStatus {
                return systemStatus
            }

            override fun hasRequestedPermission(permission: AppPermission): Boolean {
                return requestHistory.contains(permission.id)
            }

            override fun setRequestedPermission(permission: AppPermission) {
                requestHistory.add(permission.id)
            }

            override fun openSettings() {
                settingsOpened = true
            }
        }

        val analytics = PermissionAnalytics()
        val viewModel = PermissionViewModel(mockRepo, analytics)
        testScheduler.advanceUntilIdle()

        // Initial check - should require rationale for mic since NOT_DETERMINED
        var callbackTriggered = false
        var lastResult: PermissionResult? = null

        viewModel.checkAndRequestPermission(AppPermission.Microphone, null) { res ->
            callbackTriggered = true
            lastResult = res
        }
        testScheduler.advanceUntilIdle()

        // Verify pre-request rationale flow triggered
        assertEquals(AppPermission.Microphone, viewModel.pendingRationale.value)
        assertEquals(null, viewModel.pendingSettingsRecovery.value)

        // Accept rationale -> triggers launcher launch state
        viewModel.onRationaleAccepted(AppPermission.Microphone)
        testScheduler.advanceUntilIdle()
        assertEquals(null, viewModel.pendingRationale.value)
        assertEquals(AppPermission.Microphone, viewModel.launchSystemRequest.value)

        // Simulate launcher returns granted
        mockRepo.systemStatus = PermissionStatus.GRANTED
        viewModel.onSystemResultReturned(AppPermission.Microphone, true, null)
        testScheduler.advanceUntilIdle()

        // Callback should be invoked with Granted
        assertTrue(callbackTriggered)
        assertEquals(PermissionResult.Granted, lastResult)
        assertTrue(mockRepo.requestHistory.contains(AppPermission.Microphone.id))
    }
}
