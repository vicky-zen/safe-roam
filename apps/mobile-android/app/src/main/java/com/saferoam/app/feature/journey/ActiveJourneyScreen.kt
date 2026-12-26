package com.saferoam.app.feature.journey

import com.saferoam.app.core.ui.AppLayout

import android.content.Context
import android.content.Intent
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Map
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material.icons.filled.Share
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.core.services.LocationTrackingService
import com.saferoam.app.core.ui.LoadingView
import com.saferoam.app.core.ui.PrimaryButton
import com.saferoam.app.core.ui.SafeToolbar
import com.saferoam.app.core.ui.SecondaryButton
import com.saferoam.app.data.remote.dto.SessionDetailResponse
import com.saferoam.app.theme.*
import com.google.android.gms.maps.model.CameraPosition
import com.google.android.gms.maps.model.LatLng
import com.google.maps.android.compose.GoogleMap
import com.google.maps.android.compose.MapUiSettings
import com.google.maps.android.compose.Marker
import com.google.maps.android.compose.MarkerState
import com.google.maps.android.compose.Polyline
import com.google.maps.android.compose.rememberCameraPositionState
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.core.content.ContextCompat
import kotlin.math.sqrt

@Composable
fun ActiveJourneyScreen(
    viewModel: JourneyViewModel,
    sessionId: String,
    onNavigateToShareJourney: (String) -> Unit,
    onNavigateBack: () -> Unit
) {
    val context = LocalContext.current
    val uiState by viewModel.uiState.collectAsState()
    val sosState by viewModel.sosState.collectAsState()

    // 1. Fetch details on start
    LaunchedEffect(sessionId) {
        viewModel.loadJourneyDetails(sessionId)
        val trackingIntent = Intent(context, LocationTrackingService::class.java).apply {
            action = LocationTrackingService.ACTION_START
            putExtra(LocationTrackingService.EXTRA_SESSION_ID, sessionId)
        }
        ContextCompat.startForegroundService(context, trackingIntent)
    }

    // 2. Shake-to-SOS Detection
    DisposableEffect(Unit) {
        val sensorManager = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
        val accelerometer = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
        
        val spikeTimes = ArrayDeque<Long>()
        var lastSpikeTime = 0L

        val sensorListener = object : SensorEventListener {
            override fun onSensorChanged(event: SensorEvent?) {
                if (event == null || event.sensor.type != Sensor.TYPE_ACCELEROMETER) return
                
                val x = event.values[0]
                val y = event.values[1]
                val z = event.values[2]

                val magnitude = sqrt(x * x + y * y + z * z)
                if (magnitude > 25.0f) {
                    val now = System.currentTimeMillis()
                    if (now - lastSpikeTime >= 250) {
                        lastSpikeTime = now
                        while (spikeTimes.isNotEmpty() && now - spikeTimes.first() > 1_500) spikeTimes.removeFirst()
                        spikeTimes.addLast(now)
                        if (spikeTimes.size >= 3) {
                            spikeTimes.clear()
                            Toast.makeText(context, "Shake detected! Triggering SOS...", Toast.LENGTH_SHORT).show()
                            viewModel.triggerSos(sessionId)
                        }
                    }
                }
            }

            override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
        }

        if (accelerometer != null) {
            sensorManager.registerListener(sensorListener, accelerometer, SensorManager.SENSOR_DELAY_UI)
        }

        onDispose {
            sensorManager.unregisterListener(sensorListener)
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Background)
            .padding(18.dp)
            ,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        

        when (val state = uiState) {
            is JourneyUiState.Loading -> LoadingView()
            is JourneyUiState.Error -> {
                Text(
                    text = "An error occurred: ${state.message}",
                    color = SafeRed,
                    modifier = Modifier.padding(24.dp)
                )
                Spacer(modifier = Modifier.height(16.dp))
                SecondaryButton(text = "Go Back", onClick = onNavigateBack)
            }
            is JourneyUiState.Active -> {
                ActiveJourneyContent(
                    session = state.sessionDetail,
                    sosActive = sosState,
                    onEndJourney = {
                        // Stop the foreground tracking service
                        val stopIntent = Intent(context, LocationTrackingService::class.java).apply {
                            action = LocationTrackingService.ACTION_STOP
                        }
                        context.stopService(stopIntent)
                        viewModel.endJourney(sessionId, onNavigateBack)
                    },
                    onSnooze = { minutes ->
                        viewModel.snoozeJourney(sessionId, minutes)
                        Toast.makeText(context, "Snoozed detour for $minutes minutes", Toast.LENGTH_SHORT).show()
                    },
                    onCheckin = {
                        viewModel.confirmCheckin(sessionId)
                        Toast.makeText(context, "Safe check-in confirmed!", Toast.LENGTH_SHORT).show()
                    },
                    onTriggerManualSos = {
                        viewModel.triggerSos(sessionId)
                    }
                )
            }
            else -> {}
        }
    }
}

@Composable
fun ActiveJourneyContent(
    session: SessionDetailResponse,
    sosActive: Boolean,
    onEndJourney: () -> Unit,
    onSnooze: (minutes: Int) -> Unit,
    onCheckin: () -> Unit,
    onTriggerManualSos: () -> Unit
) {
    Column(
        modifier = Modifier.fillMaxSize(),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Spacer(modifier = Modifier.height(16.dp))

        // ── Real MapLibre Map showing live journey route path ──
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(280.dp)
                .background(CardBg, RoundedCornerShape(16.dp))
                .border(1.dp, Border, RoundedCornerShape(16.dp))
                .clip(RoundedCornerShape(16.dp))
        ) {
            val originLat = session.route?.originLat?.toDoubleOrNull()
            val originLng = session.route?.originLng?.toDoubleOrNull()
            val destLat = session.route?.destLat?.toDoubleOrNull()
            val destLng = session.route?.destLng?.toDoubleOrNull()

            if (originLat == null || originLng == null || destLat == null || destLng == null) {
                Text(
                    text = "Journey coordinates are unavailable. Monitoring remains active.",
                    color = TextMuted,
                    modifier = Modifier.align(Alignment.Center).padding(24.dp),
                    textAlign = TextAlign.Center
                )
            } else if (LocalInspectionMode.current) {
                Box(modifier = Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surfaceContainerHighest), contentAlignment = Alignment.Center) {
                    com.saferoam.app.core.ui.SafeRoamMap()
                }
            } else {
                val cameraPositionState = rememberCameraPositionState {
                    position = CameraPosition.fromLatLngZoom(LatLng(originLat, originLng), 14f)
                }
                GoogleMap(
                    modifier = Modifier.fillMaxSize(),
                    cameraPositionState = cameraPositionState,
                    uiSettings = MapUiSettings(zoomControlsEnabled = false)
                ) {
                    Marker(
                        state = MarkerState(position = LatLng(originLat, originLng)),
                        title = "Start Location",
                        snippet = session.route?.originAddress
                    )
                    Marker(
                        state = MarkerState(position = LatLng(destLat, destLng)),
                        title = "Destination",
                        snippet = session.route?.destAddress
                    )

                    // Draw path polyline
                    val rawPolyline = session.route?.routePolyline
                    if (rawPolyline != null) {
                        val routePoints = com.saferoam.app.core.utils.PolylineDecoder.decode(rawPolyline)
                        Polyline(
                            points = routePoints,
                            color = MaterialTheme.colorScheme.tertiary,
                            width = 12f
                        )
                    } else {
                        // Fallback straight line
                        Polyline(
                            points = listOf(LatLng(originLat, originLng), LatLng(destLat, destLng)),
                            color = MaterialTheme.colorScheme.tertiary,
                            width = 12f
                        )
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(20.dp))

        // Status Card
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .background(CardBg, RoundedCornerShape(12.dp))
                .border(1.dp, Border, RoundedCornerShape(12.dp))
                .padding(16.dp)
        ) {
            Column {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "PROTECTION STATE",
                        style = MaterialTheme.typography.labelLarge.copy(color = SafeGreen)
                    )
                    Text(
                        text = "SECURED",
                        style = MaterialTheme.typography.labelMedium.copy(color = SafeGreen)
                    )
                }
                Spacer(modifier = Modifier.height(8.dp))
                Text(
                    text = "SafeRoam is passively monitoring your location path. Shake phone 3 times rapidly to trigger SOS.",
                    style = MaterialTheme.typography.bodyMedium.copy(color = TextMuted)
                )
            }
        }

        Spacer(modifier = Modifier.height(24.dp))

        // Giant SOS Trigger
        Box(
            modifier = Modifier
                .size(110.dp)
                .background(SafeRedGlow, CircleShape)
                .border(2.dp, SafeRed, CircleShape)
                .clip(CircleShape)
                .clickable { onTriggerManualSos() },
            contentAlignment = Alignment.Center
        ) {
            Text(
                text = if (sosActive) "ACTIVATING" else "TRIGGER\nSOS",
                style = MaterialTheme.typography.labelLarge.copy(
                    fontWeight = FontWeight.ExtraBold,
                    color = MaterialTheme.colorScheme.onBackground,
                    fontSize = 12.sp,
                    lineHeight = 14.sp
                ),
                textAlign = TextAlign.Center
            )
        }

        Spacer(modifier = Modifier.weight(1f))

        // Bottom Actions Grid
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Button(
                onClick = onCheckin,
                modifier = Modifier
                    .weight(1f)
                    .padding(end = 8.dp)
                    .height(52.dp),
                shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.buttonColors(containerColor = SafeGreen)
            ) {
                Text("I'M SAFE", color = Background, fontWeight = FontWeight.Bold)
            }

            Button(
                onClick = { onSnooze(15) },
                modifier = Modifier
                    .weight(1f)
                    .padding(horizontal = 4.dp)
                    .height(52.dp),
                shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.buttonColors(containerColor = SafeAmber)
            ) {
                Text("SNOOZE 15m", color = Background, fontWeight = FontWeight.Bold)
            }

            Button(
                onClick = onEndJourney,
                modifier = Modifier
                    .weight(1f)
                    .padding(start = 8.dp)
                    .height(52.dp),
                shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.buttonColors(containerColor = SafeRed)
            ) {
                Text("ARRIVED", color = TextPrimary, fontWeight = FontWeight.Bold)
            }
        }
        Spacer(modifier = Modifier.height(8.dp))
    }
}
