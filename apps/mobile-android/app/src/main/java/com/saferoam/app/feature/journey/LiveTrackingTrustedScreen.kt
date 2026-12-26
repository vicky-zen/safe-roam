package com.saferoam.app.feature.journey

import android.content.Intent
import android.net.Uri
import androidx.compose.animation.core.*
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.BatteryFull
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.Map
import androidx.compose.material.icons.filled.SignalCellular4Bar
import androidx.compose.material.icons.filled.WarningAmber
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.android.gms.maps.model.CameraPosition
import com.google.android.gms.maps.model.LatLng
import com.google.maps.android.compose.*
import com.saferoam.app.core.ui.AppSpacing

data class LiveTrackingUiState(
    val contactName: String = "",
    val contactInitial: String = "",
    val isEmergencyActive: Boolean = false,
    val emergencySubtitle: String = "",
    val lastUpdated: String = "",
    val eta: String = "",
    val batteryLevel: String = "",
    val signalStrength: String = "",
    val currentLocation: LatLng? = null,
    val destinationLocation: LatLng? = null,
    val polylinePoints: List<LatLng> = emptyList(),
    val phoneNumber: String = "",
    val mapsUrl: String = ""
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LiveTrackingTrustedScreen(
    uiState: LiveTrackingUiState,
    onAcknowledgeAlert: () -> Unit
) {
    val context = LocalContext.current
    val cameraPositionState = rememberCameraPositionState {
        uiState.currentLocation?.let {
            position = CameraPosition.fromLatLngZoom(it, 14f)
        }
    }

    Box(modifier = Modifier.fillMaxSize()) {
        // Map Background
        if (LocalInspectionMode.current) {
            Box(
                modifier = Modifier.fillMaxSize().background(Color(0xFFE5E2DA)),
                contentAlignment = Alignment.Center
            ) {
                com.saferoam.app.core.ui.SafeRoamMap()
            }
        } else if (uiState.currentLocation == null) {
            Box(modifier = Modifier.fillMaxSize().background(Color(0xFFE5E2DA)), contentAlignment = Alignment.Center) {
                Text("Waiting for the traveller's first location ping.", color = Color.DarkGray)
            }
        } else {
            GoogleMap(
                modifier = Modifier.fillMaxSize(),
                cameraPositionState = cameraPositionState,
                uiSettings = MapUiSettings(zoomControlsEnabled = false)
            ) {
                if (uiState.polylinePoints.isNotEmpty()) {
                    Polyline(
                        points = uiState.polylinePoints,
                        color = Color(0xFF6B9B76),
                        width = 12f
                    )
                }

                uiState.currentLocation?.let { location ->
                    MarkerComposable(state = MarkerState(position = location)) {
                        Box(
                            modifier = Modifier
                                .size(48.dp)
                                .background(Color(0x33E8354A), CircleShape)
                                .padding(12.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .background(SafeRed, CircleShape)
                            )
                        }
                    }
                }
            }
        }

        // Top Overlays Column
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .align(Alignment.TopCenter)
                .padding(top = AppSpacing.Space16, start = AppSpacing.Space16, end = AppSpacing.Space16),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            // Emergency Alert Card
            if (uiState.isEmergencyActive) {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = Color(0xFFFBE9E9)),
                    elevation = CardDefaults.cardElevation(defaultElevation = 8.dp)
                ) {
                    Column(modifier = Modifier.padding(16.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Default.WarningAmber, contentDescription = null, tint = Color(0xFFC62828))
                            Spacer(modifier = Modifier.width(8.dp))
                            Text(
                                text = "Emergency alert triggered",
                                color = Color(0xFFC62828),
                                fontSize = 18.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                        Spacer(modifier = Modifier.height(8.dp))
                        Text(
                            text = uiState.emergencySubtitle,
                            color = Color(0xFF333333),
                            fontSize = 14.sp,
                            lineHeight = 20.sp
                        )
                        Spacer(modifier = Modifier.height(16.dp))
                        Button(
                            onClick = onAcknowledgeAlert,
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(48.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFC62828)),
                            shape = RoundedCornerShape(24.dp)
                        ) {
                            Text("Acknowledge Alert", color = Color.White, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }

            // Status Pill
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(32.dp),
                colors = CardDefaults.cardColors(containerColor = Color(0xFFFAF9F6)),
                elevation = CardDefaults.cardElevation(defaultElevation = 4.dp)
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(
                            modifier = Modifier
                                .size(40.dp)
                                .background(Color(0xFFC8E6C9), CircleShape),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = uiState.contactInitial,
                                color = Color(0xFF2E5A36),
                                fontWeight = FontWeight.Bold,
                                fontSize = 18.sp
                            )
                        }
                        Spacer(modifier = Modifier.width(12.dp))
                        Column {
                            Text(
                                text = "TRACKING",
                                color = Color.Gray,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                letterSpacing = 1.sp
                            )
                            Text(
                                text = uiState.contactName,
                                color = Color.Black,
                                fontSize = 16.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                    }

                    // Blinking Live Indicator (respects Android reduced-motion setting)
                    val animatorsEnabled = remember {
                        runCatching { android.animation.ValueAnimator.areAnimatorsEnabled() }.getOrDefault(true)
                    }
                    val alpha = if (animatorsEnabled) {
                        val infiniteTransition = rememberInfiniteTransition(label = "BlinkingDot")
                        val animated by infiniteTransition.animateFloat(
                            initialValue = 0.2f,
                            targetValue = 1f,
                            animationSpec = infiniteRepeatable(
                                animation = tween(800, easing = LinearEasing),
                                repeatMode = RepeatMode.Reverse
                            ),
                            label = "AlphaAnimation"
                        )
                        animated
                    } else {
                        1f
                    }

                    Surface(
                        color = Color(0xFFF3F2F0),
                        shape = RoundedCornerShape(16.dp)
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(8.dp)
                                    .alpha(alpha)
                                    .background(Color.Red, CircleShape)
                            )
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(
                                text = "Live",
                                color = Color.DarkGray,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Medium
                            )
                        }
                    }
                }
            }
        }

        // Bottom Sheet Card
        Card(
            modifier = Modifier
                .fillMaxWidth()
                .align(Alignment.BottomCenter),
            shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp),
            colors = CardDefaults.cardColors(containerColor = Color(0xFFFAF9F6)),
            elevation = CardDefaults.cardElevation(defaultElevation = 16.dp)
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 24.dp, vertical = 16.dp)
            ) {
                // Drag handle
                Box(
                    modifier = Modifier
                        .width(40.dp)
                        .height(4.dp)
                        .clip(RoundedCornerShape(2.dp))
                        .background(Color.LightGray)
                        .align(Alignment.CenterHorizontally)
                )

                Spacer(modifier = Modifier.height(24.dp))

                // ETA Header Row
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.Bottom
                ) {
                    Column {
                        Text(
                            text = "En Route Home",
                            color = Color.Black,
                            fontSize = 22.sp,
                            fontWeight = FontWeight.Bold
                        )
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(
                            text = "Updated ${uiState.lastUpdated}",
                            color = Color.Gray,
                            fontSize = 14.sp
                        )
                    }
                    Column(horizontalAlignment = Alignment.End) {
                        Text(
                            text = uiState.eta,
                            color = Color(0xFF386641),
                            fontSize = 28.sp,
                            fontWeight = FontWeight.Bold
                        )
                        Text(
                            text = "Est. Arrival",
                            color = Color.Gray,
                            fontSize = 12.sp
                        )
                    }
                }

                Spacer(modifier = Modifier.height(24.dp))

                // Device Status Row
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    // Battery Card
                    Card(
                        modifier = Modifier.weight(1f),
                        colors = CardDefaults.cardColors(containerColor = Color(0xFFF3F2F0)),
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Row(
                            modifier = Modifier.padding(16.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(Icons.Default.BatteryFull, contentDescription = null, tint = Color.DarkGray)
                            Spacer(modifier = Modifier.width(12.dp))
                            Column {
                                Text("Battery", color = Color.Gray, fontSize = 12.sp)
                                Text(uiState.batteryLevel, color = Color.Black, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                            }
                        }
                    }

                    // Signal Card
                    Card(
                        modifier = Modifier.weight(1f),
                        colors = CardDefaults.cardColors(containerColor = Color(0xFFF3F2F0)),
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Row(
                            modifier = Modifier.padding(16.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(Icons.Default.SignalCellular4Bar, contentDescription = null, tint = Color.DarkGray)
                            Spacer(modifier = Modifier.width(12.dp))
                            Column {
                                Text("Signal", color = Color.Gray, fontSize = 12.sp)
                                Text(uiState.signalStrength, color = Color.Black, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }

                Spacer(modifier = Modifier.height(24.dp))

                // Actions
                Button(
                    onClick = {
                        if (uiState.mapsUrl.isNotEmpty()) {
                            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(uiState.mapsUrl))
                            context.startActivity(intent)
                        }
                    },
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(56.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF1A1A1A)),
                    shape = RoundedCornerShape(28.dp)
                ) {
                    Icon(Icons.Default.Map, contentDescription = null, tint = Color.White)
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("Open in Google Maps", color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                }

                Spacer(modifier = Modifier.height(12.dp))

                Button(
                    onClick = {
                        if (uiState.phoneNumber.isNotEmpty()) {
                            val intent = Intent(Intent.ACTION_DIAL, Uri.parse("tel:${uiState.phoneNumber}"))
                            context.startActivity(intent)
                        }
                    },
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(56.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFF3F2F0)),
                    shape = RoundedCornerShape(28.dp)
                ) {
                    Icon(Icons.Default.Call, contentDescription = null, tint = Color.Black)
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("Call ${uiState.contactName.substringBefore(" ")}", color = Color.Black, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                }
                
                Spacer(modifier = Modifier.height(16.dp))
            }
        }
    }
}

@Preview(showBackground = true)
@Composable
fun LiveTrackingTrustedScreenPreview() {
    val sampleState = LiveTrackingUiState(
        contactName = "Sarah Jenkins",
        contactInitial = "S",
        isEmergencyActive = true,
        emergencySubtitle = "Sarah's device initiated an SOS.\nLocation tracking is active.",
        lastUpdated = "just now",
        eta = "12 min",
        batteryLevel = "85%",
        signalStrength = "Strong",
        currentLocation = LatLng(40.7580, -73.9855),
        destinationLocation = LatLng(40.7527, -73.9772),
        polylinePoints = listOf(
            LatLng(40.7580, -73.9855),
            LatLng(40.7550, -73.9800),
            LatLng(40.7527, -73.9772)
        ),
        phoneNumber = "5550199",
        mapsUrl = "geo:0,0?q=40.7580,-73.9855"
    )

    MaterialTheme {
        LiveTrackingTrustedScreen(
            uiState = sampleState,
            onAcknowledgeAlert = {}
        )
    }
}
