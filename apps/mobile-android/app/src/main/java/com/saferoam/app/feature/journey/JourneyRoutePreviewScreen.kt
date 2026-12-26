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
                    .background(MaterialTheme.colorScheme.surfaceContainerHighest),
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
                        color = MaterialTheme.colorScheme.secondary,
                        width = 12f
                    )
                }

                uiState.originLocation?.let { location ->
                    MarkerComposable(state = MarkerState(position = location)) {
                        Box(
                            modifier = Modifier
                                .size(20.dp)
                                .background(MaterialTheme.colorScheme.secondary, CircleShape)
                                .padding(4.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .background(MaterialTheme.colorScheme.surface, CircleShape)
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
                containerColor = MaterialTheme.colorScheme.surface,
                contentColor = MaterialTheme.colorScheme.onSurface,
                shape = CircleShape
            ) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
            }
            SmallFloatingActionButton(
                onClick = onCloseClick,
                containerColor = MaterialTheme.colorScheme.surface,
                contentColor = MaterialTheme.colorScheme.onSurface,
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
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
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
                        .background(MaterialTheme.colorScheme.outline)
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
                            .background(MaterialTheme.colorScheme.secondaryContainer, RoundedCornerShape(12.dp))
                            .border(1.dp, MaterialTheme.colorScheme.secondary.copy(alpha = 0.4f), RoundedCornerShape(12.dp))
                            .padding(16.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = Icons.Default.Security,
                            contentDescription = "Safe Zones",
                            tint = MaterialTheme.colorScheme.secondary
                        )
                        Spacer(modifier = Modifier.width(12.dp))
                        Text(
                            text = "This route passes through ${uiState.safeZonesCount} safe zones.",
                            color = MaterialTheme.colorScheme.onSecondaryContainer,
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
                    colors = ButtonDefaults.buttonColors(
                        containerColor = MaterialTheme.colorScheme.primary,
                        contentColor = MaterialTheme.colorScheme.onPrimary
                    ),
                    shape = RoundedCornerShape(28.dp)
                ) {
                    Icon(Icons.AutoMirrored.Filled.DirectionsWalk, contentDescription = null, tint = MaterialTheme.colorScheme.onPrimary)
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("Start Safe Travel", color = MaterialTheme.colorScheme.onPrimary, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                }

                Spacer(modifier = Modifier.height(12.dp))

                OutlinedButton(
                    onClick = onEditRouteClick,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(56.dp),
                    shape = RoundedCornerShape(28.dp),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.onSurface),
                    border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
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
                    .background(MaterialTheme.colorScheme.surface, CircleShape)
                    .border(4.dp, MaterialTheme.colorScheme.onSurfaceVariant, CircleShape)
            )
            // Connecting Line
            Box(
                modifier = Modifier
                    .width(2.dp)
                    .height(32.dp)
                    .background(MaterialTheme.colorScheme.outline)
            )
            // Destination Dot
            Box(
                modifier = Modifier
                    .size(16.dp)
                    .background(MaterialTheme.colorScheme.secondary, CircleShape)
            )
        }

        Spacer(modifier = Modifier.width(16.dp))

        Column(verticalArrangement = Arrangement.SpaceBetween, modifier = Modifier.height(64.dp)) {
            Text(
                text = origin,
                color = MaterialTheme.colorScheme.onSurface,
                fontSize = 16.sp,
                fontWeight = FontWeight.Medium
            )
            Text(
                text = destination,
                color = MaterialTheme.colorScheme.onSurface,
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
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            fontSize = 12.sp,
            fontWeight = FontWeight.Normal
        )
        Spacer(modifier = Modifier.height(4.dp))
        Text(
            text = value,
            color = MaterialTheme.colorScheme.onSurface,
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
