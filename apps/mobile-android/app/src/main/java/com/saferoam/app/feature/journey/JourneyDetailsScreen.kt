package com.saferoam.app.feature.journey

import androidx.compose.foundation.BorderStroke

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.android.gms.maps.model.CameraPosition
import com.google.android.gms.maps.model.LatLng
import com.google.maps.android.compose.*

data class JourneyDetailsUiState(
    val routePoints: List<LatLng> = emptyList(),
    val startLocation: String = "",
    val endLocation: String = "",
    val distance: String = "",
    val duration: String = "",
    val startTime: String = "",
    val endTime: String = "",
    val events: List<JourneyEvent> = emptyList(),
    val notifiedContacts: List<ContactNotification> = emptyList(),
    val capturedContexts: List<CapturedContext> = emptyList()
)

data class JourneyEvent(
    val title: String,
    val time: String,
    val type: EventType,
    val description: String? = null
)

enum class EventType { NORMAL, ANOMALY, END }

data class ContactNotification(val name: String, val initial: String)
data class CapturedContext(val type: ContextType, val label: String)
enum class ContextType { IMAGE, AUDIO, ADD_NOTE }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun JourneyDetailsScreen(
    uiState: JourneyDetailsUiState,
    onBackClick: () -> Unit,
    onShareClick: () -> Unit,
    onMoreOptionsClick: () -> Unit,
    onExportPdfClick: () -> Unit,
    onDeleteJourneyClick: () -> Unit
) {
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Journey Details", fontWeight = FontWeight.Medium, fontSize = 18.sp) },
                navigationIcon = {
                    IconButton(onClick = onBackClick) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back") }
                },
                actions = {
                    IconButton(onClick = onShareClick) { Icon(Icons.Outlined.Share, contentDescription = "Share") }
                    IconButton(onClick = onMoreOptionsClick) { Icon(Icons.Default.MoreVert, contentDescription = "More") }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background)
            )
        },
        containerColor = MaterialTheme.colorScheme.background
    ) { paddingValues ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(paddingValues)
                .verticalScroll(rememberScrollState())
        ) {
            // Header: Map Snapshot & Slider
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .aspectRatio(1.2f)
            ) {
                val cameraPositionState = rememberCameraPositionState {
                    uiState.routePoints.firstOrNull()?.let {
                        position = CameraPosition.fromLatLngZoom(it, 14f)
                    }
                }

                if (LocalInspectionMode.current) {
                    Box(
                        modifier = Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surfaceContainerHighest),
                        contentAlignment = Alignment.Center
                    ) {
                        com.saferoam.app.core.ui.SafeRoamMap()
                    }
                } else if (uiState.routePoints.isEmpty()) {
                    Box(
                        modifier = Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surfaceContainerHighest),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            "No route coordinates were recorded for this journey.",
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                } else {
                    GoogleMap(
                        modifier = Modifier.fillMaxSize(),
                        cameraPositionState = cameraPositionState,
                        uiSettings = MapUiSettings(zoomControlsEnabled = false, scrollGesturesEnabled = false)
                    ) {
                        if (uiState.routePoints.isNotEmpty()) {
                            Polyline(
                                points = uiState.routePoints,
                                color = MaterialTheme.colorScheme.secondary,
                                width = 10f
                            )
                        }
                    }
                }

                // Playback Slider overlay
                var sliderValue by remember { mutableStateOf(1f) }
                Card(
                    modifier = Modifier
                        .fillMaxWidth()
                        .align(Alignment.BottomCenter)
                        .padding(16.dp),
                    shape = RoundedCornerShape(12.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface.copy(alpha = 0.94f))
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(Icons.Default.PlayArrow, contentDescription = "Play", tint = MaterialTheme.colorScheme.onSurface)
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(uiState.startTime, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Slider(
                            value = sliderValue,
                            onValueChange = { sliderValue = it },
                            modifier = Modifier.weight(1f).padding(horizontal = 8.dp),
                            colors = SliderDefaults.colors(
                                thumbColor = MaterialTheme.colorScheme.secondary,
                                activeTrackColor = MaterialTheme.colorScheme.secondary
                            )
                        )
                        Text(uiState.endTime, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }

            Column(modifier = Modifier.padding(24.dp)) {
                // Trip Summary Card
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                    elevation = CardDefaults.cardElevation(defaultElevation = 0.dp)
                ) {
                    Column(modifier = Modifier.padding(16.dp)) {
                        Text("Trip Summary", fontWeight = FontWeight.Bold, fontSize = 16.sp, color = MaterialTheme.colorScheme.onSurface)
                        Spacer(modifier = Modifier.height(16.dp))
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Column {
                                Text("FROM", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
                                Text(uiState.startLocation, color = MaterialTheme.colorScheme.onSurface, fontSize = 14.sp)
                            }
                            Column {
                                Text("TO", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
                                Text(uiState.endLocation, color = MaterialTheme.colorScheme.onSurface, fontSize = 14.sp)
                            }
                        }
                        Spacer(modifier = Modifier.height(16.dp))
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Column {
                                Text("DISTANCE", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
                                Text(uiState.distance, color = MaterialTheme.colorScheme.onSurface, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                            }
                            Column {
                                Text("DURATION", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
                                Text(uiState.duration, color = MaterialTheme.colorScheme.onSurface, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                            }
                            Spacer(modifier = Modifier.width(32.dp))
                        }
                    }
                }

                Spacer(modifier = Modifier.height(32.dp))

                // Event Log Timeline
                Text("Event Log", fontWeight = FontWeight.Bold, fontSize = 18.sp, color = MaterialTheme.colorScheme.onBackground)
                Spacer(modifier = Modifier.height(16.dp))

                uiState.events.forEachIndexed { index, event ->
                    Row(modifier = Modifier.fillMaxWidth()) {
                        // Timeline Line & Dot
                        Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.width(24.dp)) {
                            val dotColor = when(event.type) {
                                EventType.NORMAL -> MaterialTheme.colorScheme.secondaryContainer
                                EventType.ANOMALY -> MaterialTheme.colorScheme.errorContainer
                                EventType.END -> MaterialTheme.colorScheme.secondary
                            }
                            val borderColor = when(event.type) {
                                EventType.NORMAL -> MaterialTheme.colorScheme.secondary
                                EventType.ANOMALY -> MaterialTheme.colorScheme.error
                                EventType.END -> MaterialTheme.colorScheme.secondary
                            }

                            Box(modifier = Modifier.size(12.dp).background(dotColor, CircleShape).border(2.dp, borderColor, CircleShape))
                            if (index < uiState.events.size - 1) {
                                Box(modifier = Modifier.width(2.dp).height(if (event.description != null) 64.dp else 40.dp).background(MaterialTheme.colorScheme.outline))
                            }
                        }

                        Spacer(modifier = Modifier.width(16.dp))

                        // Event Details
                        Column(modifier = Modifier.weight(1f)) {
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text(event.title, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, color = MaterialTheme.colorScheme.onBackground)
                                Text(event.time, color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp)
                            }

                            if (event.description != null && event.type == EventType.ANOMALY) {
                                Spacer(modifier = Modifier.height(8.dp))
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .background(MaterialTheme.colorScheme.errorContainer, RoundedCornerShape(8.dp))
                                        .border(1.dp, MaterialTheme.colorScheme.error.copy(alpha = 0.4f), RoundedCornerShape(8.dp))
                                        .padding(12.dp)
                                ) {
                                    Text(event.description, color = MaterialTheme.colorScheme.onErrorContainer, fontSize = 13.sp)
                                }
                            }
                            Spacer(modifier = Modifier.height(16.dp))
                        }
                    }
                }

                Spacer(modifier = Modifier.height(24.dp))

                // Notified Contacts
                Text("Notified Contacts", fontWeight = FontWeight.Bold, fontSize = 18.sp, color = MaterialTheme.colorScheme.onBackground)
                Spacer(modifier = Modifier.height(12.dp))
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
                ) {
                    Column {
                        uiState.notifiedContacts.forEachIndexed { index, contact ->
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(16.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Box(
                                        modifier = Modifier.size(40.dp).background(MaterialTheme.colorScheme.surfaceVariant, CircleShape),
                                        contentAlignment = Alignment.Center
                                    ) {
                                        Text(contact.initial, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    }
                                    Spacer(modifier = Modifier.width(16.dp))
                                    Text(contact.name, fontSize = 16.sp, fontWeight = FontWeight.Medium, color = MaterialTheme.colorScheme.onSurface)
                                }
                                Icon(Icons.Default.CheckCircle, contentDescription = "Notified", tint = MaterialTheme.colorScheme.secondary)
                            }
                            if (index < uiState.notifiedContacts.size - 1) {
                                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                            }
                        }
                    }
                }

                Spacer(modifier = Modifier.height(32.dp))

                // Captured Context
                Text("Captured Context", fontWeight = FontWeight.Bold, fontSize = 18.sp, color = MaterialTheme.colorScheme.onBackground)
                Spacer(modifier = Modifier.height(12.dp))
                Row(
                    modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    uiState.capturedContexts.forEach { context ->
                        if (context.type == ContextType.ADD_NOTE) {
                            Box(
                                modifier = Modifier
                                    .size(100.dp)
                                    .background(Color.Transparent, RoundedCornerShape(12.dp))
                                    .border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(12.dp)),
                                contentAlignment = Alignment.Center
                            ) {
                                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                    Icon(Icons.Default.Add, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                                    Spacer(modifier = Modifier.height(4.dp))
                                    Text(context.label, color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp)
                                }
                            }
                        } else {
                            Card(
                                modifier = Modifier.size(100.dp),
                                shape = RoundedCornerShape(12.dp),
                                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)
                            ) {
                                Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                        val icon = if (context.type == ContextType.IMAGE) Icons.Default.CameraAlt else Icons.Default.Mic
                                        Icon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(32.dp))
                                        Spacer(modifier = Modifier.height(8.dp))
                                        Text(context.label, color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp, fontWeight = FontWeight.Medium)
                                    }
                                }
                            }
                        }
                    }
                }

                Spacer(modifier = Modifier.height(48.dp))

                // Bottom Actions
                OutlinedButton(
                    onClick = onExportPdfClick,
                    modifier = Modifier.fillMaxWidth().height(56.dp),
                    shape = RoundedCornerShape(28.dp),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.onBackground)
                ) {
                    Icon(Icons.Default.PictureAsPdf, contentDescription = null)
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("Export PDF Report", fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                }

                Spacer(modifier = Modifier.height(16.dp))

                TextButton(
                    onClick = onDeleteJourneyClick,
                    modifier = Modifier.align(Alignment.CenterHorizontally)
                ) {
                    Text("Delete Journey Record", color = MaterialTheme.colorScheme.error, fontSize = 15.sp, fontWeight = FontWeight.Medium)
                }
                
                Spacer(modifier = Modifier.height(24.dp))
            }
        }
    }
}

@Preview(showBackground = true)
@Composable
fun JourneyDetailsScreenPreview() {
    val sampleState = JourneyDetailsUiState(
        routePoints = listOf(LatLng(40.7580, -73.9855), LatLng(40.7527, -73.9772)),
        startLocation = "124 Maple Street",
        endLocation = "789 River Walk",
        distance = "2.4 mi",
        duration = "42 min",
        startTime = "18:42",
        endTime = "20:15",
        events = listOf(
            JourneyEvent("Journey Started", "18:42", EventType.NORMAL),
            JourneyEvent("Prolonged Stop Detected", "19:15", EventType.ANOMALY, "Device remained stationary for > 10 mins near Washington Square Park."),
            JourneyEvent("Journey Resumed", "19:28", EventType.NORMAL),
            JourneyEvent("Journey Completed", "20:15", EventType.END)
        ),
        notifiedContacts = listOf(
            ContactNotification("Sarah Jenkins", "S"),
            ContactNotification("Mom", "M")
        ),
        capturedContexts = listOf(
            CapturedContext(ContextType.IMAGE, "19:15"),
            CapturedContext(ContextType.AUDIO, "0:45"),
            CapturedContext(ContextType.ADD_NOTE, "+ Add Note")
        )
    )

    MaterialTheme {
        JourneyDetailsScreen(
            uiState = sampleState,
            onBackClick = {},
            onShareClick = {},
            onMoreOptionsClick = {},
            onExportPdfClick = {},
            onDeleteJourneyClick = {}
        )
    }
}
