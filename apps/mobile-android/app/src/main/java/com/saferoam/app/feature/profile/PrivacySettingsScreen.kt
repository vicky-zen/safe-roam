package com.saferoam.app.feature.profile

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.PrivacyTip
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.core.ui.AppLayout
import com.saferoam.app.core.ui.AppToolbar
import com.saferoam.app.core.ui.LocalAppSpacing
import com.saferoam.app.core.ui.LocalAppRadius
import com.saferoam.app.theme.*

@Composable
fun PrivacySettingsScreen(
    viewModel: ProfileViewModel,
    onNavigateBack: () -> Unit
) {
    val context = LocalContext.current
    val locationConsent by viewModel.locationSharingConsent.collectAsState()
    val shareHeatmapReports by viewModel.shareHeatmapReports.collectAsState()
    val locationRetentionDays by viewModel.locationRetentionDays.collectAsState()

    var showDeleteHistoryDialog by remember { mutableStateOf(false) }
    var purgeLoading by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        viewModel.fetchSettings()
    }

    val spacing = LocalAppSpacing.current
    val radius = LocalAppRadius.current

    AppLayout(
        topBar = {
            AppToolbar(
                title = "Privacy & Consent",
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
                .verticalScroll(rememberScrollState()),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Spacer(modifier = Modifier.height(spacing.Space24))

            // Location sharing description card
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, Border, RoundedCornerShape(radius.Medium)),
                colors = CardDefaults.cardColors(containerColor = CardBg),
                shape = RoundedCornerShape(radius.Medium)
            ) {
                Column(modifier = Modifier.padding(spacing.Space16)) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(spacing.Space12)
                    ) {
                        Icon(imageVector = Icons.Default.PrivacyTip, contentDescription = null, tint = SafeRed)
                        Text(
                            text = "Selective Journey Monitoring",
                            style = MaterialTheme.typography.titleMedium.copy(
                                fontWeight = FontWeight.Bold,
                                color = Color.White
                            )
                        )
                    }
                    Spacer(modifier = Modifier.height(spacing.Space8))
                    Text(
                        text = "SafeRoam only monitors and broadcasts your GPS coordinates during active travel sessions. We believe in privacy by design — we never track you full-time.",
                        style = MaterialTheme.typography.bodySmall.copy(color = TextMuted)
                    )
                }
            }

            Spacer(modifier = Modifier.height(spacing.Space24))

            // Privacy Controls
            Text(
                text = "PRIVACY PREFERENCES",
                style = MaterialTheme.typography.labelLarge.copy(color = TextPrimary.copy(alpha = 0.5f)),
                modifier = Modifier.align(Alignment.Start).padding(bottom = spacing.Space8)
            )

            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, Border, RoundedCornerShape(radius.Medium)),
                colors = CardDefaults.cardColors(containerColor = CardBg),
                shape = RoundedCornerShape(radius.Medium)
            ) {
                Column(
                    modifier = Modifier.padding(spacing.Space16),
                    verticalArrangement = Arrangement.spacedBy(spacing.Space16)
                ) {
                    // Option 1
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Active Location Tracking", color = Color.White, fontWeight = FontWeight.Bold)
                            Text("Allow app to capture GPS coordinates when active monitoring is started.", color = TextMuted, fontSize = 12.sp)
                        }
                        Switch(
                            checked = locationConsent,
                            onCheckedChange = { viewModel.toggleLocationSharing(it) },
                            colors = SwitchDefaults.colors(
                                checkedThumbColor = Color.White,
                                checkedTrackColor = SafeRed,
                                uncheckedThumbColor = TextMuted,
                                uncheckedTrackColor = CardBgSecondary
                            )
                        )
                    }

                    HorizontalDivider(color = Border)

                    // Option 2
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Anonymized Heatmap Contributions", color = Color.White, fontWeight = FontWeight.Bold)
                            Text("Allow anonymous zone hazard submissions to help protect other women nearby.", color = TextMuted, fontSize = 12.sp)
                        }
                        Switch(
                            checked = shareHeatmapReports,
                            onCheckedChange = { viewModel.toggleHeatmapReports(it) },
                            colors = SwitchDefaults.colors(
                                checkedThumbColor = Color.White,
                                checkedTrackColor = SafeRed,
                                uncheckedThumbColor = TextMuted,
                                uncheckedTrackColor = CardBgSecondary
                            )
                        )
                    }

                    HorizontalDivider(color = Border)

                    // Retention Display
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column {
                            Text("Location Retention Period", color = Color.White, fontWeight = FontWeight.Bold)
                            Text("All coordinates are automatically deleted from server history after this timeframe.", color = TextMuted, fontSize = 12.sp)
                        }
                        Text(
                            text = "$locationRetentionDays Days",
                            color = SafeRed,
                            fontWeight = FontWeight.Bold,
                            fontSize = 14.sp
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(spacing.Space24))

            // History Management
            Text(
                text = "GDPR & COMPLIANCE DATA",
                style = MaterialTheme.typography.labelLarge.copy(color = TextPrimary.copy(alpha = 0.5f)),
                modifier = Modifier.align(Alignment.Start).padding(bottom = spacing.Space8)
            )

            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, Border, RoundedCornerShape(radius.Medium)),
                colors = CardDefaults.cardColors(containerColor = CardBg),
                shape = RoundedCornerShape(radius.Medium)
            ) {
                Column(modifier = Modifier.padding(spacing.Space16)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Purge Trip History Logs", color = Color.White, fontWeight = FontWeight.Bold)
                            Text("Instantly delete all past coordinates, journeys, and journal cache locally & remotely.", color = TextMuted, fontSize = 12.sp)
                        }
                        IconButton(onClick = { showDeleteHistoryDialog = true }) {
                            Icon(imageVector = Icons.Default.Delete, contentDescription = null, tint = SafeRed)
                        }
                    }
                }
            }

        }
    }

    // Delete Dialog
    if (showDeleteHistoryDialog) {
        AlertDialog(
            onDismissRequest = { if (!purgeLoading) showDeleteHistoryDialog = false },
            title = { Text("Delete Entire History?", color = Color.White) },
            text = {
                Text(
                    "This action is permanent and cannot be undone. All local logs and remote servers database session tables linked to your account will be immediately wiped.",
                    color = TextMuted,
                    fontSize = 13.sp
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        purgeLoading = true
                        viewModel.purgeLocationHistory {
                            purgeLoading = false
                            Toast.makeText(context, "All history logs have been permanently purged!", Toast.LENGTH_SHORT).show()
                            showDeleteHistoryDialog = false
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = SafeRed),
                    enabled = !purgeLoading
                ) {
                    Text("CONFIRM WIPE", color = TextPrimary)
                }
            },
            dismissButton = {
                TextButton(
                    onClick = { showDeleteHistoryDialog = false },
                    enabled = !purgeLoading
                ) {
                    Text("CANCEL", color = TextPrimary.copy(alpha = 0.6f))
                }
            },
            containerColor = CardBg
        )
    }
}
