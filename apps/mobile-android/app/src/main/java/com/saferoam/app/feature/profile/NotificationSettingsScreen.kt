package com.saferoam.app.feature.profile

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.core.ui.AppLayout
import com.saferoam.app.core.ui.AppToolbar
import com.saferoam.app.core.ui.LocalAppSpacing
import com.saferoam.app.core.ui.LocalAppRadius
import com.saferoam.app.theme.*

@Composable
fun NotificationSettingsScreen(
    viewModel: ProfileViewModel,
    onNavigateBack: () -> Unit
) {
    val smsAlertsEnabled by viewModel.smsAlertsEnabled.collectAsState()
    val emailSummariesEnabled by viewModel.emailSummariesEnabled.collectAsState()
    val pushNotificationsEnabled by viewModel.pushNotificationsEnabled.collectAsState()

    LaunchedEffect(Unit) {
        viewModel.fetchSettings()
    }

    val spacing = LocalAppSpacing.current
    val radius = LocalAppRadius.current

    AppLayout(
        topBar = {
            AppToolbar(
                title = "Notification Preferences",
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

            // SMS Alerts preferences card
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, Border, RoundedCornerShape(radius.Medium)),
                colors = CardDefaults.cardColors(containerColor = CardBg),
                shape = RoundedCornerShape(radius.Medium)
            ) {
                Column(modifier = Modifier.padding(spacing.Space16)) {
                    Text(
                        text = "Distress Communication Channels",
                        style = MaterialTheme.typography.titleMedium.copy(
                            fontWeight = FontWeight.Bold,
                            color = Color.White
                        )
                    )
                    Spacer(modifier = Modifier.height(spacing.Space8))
                    Text(
                        text = "Configure how your contacts receive emergency notifications. During SOS, we use multiple channels to guarantee delivery.",
                        style = MaterialTheme.typography.bodySmall.copy(color = TextMuted)
                    )
                }
            }

            Spacer(modifier = Modifier.height(spacing.Space24))

            Text(
                text = "CHANNELS CONFIGURATION",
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
                    // SMS Row
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("SMS Emergency Alerts", color = Color.White, fontWeight = FontWeight.Bold)
                            Text("Sends automated text SMS messages containing your live location link to contacts.", color = TextMuted, fontSize = 11.sp)
                        }
                        Switch(
                            checked = smsAlertsEnabled,
                            onCheckedChange = { viewModel.toggleSmsAlerts(it) },
                            colors = SwitchDefaults.colors(
                                checkedThumbColor = Color.White,
                                checkedTrackColor = SafeRed,
                                uncheckedThumbColor = TextMuted,
                                uncheckedTrackColor = CardBgSecondary
                            )
                        )
                    }

                    HorizontalDivider(color = Border)

                    // Push Notifications Row
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Push Notifications", color = Color.White, fontWeight = FontWeight.Bold)
                            Text("Triggers real-time overlay notifications on priority circle devices.", color = TextMuted, fontSize = 11.sp)
                        }
                        Switch(
                            checked = pushNotificationsEnabled,
                            onCheckedChange = { viewModel.togglePushNotifications(it) },
                            colors = SwitchDefaults.colors(
                                checkedThumbColor = Color.White,
                                checkedTrackColor = SafeRed,
                                uncheckedThumbColor = TextMuted,
                                uncheckedTrackColor = CardBgSecondary
                            )
                        )
                    }

                    HorizontalDivider(color = Border)

                    // Email Summaries Row
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Email Alerts & Summaries", color = Color.White, fontWeight = FontWeight.Bold)
                            Text("Sends trip logs, deviation stats, and alert details to emails of contacts.", color = TextMuted, fontSize = 11.sp)
                        }
                        Switch(
                            checked = emailSummariesEnabled,
                            onCheckedChange = { viewModel.toggleEmailSummaries(it) },
                            colors = SwitchDefaults.colors(
                                checkedThumbColor = Color.White,
                                checkedTrackColor = SafeRed,
                                uncheckedThumbColor = TextMuted,
                                uncheckedTrackColor = CardBgSecondary
                            )
                        )
                    }
                }
            }

        }
    }
}
