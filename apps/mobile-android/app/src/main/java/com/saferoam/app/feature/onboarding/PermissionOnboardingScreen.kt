package com.saferoam.app.feature.onboarding

import com.saferoam.app.core.ui.AppLayout

import android.widget.Toast
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import androidx.hilt.navigation.compose.hiltViewModel
import com.saferoam.app.core.datastore.SessionManager
import com.saferoam.app.core.permission.*
import com.saferoam.app.core.ui.PrimaryButton
import com.saferoam.app.theme.*

@Composable
fun PermissionOnboardingScreen(
    permissionViewModel: PermissionViewModel = hiltViewModel(),
    sessionManager: SessionManager,
    onNavigateToLogin: () -> Unit
) {
    val context = LocalContext.current
    val activity = context.findActivity()
    val permissionStates by permissionViewModel.permissionStates.collectAsState()

    var showSummaryDialog by remember { mutableStateOf(false) }
    var requestingIndex by remember { mutableStateOf(-1) }

    DisposableEffect(activity) {
        permissionViewModel.refreshAllStates(activity)
        onDispose {}
    }

    // Biometric hardware check
    val biometricAvailable = remember {
        val bm = BiometricManager.from(context)
        val res = bm.canAuthenticate(
            BiometricManager.Authenticators.BIOMETRIC_STRONG or
            BiometricManager.Authenticators.DEVICE_CREDENTIAL
        )
        res == BiometricManager.BIOMETRIC_SUCCESS
    }

    val permissionsToRequest = remember {
        listOf(
            AppPermission.Location,
            AppPermission.Contacts,
            AppPermission.Notifications,
            AppPermission.SMS,
            AppPermission.Phone,
            AppPermission.Camera,
            AppPermission.Microphone
        )
    }

    // Sequential flow trigger
    LaunchedEffect(requestingIndex) {
        if (requestingIndex in permissionsToRequest.indices) {
            val permission = permissionsToRequest[requestingIndex]
            val state = permissionStates[permission.id]
            if (state?.isGranted == true) {
                requestingIndex++
            } else {
                permissionViewModel.checkAndRequestPermission(permission, activity, bypassRationale = true) { _ ->
                    requestingIndex++
                }
            }
        } else if (requestingIndex == permissionsToRequest.size) {
            showSummaryDialog = true
            requestingIndex = -1
        }
    }

    // Biometric state tracking
    var biometricEnabled by remember { mutableStateOf(sessionManager.duressEnabled) }

    val locationGranted = permissionStates[AppPermission.Location.id]?.isGranted == true
    val contactsGranted = permissionStates[AppPermission.Contacts.id]?.isGranted == true
    val notificationsGranted = permissionStates[AppPermission.Notifications.id]?.isGranted == true
    val smsGranted = permissionStates[AppPermission.SMS.id]?.isGranted == true
    val phoneGranted = permissionStates[AppPermission.Phone.id]?.isGranted == true
    val cameraGranted = permissionStates[AppPermission.Camera.id]?.isGranted == true
    val microphoneGranted = permissionStates[AppPermission.Microphone.id]?.isGranted == true

    val allConfigured = locationGranted && contactsGranted && notificationsGranted &&
        smsGranted && phoneGranted && cameraGranted && microphoneGranted &&
        (!biometricAvailable || biometricEnabled)

    fun launchBiometricPrompt() {
        val fragmentActivity = context.findActivity() as? FragmentActivity
        if (fragmentActivity == null) {
            Toast.makeText(context, "Cannot launch biometric prompt on this device.", Toast.LENGTH_SHORT).show()
            return
        }
        val executor = ContextCompat.getMainExecutor(context)
        val callback = object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                super.onAuthenticationSucceeded(result)
                sessionManager.duressEnabled = true
                biometricEnabled = true
                permissionViewModel.refreshAllStates(activity)
                Toast.makeText(context, "Biometric security enabled!", Toast.LENGTH_SHORT).show()
            }
            override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                super.onAuthenticationError(errorCode, errString)
                if (errorCode != BiometricPrompt.ERROR_USER_CANCELED &&
                    errorCode != BiometricPrompt.ERROR_NEGATIVE_BUTTON) {
                    Toast.makeText(context, "Biometric error: $errString", Toast.LENGTH_SHORT).show()
                }
            }
            override fun onAuthenticationFailed() {
                super.onAuthenticationFailed()
                Toast.makeText(context, "Biometric authentication failed. Try again.", Toast.LENGTH_SHORT).show()
            }
        }

        val prompt = BiometricPrompt(fragmentActivity, executor, callback)
        val promptInfo = BiometricPrompt.PromptInfo.Builder()
            .setTitle("Enable Biometric Security")
            .setSubtitle("Authenticate to enable biometric lock for SafeRoam")
            .setDescription("Your fingerprint or face will protect sensitive features.")
            .setAllowedAuthenticators(
                BiometricManager.Authenticators.BIOMETRIC_STRONG or
                BiometricManager.Authenticators.DEVICE_CREDENTIAL
            )
            .build()

        prompt.authenticate(promptInfo)
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Background)
            .padding(24.dp)
            ,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Spacer(modifier = Modifier.height(16.dp))

        Text(
            text = "Configure Security Access",
            style = MaterialTheme.typography.headlineLarge.copy(
                fontWeight = FontWeight.Bold,
                color = Color.White,
                fontSize = 24.sp
            ),
            textAlign = TextAlign.Center
        )

        Spacer(modifier = Modifier.height(8.dp))

        Text(
            text = "To guarantee real-time monitoring and active circle protection, SafeRoam requires the following security permissions configured.",
            style = MaterialTheme.typography.bodyMedium.copy(
                color = TextPrimary.copy(alpha = 0.7f),
                fontSize = 12.5.sp,
                lineHeight = 18.sp
            ),
            textAlign = TextAlign.Center,
            modifier = Modifier.padding(horizontal = 8.dp)
        )

        Spacer(modifier = Modifier.height(20.dp))

        // Main permissions list card (scrollable)
        Card(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f)
                .border(1.dp, Border, RoundedCornerShape(16.dp)),
            colors = CardDefaults.cardColors(containerColor = CardBg),
            shape = RoundedCornerShape(16.dp)
        ) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp)
            ) {
                // 1. Location
                PermissionSetupItem(
                    icon = Icons.Default.LocationOn,
                    title = "Location Tracking",
                    description = "Required to monitor your active routes and detect safety anomalies.",
                    isGranted = locationGranted,
                    statusText = if (locationGranted) "AUTHORIZED" else "REQUIRED",
                    onAction = {
                        permissionViewModel.checkAndRequestPermission(AppPermission.Location, activity, bypassRationale = true) { }
                    },
                    onInfoClick = {
                        permissionViewModel.showRationaleDialog(AppPermission.Location)
                    }
                )

                HorizontalDivider(color = Border)

                // 2. Contacts
                PermissionSetupItem(
                    icon = Icons.Default.Contacts,
                    title = "Contacts Integration",
                    description = "Quickly search and import trusted guardians from your directory.",
                    isGranted = contactsGranted,
                    statusText = if (contactsGranted) "AUTHORIZED" else "REQUIRED",
                    onAction = {
                        permissionViewModel.checkAndRequestPermission(AppPermission.Contacts, activity, bypassRationale = true) { }
                    },
                    onInfoClick = {
                        permissionViewModel.showRationaleDialog(AppPermission.Contacts)
                    }
                )

                HorizontalDivider(color = Border)

                // 3. Notifications
                PermissionSetupItem(
                    icon = Icons.Default.NotificationsActive,
                    title = "Push Notifications",
                    description = "Urgent tracking pings, boundary alerts, and countdown reminders.",
                    isGranted = notificationsGranted,
                    statusText = if (notificationsGranted) "AUTHORIZED" else "REQUIRED",
                    onAction = {
                        permissionViewModel.checkAndRequestPermission(AppPermission.Notifications, activity, bypassRationale = true) { }
                    },
                    onInfoClick = {
                        permissionViewModel.showRationaleDialog(AppPermission.Notifications)
                    }
                )

                HorizontalDivider(color = Border)

                // 4. SMS
                PermissionSetupItem(
                    icon = Icons.Default.Comment,
                    title = "SMS Backup Alerts",
                    description = "Enables emergency coordinates sending even when network data is offline.",
                    isGranted = smsGranted,
                    statusText = if (smsGranted) "AUTHORIZED" else "REQUIRED",
                    onAction = {
                        permissionViewModel.checkAndRequestPermission(AppPermission.SMS, activity, bypassRationale = true) { }
                    },
                    onInfoClick = {
                        permissionViewModel.showRationaleDialog(AppPermission.SMS)
                    }
                )

                HorizontalDivider(color = Border)

                // 5. Phone
                PermissionSetupItem(
                    icon = Icons.Default.Phone,
                    title = "Emergency Dialing",
                    description = "Allows calling responders directly and triggers reassuring simulated calls.",
                    isGranted = phoneGranted,
                    statusText = if (phoneGranted) "AUTHORIZED" else "REQUIRED",
                    onAction = {
                        permissionViewModel.checkAndRequestPermission(AppPermission.Phone, activity, bypassRationale = true) { }
                    },
                    onInfoClick = {
                        permissionViewModel.showRationaleDialog(AppPermission.Phone)
                    }
                )

                HorizontalDivider(color = Border)

                // 6. Camera
                PermissionSetupItem(
                    icon = Icons.Default.CameraAlt,
                    title = "Camera Access",
                    description = "Used to snap profile verification photos and upload safety logs.",
                    isGranted = cameraGranted,
                    statusText = if (cameraGranted) "AUTHORIZED" else "REQUIRED",
                    onAction = {
                        permissionViewModel.checkAndRequestPermission(AppPermission.Camera, activity, bypassRationale = true) { }
                    },
                    onInfoClick = {
                        permissionViewModel.showRationaleDialog(AppPermission.Camera)
                    }
                )

                HorizontalDivider(color = Border)

                // 7. Microphone
                PermissionSetupItem(
                    icon = Icons.Default.Mic,
                    title = "Microphone Access",
                    description = "Required to capture audio statements inside your secure Evidence Journal.",
                    isGranted = microphoneGranted,
                    statusText = if (microphoneGranted) "AUTHORIZED" else "REQUIRED",
                    onAction = {
                        permissionViewModel.checkAndRequestPermission(AppPermission.Microphone, activity, bypassRationale = true) { }
                    },
                    onInfoClick = {
                        permissionViewModel.showRationaleDialog(AppPermission.Microphone)
                    }
                )

                HorizontalDivider(color = Border)

                // 8. Biometrics
                PermissionSetupItem(
                    icon = Icons.Default.Fingerprint,
                    title = "Biometric Security Lock",
                    description = if (biometricAvailable)
                        "Tap to authenticate and enable biometric lock for SafeRoam."
                    else
                        "Biometric hardware not supported on this device.",
                    isGranted = !biometricAvailable || biometricEnabled,
                    statusText = when {
                        !biometricAvailable -> "NOT SUPPORTED"
                        biometricEnabled -> "ENABLED"
                        else -> "TAP TO ENABLE"
                    },
                    onAction = {
                        if (biometricAvailable) {
                            if (biometricEnabled) {
                                sessionManager.duressEnabled = false
                                biometricEnabled = false
                                permissionViewModel.refreshAllStates(activity)
                                Toast.makeText(context, "Biometric security disabled.", Toast.LENGTH_SHORT).show()
                            } else {
                                launchBiometricPrompt()
                            }
                        } else {
                            Toast.makeText(context, "Biometrics hardware not available on this device.", Toast.LENGTH_SHORT).show()
                        }
                    },
                    onInfoClick = {
                        permissionViewModel.showRationaleDialog(AppPermission.Biometric)
                    }
                )
            }
        }

        Spacer(modifier = Modifier.height(20.dp))

        // Main action button
        PrimaryButton(
            text = if (allConfigured) "CONTINUE TO LOGIN" else "CONFIGURE ACCESS",
            onClick = {
                if (allConfigured) {
                    onNavigateToLogin()
                } else {
                    requestingIndex = 0
                }
            }
        )
    }

    // Embed Rationales & Recovery overlay dialogs
    PermissionGate(viewModel = permissionViewModel)

    // Summary dialog at the end of sequential flow
    if (showSummaryDialog) {
        val grantedCount = permissionsToRequest.count { permissionStates[it.id]?.isGranted == true }
        AlertDialog(
            onDismissRequest = { showSummaryDialog = false },
            title = {
                Text(
                    text = "Onboarding Complete",
                    color = Color.White,
                    fontWeight = FontWeight.Bold
                )
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        text = "You have configured $grantedCount out of ${permissionsToRequest.size} permissions.",
                        color = TextPrimary,
                        fontSize = 14.sp
                    )
                    Text(
                        text = "You are ready to proceed. Any remaining permissions can be customized later under the App Permissions section of your Profile settings.",
                        color = TextMuted,
                        fontSize = 13.sp
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        showSummaryDialog = false
                        onNavigateToLogin()
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = SafeRed),
                    shape = RoundedCornerShape(20.dp)
                ) {
                    Text("PROCEED TO LOGIN", color = TextPrimary, fontWeight = FontWeight.Bold)
                }
            },
            containerColor = CardBg,
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier.border(1.dp, Border, RoundedCornerShape(16.dp))
        )
    }
}

@Composable
fun PermissionSetupItem(
    icon: ImageVector,
    title: String,
    description: String,
    isGranted: Boolean,
    statusText: String,
    onAction: () -> Unit,
    onInfoClick: () -> Unit
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(
            modifier = Modifier
                .size(40.dp)
                .background(CardBgSecondary, RoundedCornerShape(10.dp))
                .border(1.dp, Border, RoundedCornerShape(10.dp)),
            contentAlignment = Alignment.Center
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = if (isGranted) SafeGreen else SafeRed,
                modifier = Modifier.size(20.dp)
            )
        }

        Spacer(modifier = Modifier.width(16.dp))

        Column(modifier = Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    text = title,
                    fontWeight = FontWeight.Bold,
                    color = Color.White,
                    fontSize = 14.sp
                )
                IconButton(
                    onClick = onInfoClick,
                    modifier = Modifier.size(24.dp).padding(start = 4.dp)
                ) {
                    Icon(
                        imageVector = Icons.Default.Info,
                        contentDescription = "Show details",
                        tint = TextMuted.copy(alpha = 0.8f),
                        modifier = Modifier.size(16.dp)
                    )
                }
            }
            Text(
                text = description,
                color = TextMuted,
                fontSize = 11.sp,
                lineHeight = 15.sp
            )
        }

        Spacer(modifier = Modifier.width(12.dp))

        TextButton(
            onClick = onAction,
            colors = ButtonDefaults.textButtonColors(
                contentColor = if (isGranted) SafeGreen else SafeRed
            ),
            modifier = Modifier
                .background(
                    color = if (isGranted) SafeGreenGlow else SafeRedGlow,
                    shape = RoundedCornerShape(14.dp)
                )
                .height(30.dp)
                .padding(horizontal = 4.dp)
        ) {
            Text(
                text = statusText,
                fontWeight = FontWeight.Bold,
                fontSize = 9.sp
            )
        }
    }
}
