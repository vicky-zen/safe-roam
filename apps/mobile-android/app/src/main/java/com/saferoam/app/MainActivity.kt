package com.saferoam.app

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.view.KeyEvent
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.unit.dp
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.lifecycleScope
import androidx.core.content.ContextCompat
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.compose.runtime.getValue
import androidx.compose.material3.Scaffold
import com.saferoam.app.core.ui.BottomNavBar
import com.saferoam.app.core.ui.AppContentWidth
import com.saferoam.app.core.datastore.SessionManager
import com.saferoam.app.core.navigation.Screen
import com.saferoam.app.feature.alerts.*
import com.saferoam.app.feature.auth.*
import com.saferoam.app.feature.checkin.*
import com.saferoam.app.feature.contacts.*
import com.saferoam.app.feature.evidence.*
import com.saferoam.app.feature.home.*
import com.saferoam.app.feature.journey.*
import com.saferoam.app.feature.splash.SplashScreen
import com.saferoam.app.feature.onboarding.OnboardingScreen
import com.saferoam.app.feature.onboarding.PermissionOnboardingScreen
import com.saferoam.app.feature.zones.*
import com.saferoam.app.feature.profile.*
import com.saferoam.app.feature.fakecall.*
import com.saferoam.app.theme.SafeRoamTheme
import com.saferoam.app.domain.repository.SessionRepository
import com.saferoam.app.core.hardware.SafetyHardwareManager
import dagger.hilt.android.AndroidEntryPoint
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import timber.log.Timber
import javax.inject.Inject

@AndroidEntryPoint
class MainActivity : ComponentActivity() {

    @Inject
    lateinit var sessionManager: SessionManager

    @Inject
    lateinit var sessionRepository: SessionRepository

    @Inject
    lateinit var safetyHardwareManager: SafetyHardwareManager

    private var navController: NavHostController? = null

    private var powerButtonPressCount = 0
    private var lastPowerButtonPressTime: Long = 0

    private val powerButtonReceiver = object : android.content.BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == Intent.ACTION_SCREEN_OFF || intent?.action == Intent.ACTION_SCREEN_ON) {
                val now = System.currentTimeMillis()
                if (now - lastPowerButtonPressTime < 3000) {
                    powerButtonPressCount++
                    if (powerButtonPressCount >= 5) {
                        powerButtonPressCount = 0
                        triggerSosFromHardware()
                    }
                } else {
                    powerButtonPressCount = 1
                }
                lastPowerButtonPressTime = now
            }
        }
    }

    private var volumeKeyPressCount = 0
    private var lastVolumeKeyPressTime: Long = 0

    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        if (keyCode == KeyEvent.KEYCODE_VOLUME_DOWN || keyCode == KeyEvent.KEYCODE_VOLUME_UP) {
            val now = System.currentTimeMillis()
            if (now - lastVolumeKeyPressTime < 2000) {
                volumeKeyPressCount++
                if (volumeKeyPressCount >= 3) {
                    volumeKeyPressCount = 0
                    triggerSosFromHardware()
                }
            } else {
                volumeKeyPressCount = 1
            }
            lastVolumeKeyPressTime = now
        }
        return super.onKeyDown(keyCode, event)
    }

    private fun notifyHardwareSosNotSent(reason: String, error: Throwable? = null) {
        if (error != null) {
            Timber.e(error, reason)
        } else {
            Timber.w(reason)
        }
        runOnUiThread {
            android.widget.Toast.makeText(
                this@MainActivity,
                "SOS was NOT sent. Opening 112 dialler.",
                android.widget.Toast.LENGTH_LONG
            ).show()
            startActivity(Intent(Intent.ACTION_DIAL, android.net.Uri.parse("tel:112")))
        }
    }

    private fun triggerSosFromHardware() {
        val activeTripId = sessionManager.activeTripId
        if (activeTripId != null) {
            lifecycleScope.launch {
                try {
                    safetyHardwareManager.startEmergencySignals(activeTripId)
                    val sosResult = sessionRepository.triggerSos(activeTripId, "Hardware button trigger SOS")
                    sosResult.onSuccess {
                        runOnUiThread {
                            navController?.navigate(Screen.SosDashboard.route)
                        }
                    }.onFailure { err ->
                        notifyHardwareSosNotSent("Failed to trigger hardware SOS", err)
                    }
                } catch (e: Exception) {
                    notifyHardwareSosNotSent("Failed to trigger hardware SOS", e)
                }
            }
        } else {
            lifecycleScope.launch {
                try {
                    val loc = if (ContextCompat.checkSelfPermission(
                            this@MainActivity,
                            Manifest.permission.ACCESS_FINE_LOCATION
                        ) == PackageManager.PERMISSION_GRANTED
                    ) {
                        val fusedLocationClient =
                            com.google.android.gms.location.LocationServices.getFusedLocationProviderClient(this@MainActivity)
                        runCatching { fusedLocationClient.lastLocation.await() }.getOrNull()
                    } else {
                        null
                    }

                    val sosMessage = if (loc == null) {
                        "Hardware button trigger SOS. Location unknown."
                    } else {
                        "Hardware button trigger SOS"
                    }

                    val result = sessionRepository.startSession(
                        originLat = loc?.latitude,
                        originLng = loc?.longitude,
                        originAddress = if (loc != null) "Current SOS location" else null,
                        destLat = loc?.latitude,
                        destLng = loc?.longitude,
                        destAddress = "Emergency SOS",
                        transportMode = "walk",
                        expectedDurationS = 1800
                    )
                    result.onSuccess { session ->
                        safetyHardwareManager.startEmergencySignals(session.sessionId)
                        val sosResult = sessionRepository.triggerSos(session.sessionId, sosMessage)
                        sosResult.onSuccess {
                            runOnUiThread {
                                navController?.navigate(Screen.SosDashboard.route)
                            }
                        }.onFailure { err ->
                            notifyHardwareSosNotSent("Failed to send SOS on emergency session", err)
                        }
                    }.onFailure { err ->
                        notifyHardwareSosNotSent("Failed to create emergency session via hardware buttons", err)
                    }
                } catch (e: Exception) {
                    notifyHardwareSosNotSent("Failed to create emergency session via hardware buttons", e)
                }
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            SafeRoamTheme {
                val controller = rememberNavController()
                this.navController = controller
                Surface(
                    modifier = Modifier.fillMaxSize(),
                    color = MaterialTheme.colorScheme.background
                ) {
                    AppNavigation(sessionManager, controller)
                }
            }
        }

        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_SCREEN_ON)
            addAction(Intent.ACTION_SCREEN_OFF)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(powerButtonReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            registerReceiver(powerButtonReceiver, filter)
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        try {
            unregisterReceiver(powerButtonReceiver)
        } catch (e: Exception) {
            // ignore
        }
    }
}

@Composable
fun AppNavigation(
    sessionManager: SessionManager,
    navController: NavHostController
) {
    val navBackStackEntry by navController.currentBackStackEntryAsState()
    val currentRoute = navBackStackEntry?.destination?.route

    val mainDestinations = setOf(
        Screen.Home.route,
        Screen.Contacts.route,
        Screen.SosDashboard.route,
        Screen.SafetyMap.route,
        Screen.Profile.route
    )

    Scaffold(
        modifier = Modifier.fillMaxSize(),
        containerColor = MaterialTheme.colorScheme.background,
        contentWindowInsets = WindowInsets(0, 0, 0, 0),
        bottomBar = {
            if (currentRoute in mainDestinations) {
                BottomNavBar(
                    currentRoute = currentRoute,
                    onNavigate = { screen ->
                        if (currentRoute != screen.route) {
                            navController.navigate(screen.route) {
                                popUpTo(Screen.Home.route) {
                                    saveState = true
                                }
                                launchSingleTop = true
                                restoreState = true
                            }
                        }
                    }
                )
            }
        }
    ) { innerPadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(MaterialTheme.colorScheme.background),
            contentAlignment = Alignment.TopCenter
        ) {
            NavHost(
                navController = navController,
                startDestination = Screen.Splash.route,
                modifier = Modifier
                    .fillMaxHeight()
                    .widthIn(max = AppContentWidth.Screen)
                    .fillMaxWidth()
                    .padding(innerPadding)
                    .consumeWindowInsets(innerPadding)
                    .windowInsetsPadding(WindowInsets.safeDrawing)
                    .imePadding()
            ) {
        composable(Screen.Splash.route) {
            val authViewModel = hiltViewModel<AuthViewModel>()
            SplashScreen(
                viewModel = authViewModel,
                onNavigateToOnboarding = {
                    navController.navigate(Screen.Onboarding.route) {
                        popUpTo(Screen.Splash.route) { inclusive = true }
                    }
                },
                onNavigateToLogin = {
                    navController.navigate(Screen.Login.route) {
                        popUpTo(Screen.Splash.route) { inclusive = true }
                    }
                },
                onNavigateToHome = {
                    navController.navigate(Screen.Home.route) {
                        popUpTo(Screen.Splash.route) { inclusive = true }
                    }
                }
            )
        }

        composable(Screen.Onboarding.route) {
            val authViewModel = hiltViewModel<AuthViewModel>()
            OnboardingScreen(
                viewModel = authViewModel,
                onNavigateToLogin = {
                    navController.navigate(Screen.PermissionOnboarding.route) {
                        popUpTo(Screen.Onboarding.route) { inclusive = true }
                    }
                }
            )
        }

        composable(Screen.PermissionOnboarding.route) {
            PermissionOnboardingScreen(
                sessionManager = sessionManager,
                onNavigateToLogin = {
                    navController.navigate(Screen.Login.route) {
                        popUpTo(Screen.PermissionOnboarding.route) { inclusive = true }
                    }
                }
            )
        }

        composable(Screen.Login.route) {
            val authViewModel = hiltViewModel<AuthViewModel>()
            LoginScreen(
                viewModel = authViewModel,
                onNavigateToHome = {
                    navController.navigate(Screen.Home.route) {
                        popUpTo(Screen.Login.route) { inclusive = true }
                    }
                },
                onNavigateToRegister = {
                    navController.navigate(Screen.Register.route)
                },
                onNavigateToForgotPassword = {
                    navController.navigate(Screen.ForgotPassword.route)
                }
            )
        }

        composable(Screen.Register.route) {
            val authViewModel = hiltViewModel<AuthViewModel>()
            RegisterScreen(
                viewModel = authViewModel,
                onNavigateToOtp = { phone ->
                    navController.navigate(Screen.Otp.createRoute(phone))
                },
                onNavigateToLogin = {
                    navController.popBackStack()
                }
            )
        }

        composable(
            route = Screen.Otp.route,
            arguments = listOf(navArgument("phone") { type = NavType.StringType })
        ) { backStackEntry ->
            val phone = backStackEntry.arguments?.getString("phone") ?: ""
            val authViewModel = hiltViewModel<AuthViewModel>()
            OtpScreen(
                viewModel = authViewModel,
                phone = phone,
                onNavigateToLogin = {
                    navController.navigate(Screen.Login.route) {
                        popUpTo(Screen.Register.route) { inclusive = true }
                    }
                }
            )
        }

        composable(Screen.ForgotPassword.route) {
            val authViewModel = hiltViewModel<AuthViewModel>()
            ForgotPasswordScreen(
                viewModel = authViewModel,
                onNavigateToLogin = {
                    navController.popBackStack()
                }
            )
        }

        composable(
            route = Screen.ResetPassword.route,
            arguments = listOf(navArgument("token") { type = NavType.StringType })
        ) { backStackEntry ->
            val token = backStackEntry.arguments?.getString("token") ?: ""
            val authViewModel = hiltViewModel<AuthViewModel>()
            ResetPasswordScreen(
                viewModel = authViewModel,
                token = token,
                onNavigateToLogin = {
                    navController.navigate(Screen.Login.route) {
                        popUpTo(Screen.ForgotPassword.route) { inclusive = true }
                    }
                }
            )
        }

        composable(Screen.Home.route) {
            val homeViewModel = hiltViewModel<HomeViewModel>()
            val userName = sessionManager.userName
            HomeScreen(
                viewModel = homeViewModel,
                userName = userName,
                onNavigateToStartJourney = {
                    val activeTripId = sessionManager.activeTripId
                    if (activeTripId != null) {
                        navController.navigate(Screen.ActiveJourney.createRoute(activeTripId))
                    } else {
                        navController.navigate(Screen.StartJourney.route)
                    }
                },
                onNavigateToContacts = { navController.navigate(Screen.Contacts.route) },
                onNavigateToCreateCheckin = { navController.navigate(Screen.CheckinList.route) },
                onNavigateToEvidenceJournal = { navController.navigate(Screen.EvidenceJournal.route) },
                onNavigateToSafetyMap = { navController.navigate(Screen.SafetyMap.route) },
                onNavigateToSos = { navController.navigate(Screen.SosDashboard.route) },
                onNavigateToFakeCall = { navController.navigate(Screen.FakeCallSetup.route) },
                onNavigateToProfile = { navController.navigate(Screen.Profile.route) },
                onNavigateToAlerts = { navController.navigate(Screen.AlertCenter.route) },
                onNavigateToSafeZones = { navController.navigate(Screen.SafeZones.route) },
                onNavigateToNearbyServices = { navController.navigate(Screen.NearbyServices.route) },
                onNavigateToAppSettings = { navController.navigate(Screen.AppSettings.route) },
                onLogout = {
                    sessionManager.clearSession()
                    navController.navigate(Screen.Login.route) {
                        popUpTo(Screen.Home.route) { inclusive = true }
                    }
                }
            )
        }

        composable(Screen.Contacts.route) { backStackEntry ->
            val contactsViewModel = hiltViewModel<ContactsViewModel>(backStackEntry)
            ContactListScreen(
                viewModel = contactsViewModel,
                onNavigateToAddContact = {
                    navController.navigate("add_contact")
                },
                onNavigateToContactDetails = { id ->
                    navController.navigate(Screen.ContactDetails.createRoute(id))
                },
                onNavigateToEscalationPriority = {
                    navController.navigate(Screen.EscalationPriority.route)
                },
                onNavigateBack = {
                    navController.popBackStack()
                }
            )
        }

        composable("add_contact") { backStackEntry ->
            val parentEntry = remember(backStackEntry) {
                try {
                    navController.getBackStackEntry(Screen.Contacts.route)
                } catch (e: Exception) {
                    backStackEntry
                }
            }
            val contactsViewModel = hiltViewModel<ContactsViewModel>(parentEntry)
            AddContactScreen(
                viewModel = contactsViewModel,
                onNavigateBack = {
                    navController.popBackStack()
                }
            )
        }

        composable(
            route = Screen.EditContact.route,
            arguments = listOf(navArgument("id") { type = NavType.StringType })
        ) { backStackEntry ->
            val parentEntry = remember(backStackEntry) {
                try {
                    navController.getBackStackEntry(Screen.Contacts.route)
                } catch (e: Exception) {
                    backStackEntry
                }
            }
            val contactsViewModel = hiltViewModel<ContactsViewModel>(parentEntry)
            val id = backStackEntry.arguments?.getString("id") ?: ""
            EditContactScreen(
                viewModel = contactsViewModel,
                contactId = id,
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(
            route = Screen.ContactDetails.route,
            arguments = listOf(navArgument("id") { type = NavType.StringType })
        ) { backStackEntry ->
            val parentEntry = remember(backStackEntry) {
                try {
                    navController.getBackStackEntry(Screen.Contacts.route)
                } catch (e: Exception) {
                    backStackEntry
                }
            }
            val contactsViewModel = hiltViewModel<ContactsViewModel>(parentEntry)
            val id = backStackEntry.arguments?.getString("id") ?: ""
            ContactDetailsScreen(
                viewModel = contactsViewModel,
                contactId = id,
                onNavigateToEditContact = { contactId ->
                    navController.navigate(Screen.EditContact.createRoute(contactId))
                },
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(Screen.EscalationPriority.route) { backStackEntry ->
            val parentEntry = remember(backStackEntry) {
                try {
                    navController.getBackStackEntry(Screen.Contacts.route)
                } catch (e: Exception) {
                    backStackEntry
                }
            }
            val contactsViewModel = hiltViewModel<ContactsViewModel>(parentEntry)
            EscalationPriorityScreen(
                viewModel = contactsViewModel,
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(Screen.StartJourney.route) {
            val journeyViewModel = hiltViewModel<JourneyViewModel>()
            StartJourneyScreen(
                viewModel = journeyViewModel,
                onBackClick = { navController.popBackStack() },
                onNavigateToActiveJourney = { sessionId ->
                    navController.navigate(Screen.ActiveJourney.createRoute(sessionId)) {
                        popUpTo(Screen.StartJourney.route) { inclusive = true }
                    }
                }
            )
        }

        composable(
            route = Screen.ActiveJourney.route,
            arguments = listOf(navArgument("id") { type = NavType.StringType })
        ) { backStackEntry ->
            val sessionId = backStackEntry.arguments?.getString("id") ?: ""
            val journeyViewModel = hiltViewModel<JourneyViewModel>()
            ActiveJourneyScreen(
                viewModel = journeyViewModel,
                sessionId = sessionId,
                onNavigateToShareJourney = { id ->
                    navController.navigate(Screen.ShareJourney.createRoute(id))
                },
                onNavigateBack = {
                    navController.navigate(Screen.Home.route) {
                        popUpTo(Screen.Home.route) { inclusive = true }
                    }
                }
            )
        }

        composable(Screen.SosDashboard.route) {
            val journeyViewModel = hiltViewModel<JourneyViewModel>()
            val activeId = sessionManager.activeTripId
            SosDashboardScreen(
                viewModel = journeyViewModel,
                sessionId = activeId,
                onNavigateBack = {
                    navController.popBackStack()
                }
            )
        }

        composable(
            route = Screen.JourneyRoutePreview.route,
            arguments = listOf(
                navArgument("originAddress") { type = NavType.StringType },
                navArgument("destAddress") { type = NavType.StringType },
                navArgument("transportMode") { type = NavType.StringType },
                navArgument("originLat") { type = NavType.StringType },
                navArgument("originLng") { type = NavType.StringType },
                navArgument("destLat") { type = NavType.StringType },
                navArgument("destLng") { type = NavType.StringType }
            )
        ) { backStackEntry ->
            val viewModel = hiltViewModel<JourneyViewModel>()
            val originAddress = backStackEntry.arguments?.getString("originAddress") ?: "Current Location"
            val destAddress = backStackEntry.arguments?.getString("destAddress") ?: "Destination"
            val transportMode = backStackEntry.arguments?.getString("transportMode") ?: "walking"
            val originLat = backStackEntry.arguments?.getString("originLat")?.toDoubleOrNull()
            val originLng = backStackEntry.arguments?.getString("originLng")?.toDoubleOrNull()
            val destLat = backStackEntry.arguments?.getString("destLat")?.toDoubleOrNull()
            val destLng = backStackEntry.arguments?.getString("destLng")?.toDoubleOrNull()
            if (originLat == null || originLng == null || destLat == null || destLng == null) {
                androidx.compose.foundation.layout.Box(
                    modifier = androidx.compose.ui.Modifier.fillMaxSize(),
                    contentAlignment = androidx.compose.ui.Alignment.Center
                ) {
                    androidx.compose.material3.Text("Journey coordinates are invalid. Return and select the route again.")
                }
                return@composable
            }

            androidx.compose.runtime.LaunchedEffect(originLat, originLng, destLat, destLng) {
                viewModel.fetchRouteDetails(originLat, originLng, destLat, destLng)
            }

            val routeGeo by viewModel.routeGeometry.collectAsState()
            val polylinePoints = listOf(
                com.google.android.gms.maps.model.LatLng(originLat, originLng),
                com.google.android.gms.maps.model.LatLng(destLat, destLng),
            )
            val uiState = com.saferoam.app.feature.journey.RoutePreviewUiState(
                originName = originAddress,
                destinationName = destAddress,
                originLocation = com.google.android.gms.maps.model.LatLng(originLat, originLng),
                destinationLocation = com.google.android.gms.maps.model.LatLng(destLat, destLng),
                polylinePoints = polylinePoints,
                estimatedTime = routeGeo?.expectedDurationS?.let { "${it / 60} min" } ?: "Calculating…",
                distance = routeGeo?.distanceMeters?.let { "${String.format(java.util.Locale.US, "%.1f", it / 1000.0)} km" } ?: "Calculating…"
            )

            JourneyRoutePreviewScreen(
                uiState = uiState,
                onBackClick = { navController.popBackStack() },
                onCloseClick = { navController.popBackStack() },
                onStartTravelClick = {
                    viewModel.startJourney(
                        originLat = originLat,
                        originLng = originLng,
                        originAddress = originAddress,
                        destLat = destLat,
                        destLng = destLng,
                        destAddress = destAddress,
                        transportMode = transportMode
                    ) { sessionId ->
                        navController.navigate(Screen.ActiveJourney.createRoute(sessionId)) {
                            popUpTo(Screen.Home.route)
                        }
                    }
                },
                onEditRouteClick = { navController.popBackStack() }
            )
        }

        composable(
            route = Screen.ShareJourney.route,
            arguments = listOf(navArgument("id") { type = NavType.StringType })
        ) { backStackEntry ->
            val id = backStackEntry.arguments?.getString("id") ?: ""
            ShareJourneyScreen(
                sessionId = id,
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(
            route = Screen.JourneyCompleted.route,
            arguments = listOf(navArgument("id") { type = NavType.StringType })
        ) { backStackEntry ->
            val id = backStackEntry.arguments?.getString("id") ?: ""
            val viewModel = hiltViewModel<JourneyViewModel>()
            androidx.compose.runtime.LaunchedEffect(id) {
                if (id.isNotBlank()) {
                    viewModel.loadSessionSummary(id)
                }
            }
            val summary by viewModel.sessionSummary.collectAsState()
            val context = androidx.compose.ui.platform.LocalContext.current

            val uiState = com.saferoam.app.feature.journey.JourneyCompletedUiState(
                origin = summary?.originAddress ?: "",
                destination = summary?.destAddress ?: "",
                duration = if (summary != null) "${summary!!.durationS / 60} mins" else "",
                distance = if (summary?.distanceMeters != null) "${String.format(java.util.Locale.US, "%.1f", summary!!.distanceMeters!! / 1000.0)} km" else "",
                anomaliesResolvedCount = if (summary?.hasAnomaly == true) 1 else 0
            )

            JourneyCompletedScreen(
                uiState = uiState,
                onBackClick = { navController.popBackStack() },
                onShareClick = {
                    summary?.shareToken?.let { token ->
                        val shareIntent = android.content.Intent(android.content.Intent.ACTION_SEND).apply {
                            type = "text/plain"
                            putExtra(android.content.Intent.EXTRA_TEXT, "I arrived safely! Track link: ${BuildConfig.BASE_URL.trimEnd('/')}/api/v1/sessions/track/$token")
                        }
                        context.startActivity(android.content.Intent.createChooser(shareIntent, "Share Journey"))
                    }
                },
                onViewHistoryClick = {
                    navController.navigate(Screen.JourneyHistory.route)
                },
                onDoneClick = {
                    navController.navigate(Screen.Home.route) {
                        popUpTo(Screen.Home.route) { inclusive = true }
                    }
                }
            )
        }

        composable(
            route = Screen.JourneyCompletedTrusted.route,
            arguments = listOf(navArgument("userName") { type = NavType.StringType })
        ) { backStackEntry ->
            val userName = backStackEntry.arguments?.getString("userName") ?: "Your Friend"
            JourneyCompletedTrustedScreen(
                userName = userName,
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(
            route = Screen.JourneyDetails.route,
            arguments = listOf(navArgument("id") { type = NavType.StringType })
        ) { backStackEntry ->
            val id = backStackEntry.arguments?.getString("id") ?: ""
            val viewModel = hiltViewModel<JourneyViewModel>()
            androidx.compose.runtime.LaunchedEffect(id) {
                if (id.isNotBlank()) {
                    viewModel.loadJourneyDetails(id)
                }
            }
            val details by viewModel.currentSessionDetails.collectAsState()
            val context = androidx.compose.ui.platform.LocalContext.current

            val routePolyline = details?.route?.routePolyline ?: ""
            val uiState = com.saferoam.app.feature.journey.JourneyDetailsUiState(
                startLocation = details?.route?.originAddress ?: "Origin",
                endLocation = details?.route?.destAddress ?: "Destination",
                distance = if (details?.route?.distanceMeters != null) "${String.format(java.util.Locale.US, "%.1f", details!!.route!!.distanceMeters!! / 1000.0)} km" else "N/A",
                duration = details?.startedAt ?: "",
                startTime = details?.startedAt ?: "",
                endTime = details?.endedAt ?: "Ongoing"
            )

            JourneyDetailsScreen(
                uiState = uiState,
                onBackClick = { navController.popBackStack() },
                onShareClick = {
                    details?.shareToken?.let { token ->
                        val shareIntent = android.content.Intent(android.content.Intent.ACTION_SEND).apply {
                            type = "text/plain"
                            putExtra(android.content.Intent.EXTRA_TEXT, "Track my journey: ${BuildConfig.BASE_URL.trimEnd('/')}/api/v1/sessions/track/$token")
                        }
                        context.startActivity(android.content.Intent.createChooser(shareIntent, "Share Journey"))
                    }
                },
                onMoreOptionsClick = {},
                onExportPdfClick = {},
                onDeleteJourneyClick = {
                    viewModel.deleteSession(id) {
                        navController.navigate(Screen.JourneyHistory.route) {
                            popUpTo(Screen.JourneyHistory.route) { inclusive = true }
                        }
                    }
                }
            )
        }

        composable(Screen.JourneyHistory.route) {
            val viewModel = hiltViewModel<JourneyViewModel>()
            androidx.compose.runtime.LaunchedEffect(Unit) {
                viewModel.loadJourneyHistory()
            }
            val historyList by viewModel.sessionHistory.collectAsState()
            val isHistoryLoading by viewModel.isHistoryLoading.collectAsState()

            var searchQuery by androidx.compose.runtime.remember { androidx.compose.runtime.mutableStateOf("") }
            var selectedFilter by androidx.compose.runtime.remember { androidx.compose.runtime.mutableStateOf("All Journeys") }

            val filteredList = historyList.filter { item ->
                val matchesSearch = searchQuery.isBlank() ||
                        (item.originAddress?.contains(searchQuery, ignoreCase = true) == true) ||
                        (item.destAddress?.contains(searchQuery, ignoreCase = true) == true)
                val matchesFilter = when (selectedFilter) {
                    "Escalated" -> item.hasAlert
                    "Completed" -> item.status.lowercase() == "completed"
                    else -> true
                }
                matchesSearch && matchesFilter
            }.map { item ->
                com.saferoam.app.feature.journey.JourneyHistoryItem(
                    id = item.id,
                    date = item.startedAt.take(10),
                    status = if (item.hasAlert) com.saferoam.app.feature.journey.JourneyStatus.ESCALATED else com.saferoam.app.feature.journey.JourneyStatus.COMPLETED,
                    title = item.destAddress ?: "Completed Trip",
                    subtitle = item.originAddress,
                    duration = item.startedAt,
                    distance = "${item.pingCount} pings"
                )
            }

            val uiState = com.saferoam.app.feature.journey.JourneyHistoryUiState(
                searchQuery = searchQuery,
                selectedFilter = selectedFilter,
                filters = listOf("All Journeys", "Completed", "Escalated"),
                journeys = filteredList
            )

            JourneyHistoryScreen(
                uiState = uiState,
                onBackClick = { navController.popBackStack() },
                onFilterIconClick = {},
                onSearchQueryChange = { searchQuery = it },
                onFilterSelected = { selectedFilter = it },
                onJourneyClick = { id ->
                    navController.navigate(Screen.JourneyDetails.createRoute(id))
                },
                onLoadOlderClick = { viewModel.loadJourneyHistory() }
            )
        }

        composable(
            route = Screen.JourneyAlertWarning.route,
            arguments = listOf(navArgument("id") { type = NavType.StringType })
        ) { backStackEntry ->
            val id = backStackEntry.arguments?.getString("id") ?: ""
            val viewModel = hiltViewModel<JourneyViewModel>()
            var selectedSnooze by androidx.compose.runtime.remember { androidx.compose.runtime.mutableStateOf<com.saferoam.app.feature.journey.SnoozeOption?>(null) }

            val uiState = com.saferoam.app.feature.journey.JourneyAlertUiState(
                selectedSnoozeOption = selectedSnooze
            )

            JourneyAlertWarningScreen(
                uiState = uiState,
                onSnoozeOptionSelected = { option ->
                    selectedSnooze = option
                    val mins = when(option) {
                        com.saferoam.app.feature.journey.SnoozeOption.MINUTES_15 -> 15
                        com.saferoam.app.feature.journey.SnoozeOption.MINUTES_30 -> 30
                        com.saferoam.app.feature.journey.SnoozeOption.HOUR_1 -> 60
                    }
                    viewModel.snoozeJourney(id, mins)
                    navController.popBackStack()
                },
                onDismissAlertClick = { navController.popBackStack() },
                onEditDestinationClick = {},
                onBottomSheetDismiss = { navController.popBackStack() }
            )
        }

        composable(
            route = Screen.SosConfirmation.route,
            arguments = listOf(navArgument("id") { type = NavType.StringType })
        ) { backStackEntry ->
            val id = backStackEntry.arguments?.getString("id") ?: ""
            val journeyViewModel = hiltViewModel<JourneyViewModel>()
            SosConfirmationScreen(
                viewModel = journeyViewModel,
                sessionId = id,
                onNavigateToSosDashboard = { sessionId ->
                    navController.navigate(Screen.SosDashboard.route) {
                        popUpTo(Screen.SosConfirmation.route) { inclusive = true }
                    }
                },
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(
            route = Screen.ActiveEmergency.route,
            arguments = listOf(navArgument("id") { type = NavType.StringType })
        ) { backStackEntry ->
            val id = backStackEntry.arguments?.getString("id") ?: ""
            val journeyViewModel = hiltViewModel<JourneyViewModel>()
            ActiveEmergencyScreen(
                viewModel = journeyViewModel,
                sessionId = id,
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(
            route = Screen.EmergencyAlert.route,
            arguments = listOf(navArgument("id") { type = NavType.StringType })
        ) { backStackEntry ->
            val id = backStackEntry.arguments?.getString("id") ?: ""
            val journeyViewModel = hiltViewModel<JourneyViewModel>()
            EmergencyAlertScreen(
                viewModel = journeyViewModel,
                sessionId = id,
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(Screen.CreateCheckin.route) {
            val checkinViewModel = hiltViewModel<CheckinViewModel>()
            val contactsViewModel = hiltViewModel<ContactsViewModel>()
            CreateCheckinScreen(
                viewModel = checkinViewModel,
                contactsViewModel = contactsViewModel,
                onNavigateToAddContact = {
                    navController.navigate("add_contact")
                },
                onNavigateBack = {
                    navController.popBackStack()
                }
            )
        }

        composable(Screen.CheckinList.route) {
            val checkinViewModel = hiltViewModel<CheckinViewModel>()
            val contactsViewModel = hiltViewModel<ContactsViewModel>()
            CheckinListScreen(
                viewModel = checkinViewModel,
                contactsViewModel = contactsViewModel,
                onNavigateToCreateCheckin = {
                    navController.navigate(Screen.CreateCheckin.route)
                },
                onNavigateToDetails = { checkin ->
                    checkinViewModel.selectCheckin(checkin)
                    navController.navigate(Screen.CheckinDetails.route)
                },
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(Screen.CheckinDetails.route) {
            val checkinViewModel = hiltViewModel<CheckinViewModel>()
            val contactsViewModel = hiltViewModel<ContactsViewModel>()
            CheckinDetailsScreen(
                viewModel = checkinViewModel,
                contactsViewModel = contactsViewModel,
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(
            route = Screen.MissedCheckinAlert.route,
            arguments = listOf(navArgument("id") { type = NavType.StringType })
        ) { backStackEntry ->
            val id = backStackEntry.arguments?.getString("id") ?: ""
            val checkinViewModel = hiltViewModel<CheckinViewModel>()
            MissedCheckinAlertScreen(
                viewModel = checkinViewModel,
                checkinId = id,
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(Screen.EvidenceJournal.route) {
            val evidenceViewModel = hiltViewModel<EvidenceViewModel>()
            EvidenceJournalScreen(
                viewModel = evidenceViewModel,
                onNavigateBack = {
                    navController.popBackStack()
                }
            )
        }

        composable(Screen.SafetyMap.route) {
            val zonesViewModel = hiltViewModel<ZonesViewModel>()
            SafetyMapScreen(
                viewModel = zonesViewModel,
                onNavigateBack = {
                    navController.popBackStack()
                }
            )
        }

        composable(
            route = Screen.ReportIncident.route,
            arguments = listOf(
                navArgument("lat") { type = NavType.StringType },
                navArgument("lng") { type = NavType.StringType }
            )
        ) { backStackEntry ->
            val lat = backStackEntry.arguments?.getString("lat")?.toDoubleOrNull()
            val lng = backStackEntry.arguments?.getString("lng")?.toDoubleOrNull()
            if (lat == null || lng == null) {
                androidx.compose.foundation.layout.Box(
                    modifier = androidx.compose.ui.Modifier.fillMaxSize(),
                    contentAlignment = androidx.compose.ui.Alignment.Center
                ) {
                    androidx.compose.material3.Text("Incident coordinates are invalid. Return to the safety map and try again.")
                }
                return@composable
            }
            val zonesViewModel = hiltViewModel<ZonesViewModel>()
            ReportIncidentScreen(
                viewModel = zonesViewModel,
                lat = lat,
                lng = lng,
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(
            route = Screen.ReportDetails.route,
            arguments = listOf(navArgument("id") { type = NavType.StringType })
        ) { backStackEntry ->
            val id = backStackEntry.arguments?.getString("id") ?: ""
            val zonesViewModel = hiltViewModel<ZonesViewModel>()
            IncidentDetailsScreen(
                viewModel = zonesViewModel,
                zoneId = id,
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(Screen.FakeCallSetup.route) {
            FakeCallSetupScreen(
                onTriggerFakeCall = { name, delay ->
                    navController.navigate(Screen.IncomingFakeCall.createRoute(name)) {
                        popUpTo(Screen.FakeCallSetup.route) { inclusive = true }
                    }
                },
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(
            route = Screen.IncomingFakeCall.route,
            arguments = listOf(navArgument("callerName") { type = NavType.StringType })
        ) { backStackEntry ->
            val name = backStackEntry.arguments?.getString("callerName") ?: "Mom"
            IncomingFakeCallScreen(
                callerName = name,
                onNavigateBack = { navController.popBackStack() }
            )
        }

        // Profile & Settings composables
        composable(Screen.Profile.route) {
            val profileViewModel = hiltViewModel<ProfileViewModel>()
            ProfileScreen(
                viewModel = profileViewModel,
                onNavigateToPersonalInfo = { navController.navigate(Screen.PersonalInformation.route) },
                onNavigateToSecurity = { navController.navigate(Screen.SecuritySettings.route) },
                onNavigateToAppPermissions = { navController.navigate(Screen.AppPermissions.route) },
                onNavigateToNotifications = { navController.navigate(Screen.NotificationSettings.route) },
                onNavigateToPrivacyPolicy = { navController.navigate(Screen.PrivacyPolicy.route) },
                onNavigateToTermsOfService = { navController.navigate(Screen.TermsOfService.route) },
                onNavigateToPrivacySettings = { navController.navigate(Screen.PrivacySettings.route) },
                onNavigateToHelpSupport = { navController.navigate(Screen.HelpSupport.route) },
                onNavigateToAbout = { navController.navigate(Screen.About.route) },
                onLogout = {
                    navController.navigate(Screen.Login.route) {
                        popUpTo(0) { inclusive = true }
                    }
                },
                onDeleteAccount = {
                    navController.navigate(Screen.Login.route) {
                        popUpTo(0) { inclusive = true }
                    }
                }
            )
        }

        composable(Screen.AppPermissions.route) {
            AppPermissionsScreen(
                sessionManager = sessionManager,
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(Screen.PrivacyPolicy.route) {
            PrivacyPolicyScreen(
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(Screen.TermsOfService.route) {
            TermsOfServiceScreen(
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(Screen.AppSettings.route) {
            com.saferoam.app.feature.settings.AppSettingsScreen(
                sessionManager = sessionManager,
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(Screen.SecuritySettings.route) {
            val profileViewModel = hiltViewModel<ProfileViewModel>()
            SecuritySettingsScreen(
                viewModel = profileViewModel,
                onNavigateToDuressSetup = { navController.navigate(Screen.DuressPasswordSetup.route) },
                onNavigateToChangePassword = { navController.navigate(Screen.ChangePassword.route) },
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(Screen.ChangePassword.route) {
            val profileViewModel = hiltViewModel<ProfileViewModel>()
            ChangePasswordScreen(
                viewModel = profileViewModel,
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(Screen.PrivacySettings.route) {
            val profileViewModel = hiltViewModel<ProfileViewModel>()
            PrivacySettingsScreen(
                viewModel = profileViewModel,
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(Screen.NotificationSettings.route) {
            val profileViewModel = hiltViewModel<ProfileViewModel>()
            NotificationSettingsScreen(
                viewModel = profileViewModel,
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(Screen.HelpSupport.route) {
            HelpSupportScreen(
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(Screen.About.route) {
            val profileViewModel = hiltViewModel<ProfileViewModel>()
            AboutScreen(
                viewModel = profileViewModel,
                onNavigateToPrivacyPolicy = { navController.navigate(Screen.PrivacyPolicy.route) },
                onNavigateToTermsOfService = { navController.navigate(Screen.TermsOfService.route) },
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(Screen.PersonalInformation.route) {
            val profileViewModel = hiltViewModel<ProfileViewModel>()
            PersonalInformationScreen(
                viewModel = profileViewModel,
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(Screen.DuressPasswordSetup.route) {
            val profileViewModel = hiltViewModel<ProfileViewModel>()
            DuressPasswordSetupScreen(
                viewModel = profileViewModel,
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(Screen.AlertCenter.route) {
            val alertViewModel = hiltViewModel<AlertViewModel>()
            AlertCenterScreen(
                viewModel = alertViewModel,
                onNavigateToDetails = { id ->
                    navController.navigate(Screen.AlertDetails.createRoute(id))
                },
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(
            route = Screen.AlertDetails.route,
            arguments = listOf(navArgument("id") { type = NavType.StringType })
        ) { backStackEntry ->
            val id = backStackEntry.arguments?.getString("id") ?: ""
            val alertViewModel = hiltViewModel<AlertViewModel>()
            AlertDetailsScreen(
                viewModel = alertViewModel,
                alertId = id,
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(
            route = Screen.EmergencyAlertTrusted.route,
            arguments = listOf(navArgument("id") { type = NavType.StringType })
        ) { backStackEntry ->
            val id = backStackEntry.arguments?.getString("id") ?: ""
            val alertViewModel = hiltViewModel<AlertViewModel>()
            EmergencyAlertTrustedScreen(
                viewModel = alertViewModel,
                alertId = id,
                onNavigateToLiveTracking = { sessionId ->
                    navController.navigate(Screen.LiveTrackingTrusted.createRoute(sessionId))
                },
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(
            route = Screen.LiveTrackingTrusted.route,
            arguments = listOf(navArgument("token") { type = NavType.StringType })
        ) { backStackEntry ->
            val token = backStackEntry.arguments?.getString("token") ?: ""
            val alertViewModel = hiltViewModel<AlertViewModel>()
            LiveTrackingTrustedScreen(
                viewModel = alertViewModel,
                token = token,
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(Screen.PublicTrackingLink.route) {
            PublicTrackingLinkScreen(
                onTrackToken = { token ->
                    navController.navigate(Screen.LiveTrackingTrusted.createRoute(token))
                },
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(Screen.SafeZones.route) {
            val zonesViewModel = hiltViewModel<com.saferoam.app.feature.zones.ZonesViewModel>()
            com.saferoam.app.feature.zones.SafeZonesScreen(
                viewModel = zonesViewModel,
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(Screen.NearbyServices.route) {
            val journeyViewModel = hiltViewModel<com.saferoam.app.feature.journey.JourneyViewModel>()
            com.saferoam.app.feature.services.NearbyServicesScreen(
                journeyViewModel = journeyViewModel,
                onNavigateBack = { navController.popBackStack() }
            )
        }

        composable(Screen.AppSettings.route) {
            com.saferoam.app.feature.settings.AppSettingsScreen(
                sessionManager = sessionManager,
                onNavigateBack = { navController.popBackStack() }
            )
        }
    }
    }
    }
}
