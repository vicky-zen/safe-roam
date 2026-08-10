package com.saferoam.app.core.permission

import android.app.Activity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.theme.*

@Composable
fun PermissionGate(
    viewModel: PermissionViewModel
) {
    val context = LocalContext.current
    val activity = context.findActivity()

    val pendingRationale by viewModel.pendingRationale.collectAsState()
    val pendingSettingsRecovery by viewModel.pendingSettingsRecovery.collectAsState()
    val launchSystemRequest by viewModel.launchSystemRequest.collectAsState()

    var activeRequest by remember { mutableStateOf<AppPermission?>(null) }

    // System launchers
    val singleLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission()
    ) { isGranted ->
        activeRequest?.let { perm ->
            viewModel.onSystemResultReturned(perm, isGranted, activity)
        }
        activeRequest = null
    }

    val multipleLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestMultiplePermissions()
    ) { resultsMap ->
        activeRequest?.let { perm ->
            val allGranted = if (perm == AppPermission.Media) {
                resultsMap.values.any { it } || resultsMap["android.permission.READ_MEDIA_VISUAL_USER_SELECTED"] == true
            } else {
                resultsMap.values.all { it }
            }
            viewModel.onSystemResultReturned(perm, allGranted, activity)
        }
        activeRequest = null
    }

    // Handle launcher trigger
    LaunchedEffect(launchSystemRequest) {
        val perm = launchSystemRequest ?: return@LaunchedEffect
        activeRequest = perm
        val manifestPermissions = PermissionManager.getAndroidPermissions(perm)
        if (manifestPermissions.size == 1) {
            singleLauncher.launch(manifestPermissions.first())
        } else if (manifestPermissions.size > 1) {
            multipleLauncher.launch(manifestPermissions.toTypedArray())
        } else {
            // No permissions needed (pre-requested or empty list)
            viewModel.onSystemResultReturned(perm, true, activity)
        }
        viewModel.onSystemRequestLaunched()
    }

    // Refresh states when activity resumes (in case user went to settings)
    DisposableEffect(activity) {
        viewModel.refreshAllStates(activity)
        onDispose {}
    }

    // Render Custom Pre-request Onboarding Rationales
    pendingRationale?.let { permission ->
        AlertDialog(
            onDismissRequest = { viewModel.onRationaleDismissed() },
            title = {
                Text(
                    text = permission.title,
                    fontWeight = FontWeight.Bold,
                    color = Color.White,
                    fontSize = 20.sp
                )
            },
            text = {
                Column(
                    verticalArrangement = Arrangement.spacedBy(16.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column {
                        Text(
                            text = "WHY IT'S REQUIRED:",
                            style = MaterialTheme.typography.labelMedium.copy(
                                color = SafeRed,
                                fontWeight = FontWeight.Bold
                            )
                        )
                        Text(
                            text = permission.description,
                            color = TextPrimary.copy(alpha = 0.8f),
                            fontSize = 14.sp
                        )
                    }

                    Column {
                        Text(
                            text = "USER BENEFITS:",
                            style = MaterialTheme.typography.labelMedium.copy(
                                color = SafeGreen,
                                fontWeight = FontWeight.Bold
                            )
                        )
                        Text(
                            text = permission.benefit,
                            color = TextPrimary.copy(alpha = 0.8f),
                            fontSize = 14.sp
                        )
                    }

                    Column {
                        Text(
                            text = "PRIVACY ASSURANCE:",
                            style = MaterialTheme.typography.labelMedium.copy(
                                color = TextMuted,
                                fontWeight = FontWeight.Bold
                            )
                        )
                        Text(
                            text = permission.privacyExplanation,
                            color = TextMuted,
                            fontSize = 13.sp
                        )
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = { viewModel.onRationaleAccepted(permission) },
                    colors = ButtonDefaults.buttonColors(containerColor = SafeRed),
                    shape = RoundedCornerShape(20.dp)
                ) {
                    Text("GRANT ACCESS", color = TextPrimary, fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = { viewModel.onRationaleDismissed() }) {
                    Text("NOT NOW", color = TextPrimary.copy(alpha = 0.6f))
                }
            },
            containerColor = CardBg,
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier.border(1.dp, Border, RoundedCornerShape(16.dp))
        )
    }

    // Render Settings Recovery Dialogs
    pendingSettingsRecovery?.let { permission ->
        AlertDialog(
            onDismissRequest = { viewModel.onSettingsRecoveryDismissed() },
            title = {
                Text(
                    text = "Permission Required",
                    fontWeight = FontWeight.Bold,
                    color = Color.White,
                    fontSize = 20.sp
                )
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        text = "The ${permission.title} permission is permanently disabled. SafeRoam needs this access to function correctly.",
                        color = TextPrimary,
                        fontSize = 14.sp
                    )
                    Text(
                        text = "To enable this: tap settings below, go to 'Permissions', and authorize ${permission.title}.",
                        color = TextMuted,
                        fontSize = 13.sp
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = { viewModel.onSettingsRecoveryAccepted() },
                    colors = ButtonDefaults.buttonColors(containerColor = SafeRed),
                    shape = RoundedCornerShape(20.dp)
                ) {
                    Text("OPEN SETTINGS", color = TextPrimary, fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = { viewModel.onSettingsRecoveryDismissed() }) {
                    Text("CANCEL", color = TextPrimary.copy(alpha = 0.6f))
                }
            },
            containerColor = CardBg,
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier.border(1.dp, Border, RoundedCornerShape(16.dp))
        )
    }
}
