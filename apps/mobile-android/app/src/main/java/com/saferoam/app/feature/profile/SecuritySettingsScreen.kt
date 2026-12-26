package com.saferoam.app.feature.profile

import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.PhoneAndroid
import androidx.compose.material.icons.filled.Shield
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.core.permission.findActivity
import com.saferoam.app.core.security.SecurityUtils
import com.saferoam.app.core.ui.AppLayout
import com.saferoam.app.core.ui.AppToolbar
import com.saferoam.app.core.ui.LocalAppSpacing
import com.saferoam.app.core.ui.LocalAppRadius
import com.saferoam.app.core.ui.SecondaryButton
import com.saferoam.app.theme.*
import com.scottyab.rootbeer.RootBeer

@Composable
fun SecuritySettingsScreen(
    viewModel: ProfileViewModel,
    onNavigateToDuressSetup: () -> Unit,
    onNavigateToChangePassword: () -> Unit,
    onNavigateBack: () -> Unit
) {
    val context = LocalContext.current
    val screenshotPrevention by viewModel.screenshotPrevention.collectAsState()
    val duressConfigured by viewModel.duressConfigured.collectAsState()
    val activeDevices by viewModel.activeDevices.collectAsState()

    // Security checks
    val rootBeer = remember { RootBeer(context) }
    val isRooted = remember { SecurityUtils.isDeviceRooted(rootBeer) }
    val isEmulator = remember { SecurityUtils.isRunningOnEmulator() }

    // Live screenshot block toggle trigger
    LaunchedEffect(screenshotPrevention) {
        val activity = context.findActivity()
        if (activity != null) {
            if (screenshotPrevention) {
                SecurityUtils.protectScreen(activity)
            } else {
                SecurityUtils.unprotectScreen(activity)
            }
        }
    }

    LaunchedEffect(Unit) {
        viewModel.fetchSettings()
    }

    val spacing = LocalAppSpacing.current

    AppLayout(
        topBar = {
            AppToolbar(
                title = "Security Settings",
                onBackClick = onNavigateBack
            )
        }
    ) { _ ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(MaterialTheme.colorScheme.background)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = spacing.Space16),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Spacer(modifier = Modifier.height(spacing.Space24))

            // Card: Screenshot Prevention
            Card(
                modifier = Modifier.fillMaxWidth().border(1.dp, Border, RoundedCornerShape(12.dp)),
                colors = CardDefaults.cardColors(containerColor = CardBg),
                shape = RoundedCornerShape(12.dp)
            ) {
                Row(
                    modifier = Modifier.padding(16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "Screenshot Prevention",
                            style = MaterialTheme.typography.titleMedium.copy(
                                fontWeight = FontWeight.Bold,
                                color = Color.White
                            )
                        )
                        Text(
                            text = "Blocks screenshots and screen recording inside sensitive views to prevent spying.",
                            style = MaterialTheme.typography.bodySmall.copy(color = TextMuted)
                        )
                    }
                    Switch(
                        checked = screenshotPrevention,
                        onCheckedChange = { viewModel.toggleScreenshotPrevention(it) },
                        colors = SwitchDefaults.colors(
                            checkedThumbColor = Color.White,
                            checkedTrackColor = SafeRed,
                            uncheckedThumbColor = TextMuted,
                            uncheckedTrackColor = CardBgSecondary
                        )
                    )
                }
            }

            Spacer(modifier = Modifier.height(spacing.Space16))

            // Card: Change Login Password
            Card(
                modifier = Modifier.fillMaxWidth().border(1.dp, Border, RoundedCornerShape(12.dp)),
                colors = CardDefaults.cardColors(containerColor = CardBg),
                shape = RoundedCornerShape(12.dp)
            ) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Text(
                        text = "Account Password",
                        style = MaterialTheme.typography.titleMedium.copy(
                            fontWeight = FontWeight.Bold,
                            color = Color.White
                        )
                    )
                    Text(
                        text = "Update your primary login credentials regularly to keep your personal data secure.",
                        style = MaterialTheme.typography.bodySmall.copy(color = TextMuted)
                    )
                    Spacer(modifier = Modifier.height(12.dp))
                    SecondaryButton(
                        text = "CHANGE PASSWORD",
                        onClick = onNavigateToChangePassword
                    )
                }
            }

            Spacer(modifier = Modifier.height(spacing.Space16))

            // Card: Duress Password Setup
            Card(
                modifier = Modifier.fillMaxWidth().border(1.dp, Border, RoundedCornerShape(12.dp)),
                colors = CardDefaults.cardColors(containerColor = CardBg),
                shape = RoundedCornerShape(12.dp)
            ) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Text(
                        text = "Coercion Duress Password",
                        style = MaterialTheme.typography.titleMedium.copy(
                            fontWeight = FontWeight.Bold,
                            color = Color.White
                        )
                    )
                    Spacer(modifier = Modifier.height(8.dp))
                    Text(
                        text = "If forced to unlock your phone, entering this password logs in normally but sends a silent emergency distress signal to contacts.",
                        style = MaterialTheme.typography.bodySmall.copy(color = TextMuted)
                    )
                    Spacer(modifier = Modifier.height(16.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text(
                                text = "Status:",
                                style = MaterialTheme.typography.bodyMedium.copy(color = TextMuted)
                            )
                            Text(
                                text = if (duressConfigured) "CONFIGURED" else "NOT SET",
                                style = MaterialTheme.typography.bodyMedium.copy(
                                    fontWeight = FontWeight.Bold,
                                    color = if (duressConfigured) SafeGreen else SafeAmber
                                )
                            )
                        }
                        Button(
                            onClick = onNavigateToDuressSetup,
                            colors = ButtonDefaults.buttonColors(containerColor = SafeRed),
                            shape = RoundedCornerShape(20.dp)
                        ) {
                            Text(if (duressConfigured) "MANAGE DURESS" else "SETUP DURESS", color = TextPrimary)
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(24.dp))

            // Card: Active Devices Sessions List
            Text(
                text = "ACTIVE LOGIN SESSIONS",
                style = MaterialTheme.typography.labelLarge.copy(color = TextPrimary.copy(alpha = 0.5f)),
                modifier = Modifier.align(Alignment.Start).padding(bottom = 8.dp)
            )

            Card(
                modifier = Modifier.fillMaxWidth().border(1.dp, Border, RoundedCornerShape(12.dp)),
                colors = CardDefaults.cardColors(containerColor = CardBg),
                shape = RoundedCornerShape(12.dp)
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    if (activeDevices.isEmpty()) {
                        Text(
                            text = "Loading active devices...",
                            color = TextMuted,
                            modifier = Modifier.padding(vertical = 12.dp)
                        )
                    } else {
                        activeDevices.forEachIndexed { index, device ->
                            if (index > 0) HorizontalDivider(color = Border)
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                    Icon(
                                        imageVector = Icons.Default.PhoneAndroid,
                                        contentDescription = null,
                                        tint = if (device.isCurrent) SafeGreen else TextMuted,
                                        modifier = Modifier.size(24.dp)
                                    )
                                    Column {
                                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                            Text(
                                                text = device.deviceInfo ?: "Unknown Device",
                                                color = Color.White,
                                                fontWeight = FontWeight.Bold,
                                                fontSize = 14.sp
                                            )
                                            if (device.isCurrent) {
                                                Text(
                                                    text = "(Current)",
                                                    color = SafeGreen,
                                                    fontSize = 12.sp,
                                                    fontWeight = FontWeight.Bold
                                                )
                                            }
                                        }
                                        Text(
                                            text = "IP: ${device.ipAddress ?: "N/A"} · Started: ${device.createdAt.substringBefore("T")}",
                                            color = TextMuted,
                                            fontSize = 12.sp
                                        )
                                    }
                                }
                            }
                        }
                        Spacer(modifier = Modifier.height(8.dp))
                        Button(
                            onClick = {
                                viewModel.revokeAllDevices {
                                    Toast.makeText(context, "Logged out of all other devices successfully", Toast.LENGTH_LONG).show()
                                }
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = SafeRedGlow),
                            border = BorderStroke(1.dp, SafeRed.copy(alpha = 0.3f)),
                            modifier = Modifier.fillMaxWidth().height(52.dp),
                            shape = RoundedCornerShape(26.dp)
                        ) {
                            Text("REVOKE ALL OTHER DEVICES", color = SafeRed, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(24.dp))

            // Security Diagnostics
            Text(
                text = "HARDWARE DIAGNOSTICS",
                style = MaterialTheme.typography.labelLarge.copy(color = TextPrimary.copy(alpha = 0.5f)),
                modifier = Modifier.align(Alignment.Start).padding(bottom = 8.dp)
            )

            Card(
                modifier = Modifier.fillMaxWidth().border(1.dp, Border, RoundedCornerShape(12.dp)),
                colors = CardDefaults.cardColors(containerColor = CardBg),
                shape = RoundedCornerShape(12.dp)
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    // Diagnostics Row 1
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Root Access Check", color = Color.White, fontWeight = FontWeight.Medium)
                        if (isRooted) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                Icon(imageVector = Icons.Default.Warning, contentDescription = null, tint = SafeRed, modifier = Modifier.size(16.dp))
                                Text("ROOTED WARNING", color = SafeRed, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                            }
                        } else {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                Icon(imageVector = Icons.Default.Shield, contentDescription = null, tint = SafeGreen, modifier = Modifier.size(16.dp))
                                Text("SECURE", color = SafeGreen, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                            }
                        }
                    }

                    HorizontalDivider(color = Border)

                    // Diagnostics Row 2
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Device Sandbox Check", color = Color.White, fontWeight = FontWeight.Medium)
                        if (isEmulator) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                Icon(imageVector = Icons.Default.Warning, contentDescription = null, tint = SafeAmber, modifier = Modifier.size(16.dp))
                                Text("EMULATOR DETECTED", color = SafeAmber, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                            }
                        } else {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                Icon(imageVector = Icons.Default.Shield, contentDescription = null, tint = SafeGreen, modifier = Modifier.size(16.dp))
                                Text("PHYSICAL DEVICE", color = SafeGreen, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                            }
                        }
                    }
                }
            }

        }
    }
}
