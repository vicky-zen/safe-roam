package com.saferoam.app.feature.profile

import android.widget.Toast
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import androidx.hilt.navigation.compose.hiltViewModel
import com.saferoam.app.core.datastore.SessionManager
import com.saferoam.app.core.permission.*
import com.saferoam.app.core.ui.AppLayout
import com.saferoam.app.core.ui.AppToolbar
import com.saferoam.app.core.ui.LocalAppSpacing
import com.saferoam.app.core.ui.LocalAppRadius
import com.saferoam.app.theme.*

@Composable
fun AppPermissionsScreen(
    permissionViewModel: PermissionViewModel = hiltViewModel(),
    sessionManager: SessionManager,
    onNavigateBack: () -> Unit
) {
    val context = LocalContext.current
    val activity = context.findActivity()
    val permissionStates by permissionViewModel.permissionStates.collectAsState()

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

    val permissionsList = listOf(
        AppPermission.Location,
        AppPermission.BackgroundLocation,
        AppPermission.Notifications,
        AppPermission.Contacts,
        AppPermission.SMS,
        AppPermission.Phone,
        AppPermission.Camera,
        AppPermission.Microphone,
        AppPermission.Biometric
    )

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
                permissionViewModel.refreshAllStates(activity)
                Toast.makeText(context, "Biometric authorization success!", Toast.LENGTH_SHORT).show()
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
                Toast.makeText(context, "Biometric authentication failed.", Toast.LENGTH_SHORT).show()
            }
        }

        val prompt = BiometricPrompt(fragmentActivity, executor, callback)
        val promptInfo = BiometricPrompt.PromptInfo.Builder()
            .setTitle("Enable Biometric Lock")
            .setSubtitle("Authorize SafeRoam to use biometric security")
            .setAllowedAuthenticators(
                BiometricManager.Authenticators.BIOMETRIC_STRONG or
                BiometricManager.Authenticators.DEVICE_CREDENTIAL
            )
            .build()

        prompt.authenticate(promptInfo)
    }

    val spacing = LocalAppSpacing.current
    val radius = LocalAppRadius.current

    AppLayout(
        topBar = {
            AppToolbar(
                title = "App Permissions",
                onBackClick = onNavigateBack
            )
        }
    ) { paddingValues ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(paddingValues)
                .background(MaterialTheme.colorScheme.background)
                .padding(horizontal = spacing.Space16)
                .verticalScroll(rememberScrollState())
        ) {
            Spacer(modifier = Modifier.height(spacing.Space24))

            Text(
                text = "SYSTEM CONFIGURATIONS",
                style = MaterialTheme.typography.labelLarge.copy(
                    color = TextPrimary.copy(alpha = 0.5f),
                    letterSpacing = 1.sp
                ),
                modifier = Modifier.padding(bottom = spacing.Space12)
            )

            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, Border, RoundedCornerShape(radius.Large)),
                colors = CardDefaults.cardColors(containerColor = CardBg),
                shape = RoundedCornerShape(radius.Large)
            ) {
                Column(
                    modifier = Modifier.padding(spacing.Space16),
                    verticalArrangement = Arrangement.spacedBy(spacing.Space16)
                ) {
                    permissionsList.forEachIndexed { index, permission ->
                        if (index > 0) HorizontalDivider(color = Border)

                        val state = permissionStates[permission.id]
                        val isGranted = state?.isGranted == true
                        val isPermanentlyDenied = state?.status == PermissionStatus.PERMANENTLY_DENIED

                        val (statusText, statusColor, statusBg) = when {
                            permission == AppPermission.Biometric && !biometricAvailable -> {
                                Triple("DISABLED", SafeAmber, SafeAmberGlow)
                            }
                            isGranted -> {
                                Triple("GRANTED", SafeGreen, SafeGreenGlow)
                            }
                            isPermanentlyDenied -> {
                                Triple("SETTINGS REQUIRED", SafeAmber, SafeAmberGlow)
                            }
                            else -> {
                                Triple("DENIED", SafeRed, SafeRedGlow)
                            }
                        }

                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable {
                                    if (permission == AppPermission.Biometric) {
                                        if (biometricAvailable) {
                                            if (sessionManager.duressEnabled) {
                                                sessionManager.duressEnabled = false
                                                permissionViewModel.refreshAllStates(activity)
                                                Toast.makeText(context, "Biometric security disabled.", Toast.LENGTH_SHORT).show()
                                            } else {
                                                launchBiometricPrompt()
                                            }
                                        } else {
                                            Toast.makeText(context, "Biometric hardware is not available.", Toast.LENGTH_LONG).show()
                                        }
                                    } else {
                                        permissionViewModel.checkAndRequestPermission(permission, activity, bypassRationale = true) { }
                                    }
                                }
                                .padding(vertical = spacing.Space4),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Text(
                                        text = permission.title,
                                        color = Color.White,
                                        fontWeight = FontWeight.Bold,
                                        fontSize = 14.sp
                                    )
                                    IconButton(
                                        onClick = { permissionViewModel.showRationaleDialog(permission) },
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
                                    text = permission.description,
                                    color = TextMuted,
                                    fontSize = 11.5.sp,
                                    lineHeight = 16.sp
                                )
                            }
                            Spacer(modifier = Modifier.width(spacing.Space12))
                            Box(
                                modifier = Modifier
                                    .background(statusBg, RoundedCornerShape(radius.Medium))
                                    .border(1.dp, statusColor.copy(alpha = 0.2f), RoundedCornerShape(radius.Medium))
                                    .padding(horizontal = 10.dp, vertical = 4.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    text = statusText,
                                    color = statusColor,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 11.sp
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    // Embed rationales and settings dialog recovery flows automatically
    PermissionGate(viewModel = permissionViewModel)
}
