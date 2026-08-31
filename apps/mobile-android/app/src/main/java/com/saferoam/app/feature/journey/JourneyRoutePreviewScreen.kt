package com.saferoam.app.feature.journey

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.DirectionsWalk
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Security
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.android.gms.maps.model.CameraPosition
import com.google.android.gms.maps.model.LatLng
import com.google.maps.android.compose.*
import com.saferoam.app.core.ui.AppSpacing

data class RoutePreviewUiState(
    val originName: String = "",
    val destinationName: String = "",
    val originLocation: LatLng? = null,
    val destinationLocation: LatLng? = null,
    val polylinePoints: List<LatLng> = emptyList(),
    val estimatedTime: String = "",
    val distance: String = "",
    val arrivalTime: String = "",
    val safeZonesCount: Int = 0
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun JourneyRoutePreviewScreen(
    uiState: RoutePreviewUiState,
    onBackClick: () -> Unit,
    onCloseClick: () -> Unit,
    onStartTravelClick: () -> Unit,
    onEditRouteClick: () -> Unit
) {
    val cameraPositionState = rememberCameraPositionState {
        position = CameraPosition.fromLatLngZoom(
            uiState.originLocation ?: LatLng(40.32, -74.52), 13f
        )
    }

    Box(modifier = Modifier.fillMaxSize()) {
        // Map Background (Top Half)
        if (LocalInspectionMode.current) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .fillMaxHeight(0.55f)
                    .background(Color(0xFFE5E2DA)),
                contentAlignment = Alignment.Center
            ) {
                com.saferoam.app.core.ui.SafeRoamMap(
                    latitude = uiState.originLocation?.latitude ?: 40.32,
                    longitude = uiState.originLocation?.longitude ?: -74.52,
                )
            }
        } else {
            GoogleMap(
                modifier = Modifier
                    .fillMaxWidth()
                    .fillMaxHeight(0.55f),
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

                uiState.originLocation?.let { location ->
                    MarkerComposable(state = MarkerState(position = location)) {
                        Box(
                            modifier = Modifier
                                .size(20.dp)
                                .background(Color(0xFF386641), CircleShape)
                                .padding(4.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .background(Color.White, CircleShape)
                            )
                        }
                    }
                }

                uiState.destinationLocation?.let { location ->
                    Marker(
                        state = MarkerState(position = location),
                        title = uiState.destinationName
                    )
                }
            }
        }

        // Top Actions (Back & Close)
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = AppSpacing.Space16, start = AppSpacing.Space16, end = AppSpacing.Space16),
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            SmallFloatingActionButton(
                onClick = onBackClick,
                containerColor = Color.White,
                contentColor = Color.Black,
                shape = CircleShape
            ) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
            }
            SmallFloatingActionButton(
                onClick = onCloseClick,
                containerColor = Color.White,
                contentColor = Color.Black,
                shape = CircleShape
            ) {
                Icon(Icons.Default.Close, contentDescription = "Close")
            }
        }

        // Bottom Sheet Card
        Card(
            modifier = Modifier
                .fillMaxWidth()
                .fillMaxHeight(0.5f)
                .align(Alignment.BottomCenter),
            shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp),
            colors = CardDefaults.cardColors(containerColor = Color(0xFFFAF9F6)),
            elevation = CardDefaults.cardElevation(defaultElevation = 16.dp)
        ) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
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

                // Vertical Stepper
                RouteStepper(
                    origin = uiState.originName,
                    destination = uiState.destinationName
                )

                Spacer(modifier = Modifier.height(24.dp))

                // 3-Column Data Row
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    MetricItem(label = "Est. Time", value = uiState.estimatedTime)
                    MetricItem(label = "Distance", value = uiState.distance)
                    MetricItem(label = "Arrival", value = uiState.arrivalTime)
                }

                Spacer(modifier = Modifier.height(24.dp))

                // Safe Zones Banner
                if (uiState.safeZonesCount > 0) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(Color(0xFFE8F5E9), RoundedCornerShape(12.dp))
                            .border(1.dp, Color(0xFFC8E6C9), RoundedCornerShape(12.dp))
                            .padding(16.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = Icons.Default.Security,
                            contentDescription = "Safe Zones",
                            tint = Color(0xFF386641)
                        )
                        Spacer(modifier = Modifier.width(12.dp))
                        Text(
                            text = "This route passes through ${uiState.safeZonesCount} safe zones.",
                            color = Color(0xFF2E5A36),
                            style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Medium)
                        )
                    }
                }

                Spacer(modifier = Modifier.weight(1f))

                // Action Buttons
                Button(
                    onClick = onStartTravelClick,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(56.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF1A1A1A)),
                    shape = RoundedCornerShape(28.dp)
                ) {
                    Icon(Icons.AutoMirrored.Filled.DirectionsWalk, contentDescription = null, tint = Color.White)
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("Start Safe Travel", color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                }

                Spacer(modifier = Modifier.height(12.dp))

                OutlinedButton(
                    onClick = onEditRouteClick,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(56.dp),
                    shape = RoundedCornerShape(28.dp),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = Color.Black),
                    border = androidx.compose.foundation.BorderStroke(1.dp, Color.LightGray)
                ) {
                    Text("Edit Route", fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                }
                
                Spacer(modifier = Modifier.height(16.dp))
            }
        }
    }
}

@Composable
fun RouteStepper(origin: String, destination: String) {
    Row(modifier = Modifier.fillMaxWidth()) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier.width(24.dp)
        ) {
            // Origin Dot
            Box(
                modifier = Modifier
                    .size(16.dp)
                    .background(Color.White, CircleShape)
                    .border(4.dp, Color(0xFF9E9E9E), CircleShape)
            )
            // Connecting Line
            Box(
                modifier = Modifier
                    .width(2.dp)
                    .height(32.dp)
                    .background(Color(0xFFE0E0E0))
            )
            // Destination Dot
            Box(
                modifier = Modifier
                    .size(16.dp)
                    .background(Color(0xFF386641), CircleShape)
            )
        }

        Spacer(modifier = Modifier.width(16.dp))

        Column(verticalArrangement = Arrangement.SpaceBetween, modifier = Modifier.height(64.dp)) {
            Text(
                text = origin,
                color = Color.Black,
                fontSize = 16.sp,
                fontWeight = FontWeight.Medium
            )
            Text(
                text = destination,
                color = Color.Black,
                fontSize = 16.sp,
                fontWeight = FontWeight.Medium
            )
        }
    }
}

@Composable
fun MetricItem(label: String, value: String) {
    Column(horizontalAlignment = Alignment.Start) {
        Text(
            text = label,
            color = Color.Gray,
            fontSize = 12.sp,
            fontWeight = FontWeight.Normal
        )
        Spacer(modifier = Modifier.height(4.dp))
        Text(
            text = value,
            color = Color.Black,
            fontSize = 18.sp,
            fontWeight = FontWeight.Bold
        )
    }
}

@Preview(showBackground = true)
@Composable
fun JourneyRoutePreviewScreenPreview() {
    val sampleState = RoutePreviewUiState(
        originName = "1428 Elm Street",
        destinationName = "Grand Central Terminal",
        originLocation = LatLng(40.7580, -73.9855),
        destinationLocation = LatLng(40.7527, -73.9772),
        polylinePoints = listOf(
            LatLng(40.7580, -73.9855),
            LatLng(40.7550, -73.9800),
            LatLng(40.7527, -73.9772)
        ),
        estimatedTime = "24 min",
        distance = "1.2 miles",
        arrivalTime = "10:42 PM",
        safeZonesCount = 2
    )

    MaterialTheme {
        JourneyRoutePreviewScreen(
            uiState = sampleState,
            onBackClick = {},
            onCloseClick = {},
            onStartTravelClick = {},
            onEditRouteClick = {}
        )
    }
}
