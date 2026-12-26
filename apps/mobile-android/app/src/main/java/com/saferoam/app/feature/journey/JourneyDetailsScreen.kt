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
                colors = TopAppBarDefaults.topAppBarColors(containerColor = Color(0xFFFAF9F6))
            )
        },
        containerColor = Color(0xFFFAF9F6)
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
                        modifier = Modifier.fillMaxSize().background(Color(0xFFE5E2DA)),
                        contentAlignment = Alignment.Center
                    ) {
                        com.saferoam.app.core.ui.SafeRoamMap()
                    }
                } else if (uiState.routePoints.isEmpty()) {
                    Box(modifier = Modifier.fillMaxSize().background(Color(0xFFE5E2DA)), contentAlignment = Alignment.Center) {
                        Text("No route coordinates were recorded for this journey.", color = Color.DarkGray)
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
                                color = Color(0xFF6B9B76),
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
                    colors = CardDefaults.cardColors(containerColor = Color.White.copy(alpha = 0.9f))
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(Icons.Default.PlayArrow, contentDescription = "Play", tint = Color.Black)
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(uiState.startTime, fontSize = 12.sp, color = Color.Gray)
                        Slider(
                            value = sliderValue,
                            onValueChange = { sliderValue = it },
                            modifier = Modifier.weight(1f).padding(horizontal = 8.dp),
                            colors = SliderDefaults.colors(
                                thumbColor = Color(0xFF386641),
                                activeTrackColor = Color(0xFF386641)
                            )
                        )
                        Text(uiState.endTime, fontSize = 12.sp, color = Color.Gray)
                    }
                }
            }

            Column(modifier = Modifier.padding(24.dp)) {
                // Trip Summary Card
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = Color(0xFFF3F2F0)),
                    elevation = CardDefaults.cardElevation(defaultElevation = 0.dp)
                ) {
                    Column(modifier = Modifier.padding(16.dp)) {
                        Text("Trip Summary", fontWeight = FontWeight.Bold, fontSize = 16.sp, color = Color.Black)
                        Spacer(modifier = Modifier.height(16.dp))
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Column {
                                Text("FROM", color = Color.Gray, fontSize = 12.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
                                Text(uiState.startLocation, color = Color.Black, fontSize = 14.sp)
                            }
                            Column {
                                Text("TO", color = Color.Gray, fontSize = 12.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
                                Text(uiState.endLocation, color = Color.Black, fontSize = 14.sp)
                            }
                        }
                        Spacer(modifier = Modifier.height(16.dp))
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Column {
                                Text("DISTANCE", color = Color.Gray, fontSize = 12.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
                                Text(uiState.distance, color = Color.Black, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                            }
                            Column {
                                Text("DURATION", color = Color.Gray, fontSize = 12.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
                                Text(uiState.duration, color = Color.Black, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                            }
                            Spacer(modifier = Modifier.width(32.dp))
                        }
                    }
                }

                Spacer(modifier = Modifier.height(32.dp))

                // Event Log Timeline
                Text("Event Log", fontWeight = FontWeight.Bold, fontSize = 18.sp, color = Color.Black)
                Spacer(modifier = Modifier.height(16.dp))

                uiState.events.forEachIndexed { index, event ->
                    Row(modifier = Modifier.fillMaxWidth()) {
                        // Timeline Line & Dot
                        Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.width(24.dp)) {
                            val dotColor = when(event.type) {
                                EventType.NORMAL -> Color(0xFFC8E6C9)
                                EventType.ANOMALY -> Color(0xFFE57373)
                                EventType.END -> Color(0xFF386641)
                            }
                            val borderColor = when(event.type) {
                                EventType.NORMAL -> Color(0xFF386641)
                                EventType.ANOMALY -> Color(0xFFD32F2F)
                                EventType.END -> Color(0xFF386641)
                            }

                            Box(modifier = Modifier.size(12.dp).background(dotColor, CircleShape).border(2.dp, borderColor, CircleShape))
                            if (index < uiState.events.size - 1) {
                                Box(modifier = Modifier.width(2.dp).height(if (event.description != null) 64.dp else 40.dp).background(Color(0xFFE0E0E0)))
                            }
                        }

                        Spacer(modifier = Modifier.width(16.dp))

                        // Event Details
                        Column(modifier = Modifier.weight(1f)) {
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text(event.title, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, color = Color.Black)
                                Text(event.time, color = Color.Gray, fontSize = 12.sp)
                            }

                            if (event.description != null && event.type == EventType.ANOMALY) {
                                Spacer(modifier = Modifier.height(8.dp))
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .background(Color(0xFFFBE9E9), RoundedCornerShape(8.dp))
                                        .border(1.dp, Color(0xFFFFCDD2), RoundedCornerShape(8.dp))
                                        .padding(12.dp)
                                ) {
                                    Text(event.description, color = Color(0xFFC62828), fontSize = 13.sp)
                                }
                            }
                            Spacer(modifier = Modifier.height(16.dp))
                        }
                    }
                }

                Spacer(modifier = Modifier.height(24.dp))

                // Notified Contacts
                Text("Notified Contacts", fontWeight = FontWeight.Bold, fontSize = 18.sp, color = Color.Black)
                Spacer(modifier = Modifier.height(12.dp))
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    border = BorderStroke(1.dp, Color(0xFFEEEEEE))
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
                                        modifier = Modifier.size(40.dp).background(Color(0xFFF3F2F0), CircleShape),
                                        contentAlignment = Alignment.Center
                                    ) {
                                        Text(contact.initial, fontWeight = FontWeight.Bold, color = Color.DarkGray)
                                    }
                                    Spacer(modifier = Modifier.width(16.dp))
                                    Text(contact.name, fontSize = 16.sp, fontWeight = FontWeight.Medium)
                                }
                                Icon(Icons.Default.CheckCircle, contentDescription = "Notified", tint = Color(0xFF386641))
                            }
                            if (index < uiState.notifiedContacts.size - 1) {
                                HorizontalDivider(color = Color(0xFFEEEEEE))
                            }
                        }
                    }
                }

                Spacer(modifier = Modifier.height(32.dp))

                // Captured Context
                Text("Captured Context", fontWeight = FontWeight.Bold, fontSize = 18.sp, color = Color.Black)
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
                                    .border(1.dp, Color.LightGray, RoundedCornerShape(12.dp)), // Needs dashed border typically, using solid here for simplicity
                                contentAlignment = Alignment.Center
                            ) {
                                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                    Icon(Icons.Default.Add, contentDescription = null, tint = Color.Gray)
                                    Spacer(modifier = Modifier.height(4.dp))
                                    Text(context.label, color = Color.Gray, fontSize = 12.sp)
                                }
                            }
                        } else {
                            Card(
                                modifier = Modifier.size(100.dp),
                                shape = RoundedCornerShape(12.dp),
                                colors = CardDefaults.cardColors(containerColor = Color(0xFFF3F2F0))
                            ) {
                                Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                        val icon = if (context.type == ContextType.IMAGE) Icons.Default.CameraAlt else Icons.Default.Mic
                                        Icon(icon, contentDescription = null, tint = Color.DarkGray, modifier = Modifier.size(32.dp))
                                        Spacer(modifier = Modifier.height(8.dp))
                                        Text(context.label, color = Color.Gray, fontSize = 12.sp, fontWeight = FontWeight.Medium)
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
                    border = BorderStroke(1.dp, Color.LightGray),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = Color.Black)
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
                    Text("Delete Journey Record", color = Color(0xFFD32F2F), fontSize = 15.sp, fontWeight = FontWeight.Medium)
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
