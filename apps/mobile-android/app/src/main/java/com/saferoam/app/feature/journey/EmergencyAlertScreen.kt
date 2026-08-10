package com.saferoam.app.feature.journey

import com.saferoam.app.core.ui.AppLayout

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.BatteryAlert
import androidx.compose.material.icons.filled.Map
import androidx.compose.material.icons.filled.Speed
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.core.ui.SafeToolbar
import com.saferoam.app.theme.*

@Composable
fun EmergencyAlertScreen(
    viewModel: JourneyViewModel,
    sessionId: String,
    onNavigateBack: () -> Unit
) {
    val detailsState by viewModel.currentSessionDetails.collectAsState()

    LaunchedEffect(sessionId) {
        viewModel.loadJourneyDetails(sessionId)
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Background)
            .padding(18.dp)
            .verticalScroll(rememberScrollState()),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        

        Spacer(modifier = Modifier.height(20.dp))

        // Large Warning Header
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(SafeRedGlow, RoundedCornerShape(10.dp))
                .border(1.dp, SafeRed.copy(alpha = 0.3f), RoundedCornerShape(10.dp))
                .padding(16.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(imageVector = Icons.Default.Warning, contentDescription = null, tint = SafeRed, modifier = Modifier.size(32.dp))
            Column {
                Text(text = "LIVE DISTRESS SIGNAL ACTIVE", style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold, color = SafeRed))
                Text(text = "Priya triggered an emergency alarm.", style = MaterialTheme.typography.bodySmall.copy(color = Color.White))
            }
        }

        Spacer(modifier = Modifier.height(20.dp))

        // Map View Live Location Placeholder
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(240.dp)
                .background(CardBgSecondary, RoundedCornerShape(12.dp))
                .border(1.dp, Border, RoundedCornerShape(12.dp)),
            contentAlignment = Alignment.Center
        ) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Icon(imageVector = Icons.Default.Map, contentDescription = null, tint = SafeRed, modifier = Modifier.size(48.dp))
                Spacer(modifier = Modifier.height(8.dp))
                Text(text = "Priya's Live Location Feed", style = MaterialTheme.typography.bodyMedium.copy(color = Color.White, fontWeight = FontWeight.Bold))
                Text(text = "Last updated: 5s ago", style = MaterialTheme.typography.labelSmall.copy(color = TextMuted))
            }
        }

        Spacer(modifier = Modifier.height(20.dp))

        // Device Metrics
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Card(
                modifier = Modifier
                    .weight(1f)
                    .border(1.dp, Border, RoundedCornerShape(10.dp)),
                colors = CardDefaults.cardColors(containerColor = CardBg)
            ) {
                Row(modifier = Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Icon(imageVector = Icons.Default.BatteryAlert, contentDescription = null, tint = SafeAmber)
                    Column {
                        Text(text = "BATTERY", style = MaterialTheme.typography.labelSmall.copy(color = TextMuted))
                        Text(text = "14% Low", style = MaterialTheme.typography.bodyLarge.copy(color = Color.White, fontWeight = FontWeight.Bold))
                    }
                }
            }

            Card(
                modifier = Modifier
                    .weight(1f)
                    .border(1.dp, Border, RoundedCornerShape(10.dp)),
                colors = CardDefaults.cardColors(containerColor = CardBg)
            ) {
                Row(modifier = Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Icon(imageVector = Icons.Default.Speed, contentDescription = null, tint = SafeBlue)
                    Column {
                        Text(text = "SPEED", style = MaterialTheme.typography.labelSmall.copy(color = TextMuted))
                        Text(text = "4 km/h", style = MaterialTheme.typography.bodyLarge.copy(color = Color.White, fontWeight = FontWeight.Bold))
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(20.dp))

        // Address logs
        detailsState?.let { details ->
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, Border, RoundedCornerShape(12.dp)),
                colors = CardDefaults.cardColors(containerColor = CardBg),
                shape = RoundedCornerShape(12.dp)
            ) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Text(text = "JOURNEY PATH DETAILS", style = MaterialTheme.typography.labelSmall.copy(color = TextMuted), modifier = Modifier.padding(bottom = 8.dp))
                    Text(text = "From: ${details.route?.originAddress ?: "N/A"}", style = MaterialTheme.typography.bodyMedium.copy(color = Color.White))
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(text = "Heading to: ${details.route?.destAddress ?: "N/A"}", style = MaterialTheme.typography.bodyMedium.copy(color = Color.White))
                }
            }
        }
    }
}
