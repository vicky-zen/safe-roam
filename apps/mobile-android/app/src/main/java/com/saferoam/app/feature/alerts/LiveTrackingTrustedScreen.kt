package com.saferoam.app.feature.alerts

import com.saferoam.app.core.ui.AppLayout

import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Done
import androidx.compose.material.icons.filled.Map
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.core.ui.SafeToolbar
import com.saferoam.app.theme.*

@Composable
fun LiveTrackingTrustedScreen(
    viewModel: AlertViewModel,
    token: String,
    onNavigateBack: () -> Unit
) {
    val context = LocalContext.current
    val trackingState by viewModel.trackingUiState.collectAsState()

    LaunchedEffect(token) {
        viewModel.fetchEmergencyByToken(token)
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Background)
            .padding(18.dp)
            .verticalScroll(rememberScrollState()),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        

        Spacer(modifier = Modifier.height(16.dp))

        when (val state = trackingState) {
            is TrackingUiState.Idle -> {
                Text(text = "Initializing location sync...", color = TextMuted)
            }
            is TrackingUiState.Loading -> {
                CircularProgressIndicator(color = SafeRed)
            }
            is TrackingUiState.Error -> {
                Text(text = "Tracking session invalid: ${state.message}", color = SafeRed, textAlign = TextAlign.Center)
            }
            is TrackingUiState.Success -> {
                val emergency = state.emergency

                // Flashing Banner
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(SafeRedGlow, RoundedCornerShape(10.dp))
                        .border(1.dp, SafeRed.copy(alpha = 0.3f), RoundedCornerShape(10.dp))
                        .padding(16.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(imageVector = Icons.Default.Phone, contentDescription = null, tint = SafeRed)
                    Column {
                        Text(text = "ACTIVE LOCATION SHARING", style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold, color = SafeRed))
                        Text(text = "Tracking real-time pings for ${emergency.userName}.", style = MaterialTheme.typography.bodySmall.copy(color = Color.White))
                    }
                }

                Spacer(modifier = Modifier.height(16.dp))

                // Map canvas placeholder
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
                        Text(text = "${emergency.userName}'s Real-Time Route", style = MaterialTheme.typography.bodyMedium.copy(color = Color.White, fontWeight = FontWeight.Bold))
                        Text(text = "Latitude: ${emergency.lastLat ?: "N/A"}, Longitude: ${emergency.lastLng ?: "N/A"}", style = MaterialTheme.typography.bodySmall.copy(color = TextMuted))
                    }
                }

                Spacer(modifier = Modifier.height(16.dp))

                // Emergency Stats details card
                Card(
                    modifier = Modifier
                        .fillMaxWidth()
                        .border(1.dp, Border, RoundedCornerShape(12.dp)),
                    colors = CardDefaults.cardColors(containerColor = CardBg),
                    shape = RoundedCornerShape(12.dp)
                ) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text(text = "Alert Category", style = MaterialTheme.typography.bodyMedium.copy(color = TextMuted))
                            Text(text = emergency.alertType.replace("_", " ").uppercase(), style = MaterialTheme.typography.bodyMedium.copy(color = Color.White, fontWeight = FontWeight.Bold))
                        }

                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text(text = "Severity Tier", style = MaterialTheme.typography.bodyMedium.copy(color = TextMuted))
                            Text(text = emergency.severity.uppercase(), style = MaterialTheme.typography.bodyMedium.copy(color = SafeRed, fontWeight = FontWeight.Bold))
                        }

                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text(text = "Escalation Level", style = MaterialTheme.typography.bodyMedium.copy(color = TextMuted))
                            Text(text = "Level ${emergency.escalationLevel}", style = MaterialTheme.typography.bodyMedium.copy(color = SafeAmber, fontWeight = FontWeight.Bold))
                        }

                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text(text = "Triggered At", style = MaterialTheme.typography.bodyMedium.copy(color = TextMuted))
                            Text(text = emergency.triggeredAt.replace("T", " ").substringBefore("."), style = MaterialTheme.typography.bodyMedium.copy(color = Color.White))
                        }
                    }
                }

                Spacer(modifier = Modifier.height(24.dp))

                // Actions buttons
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(16.dp)
                ) {
                    Button(
                        onClick = {
                            viewModel.acknowledgeEmergency(token, "Trusted Circle", "acknowledged") {
                                Toast.makeText(context, "Acknowledge recorded successfully.", Toast.LENGTH_SHORT).show()
                                onNavigateBack()
                            }
                        },
                        modifier = Modifier
                            .weight(1f)
                            .height(50.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = SafeGreenGlow),
                        shape = RoundedCornerShape(10.dp),
                        border = BorderStroke(1.dp, SafeGreen.copy(alpha = 0.3f))
                    ) {
                        Icon(imageVector = Icons.Default.Done, contentDescription = null, tint = SafeGreen, modifier = Modifier.size(20.dp))
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(text = "ACKNOWLEDGE", color = SafeGreen, fontWeight = FontWeight.Bold)
                    }

                    Button(
                        onClick = {
                            val callIntent = Intent(Intent.ACTION_DIAL, Uri.parse("tel:112"))
                            context.startActivity(callIntent)
                        },
                        modifier = Modifier
                            .weight(1f)
                            .height(50.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = SafeRedGlow),
                        shape = RoundedCornerShape(10.dp),
                        border = BorderStroke(1.dp, SafeRed.copy(alpha = 0.3f))
                    ) {
                        Icon(imageVector = Icons.Default.Phone, contentDescription = null, tint = SafeRed, modifier = Modifier.size(20.dp))
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(text = "CALL POLICE", color = SafeRed, fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }
}
