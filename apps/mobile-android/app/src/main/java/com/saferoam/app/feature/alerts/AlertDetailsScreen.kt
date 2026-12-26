package com.saferoam.app.feature.alerts

import com.saferoam.app.core.ui.AppLayout

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.core.ui.SafeToolbar
import com.saferoam.app.theme.*

@Composable
fun AlertDetailsScreen(
    viewModel: AlertViewModel,
    alertId: String,
    onNavigateBack: () -> Unit
) {
    val selectedAlert by viewModel.selectedAlert.collectAsState()

    LaunchedEffect(alertId) {
        viewModel.fetchAlertDetails(alertId)
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Background)
            .padding(18.dp)
            .verticalScroll(rememberScrollState()),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        

        Spacer(modifier = Modifier.height(24.dp))

        selectedAlert?.let { alert ->
            Icon(
                imageVector = Icons.Default.Info,
                contentDescription = null,
                tint = if (alert.severity.lowercase() == "critical" || alert.severity.lowercase() == "high") SafeRed else SafeAmber,
                modifier = Modifier.size(64.dp)
            )

            Spacer(modifier = Modifier.height(16.dp))

            Text(
                text = alert.alertType.replace("_", " ").uppercase(),
                style = MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.Bold, color = Color.White)
            )

            Spacer(modifier = Modifier.height(8.dp))

            Box(
                modifier = Modifier
                    .background(
                        if (alert.status.lowercase() == "resolved") SafeGreenGlow else SafeRedGlow,
                        RoundedCornerShape(4.dp)
                    )
                    .border(
                        1.dp,
                        if (alert.status.lowercase() == "resolved") SafeGreen else SafeRed,
                        RoundedCornerShape(4.dp)
                    )
                    .padding(horizontal = 8.dp, vertical = 4.dp)
            ) {
                Text(
                    text = alert.status.uppercase(),
                    style = MaterialTheme.typography.labelSmall.copy(
                        color = if (alert.status.lowercase() == "resolved") SafeGreen else SafeRed,
                        fontWeight = FontWeight.Bold
                    )
                )
            }

            Spacer(modifier = Modifier.height(24.dp))

            // Incident Metrics Box
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, Border, RoundedCornerShape(12.dp)),
                colors = CardDefaults.cardColors(containerColor = CardBg),
                shape = RoundedCornerShape(12.dp)
            ) {
                Column(modifier = Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    Column {
                        Text(text = "SEVERITY SCORE", style = MaterialTheme.typography.labelSmall.copy(color = TextMuted))
                        val scoreLabel = alert.severityScore?.let { "${(it * 100).toInt()}% Anomaly Rating" } ?: "Not scored"
                        Text(text = scoreLabel, style = MaterialTheme.typography.bodyLarge.copy(color = Color.White, fontWeight = FontWeight.Bold))
                    }

                    Column {
                        Text(text = "TRIGGER TIMESTAMP", style = MaterialTheme.typography.labelSmall.copy(color = TextMuted))
                        Text(text = alert.createdAt.replace("T", " ").substringBefore("."), style = MaterialTheme.typography.bodyLarge.copy(color = Color.White))
                    }

                    if (!alert.sosMessage.isNullOrBlank()) {
                        Column {
                            Text(text = "SOS DISTRESS MESSAGE", style = MaterialTheme.typography.labelSmall.copy(color = TextMuted))
                            Text(text = alert.sosMessage, style = MaterialTheme.typography.bodyLarge.copy(color = Color.White, fontWeight = FontWeight.SemiBold))
                        }
                    }

                    if (alert.resolvedAt != null) {
                        Column {
                            Text(text = "RESOLVED TIMESTAMP", style = MaterialTheme.typography.labelSmall.copy(color = TextMuted))
                            Text(text = alert.resolvedAt.replace("T", " ").substringBefore("."), style = MaterialTheme.typography.bodyLarge.copy(color = Color.White))
                        }
                    }

                    if (!alert.resolutionNote.isNullOrBlank()) {
                        Column {
                            Text(text = "RESOLUTION REMARKS", style = MaterialTheme.typography.labelSmall.copy(color = TextMuted))
                            Text(text = alert.resolutionNote, style = MaterialTheme.typography.bodyLarge.copy(color = Color.White))
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(20.dp))

            // Last Coordinates Card
            if (alert.lastLat != null && alert.lastLng != null) {
                Card(
                    modifier = Modifier
                        .fillMaxWidth()
                        .border(1.dp, Border, RoundedCornerShape(12.dp)),
                    colors = CardDefaults.cardColors(containerColor = CardBg),
                    shape = RoundedCornerShape(12.dp)
                ) {
                    Row(
                        modifier = Modifier.padding(16.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Icon(imageVector = Icons.Default.LocationOn, contentDescription = null, tint = SafeRed)
                        Column {
                            Text(text = "LAST LOGGED COORDINATES", style = MaterialTheme.typography.labelSmall.copy(color = TextMuted))
                            Text(text = "Latitude: ${alert.lastLat}\nLongitude: ${alert.lastLng}", style = MaterialTheme.typography.bodyMedium.copy(color = Color.White))
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(32.dp))

            // Action: Acknowledge/Resolve Alert Button
            if (alert.status.lowercase() != "resolved") {
                Button(
                    onClick = {
                        viewModel.deleteAlert(alert.id) {
                            onNavigateBack()
                        }
                    },
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(50.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = SafeGreenGlow),
                    shape = RoundedCornerShape(10.dp),
                    border = BorderStroke(1.dp, SafeGreen.copy(alpha = 0.3f))
                ) {
                    Text(text = "ACKNOWLEDGE & RESOLVE", color = SafeGreen, fontWeight = FontWeight.Bold)
                }
            }
        } ?: run {
            Text(text = "Loading alert specifications...", color = TextMuted)
        }
    }
}
