package com.saferoam.app.feature.zones

import com.saferoam.app.core.ui.AppLayout

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Flag
import androidx.compose.material.icons.filled.ThumbDown
import androidx.compose.material.icons.filled.ThumbUp
import androidx.compose.material.icons.filled.Warning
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
fun IncidentDetailsScreen(
    viewModel: ZonesViewModel,
    zoneId: String,
    onNavigateBack: () -> Unit
) {
    val zoneState by viewModel.selectedZone.collectAsState()

    LaunchedEffect(zoneId) {
        viewModel.fetchZoneDetails(zoneId)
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

        zoneState?.let { zone ->
            Icon(
                imageVector = Icons.Default.Warning,
                contentDescription = null,
                tint = SafeAmber,
                modifier = Modifier.size(64.dp)
            )

            Spacer(modifier = Modifier.height(16.dp))

            Text(
                text = zone.title ?: "",
                style = MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.Bold, color = Color.White)
            )

            Spacer(modifier = Modifier.height(8.dp))

            Box(
                modifier = Modifier
                    .background(SafeAmberGlow, RoundedCornerShape(4.dp))
                    .border(1.dp, SafeAmber, RoundedCornerShape(4.dp))
                    .padding(horizontal = 8.dp, vertical = 4.dp)
            ) {
                Text(
                    text = zone.category.uppercase(),
                    style = MaterialTheme.typography.labelSmall.copy(color = SafeAmber, fontWeight = FontWeight.Bold)
                )
            }

            Spacer(modifier = Modifier.height(24.dp))

            // Description Box
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, Border, RoundedCornerShape(12.dp)),
                colors = CardDefaults.cardColors(containerColor = CardBg),
                shape = RoundedCornerShape(12.dp)
            ) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Text(text = "REPORT DESCRIPTION", style = MaterialTheme.typography.labelSmall.copy(color = TextMuted), modifier = Modifier.padding(bottom = 8.dp))
                    Text(text = zone.description ?: "", style = MaterialTheme.typography.bodyLarge.copy(color = Color.White))
                    Spacer(modifier = Modifier.height(16.dp))
                    Text(text = "COORDINATES", style = MaterialTheme.typography.labelSmall.copy(color = TextMuted), modifier = Modifier.padding(bottom = 4.dp))
                    Text(text = "Lat: ${zone.lat}, Lng: ${zone.lng}", style = MaterialTheme.typography.bodySmall.copy(color = Color.White))
                }
            }

            Spacer(modifier = Modifier.height(32.dp))

            // Rating / Voting options
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(16.dp)
            ) {
                Button(
                    onClick = { viewModel.voteZone(zone.id, "upvote") },
                    modifier = Modifier.weight(1f).height(50.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = SafeGreenGlow),
                    shape = RoundedCornerShape(10.dp),
                    border = BorderStroke(1.dp, SafeGreen.copy(alpha = 0.3f))
                ) {
                    Icon(imageVector = Icons.Default.ThumbUp, contentDescription = null, tint = SafeGreen, modifier = Modifier.size(20.dp))
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(text = "AGREE", color = SafeGreen, fontWeight = FontWeight.Bold)
                }

                Button(
                    onClick = { viewModel.flagZone(zone.id, "spam", null) },
                    modifier = Modifier.weight(1f).height(50.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = SafeRedGlow),
                    shape = RoundedCornerShape(10.dp),
                    border = BorderStroke(1.dp, SafeRed.copy(alpha = 0.3f))
                ) {
                    Icon(imageVector = Icons.Default.Flag, contentDescription = null, tint = SafeRed, modifier = Modifier.size(20.dp))
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(text = "FLAG SPAM", color = SafeRed, fontWeight = FontWeight.Bold)
                }
            }
        } ?: run {
            Text(text = "Loading incident details...", color = TextMuted)
        }
    }
}
