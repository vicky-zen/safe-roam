package com.saferoam.app.feature.zones

import com.saferoam.app.core.ui.AppLayout

import android.Manifest
import android.content.pm.PackageManager
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Map
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.core.ui.CustomTextField
import com.google.android.gms.maps.CameraUpdateFactory
import com.google.android.gms.location.LocationServices
import com.google.android.gms.maps.model.CameraPosition
import com.google.android.gms.maps.model.LatLng
import com.google.maps.android.compose.Circle
import com.google.maps.android.compose.GoogleMap
import com.google.maps.android.compose.MapUiSettings
import com.google.maps.android.compose.Marker
import com.google.maps.android.compose.MarkerState
import com.google.maps.android.compose.rememberCameraPositionState
import androidx.compose.ui.platform.LocalInspectionMode
import com.saferoam.app.core.ui.PrimaryButton
import com.saferoam.app.core.ui.SafeToolbar
import com.saferoam.app.data.local.entity.SafeZone
import com.saferoam.app.theme.*
import androidx.core.content.ContextCompat

@Composable
fun SafeZonesScreen(
    viewModel: ZonesViewModel,
    onNavigateBack: () -> Unit
) {
    val context = LocalContext.current
    val safeZones by viewModel.localSafeZones.collectAsState()

    var zoneName by remember { mutableStateOf("") }
    var zoneRadius by remember { mutableStateOf(200.0) } // Default 200m
    var selectedLat by remember { mutableStateOf<Double?>(null) }
    var selectedLng by remember { mutableStateOf<Double?>(null) }

    LaunchedEffect(Unit) {
        viewModel.fetchLocalSafeZones()
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED) {
            LocationServices.getFusedLocationProviderClient(context).lastLocation.addOnSuccessListener { location ->
                if (location != null && selectedLat == null && selectedLng == null) {
                    selectedLat = location.latitude
                    selectedLng = location.longitude
                }
            }
        }
    }
    LaunchedEffect(safeZones) {
        if (selectedLat == null || selectedLng == null) {
            safeZones.firstOrNull()?.let { zone ->
                selectedLat = zone.latitude
                selectedLng = zone.longitude
            }
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Background)
            .padding(18.dp)
            ) {
        

        Spacer(modifier = Modifier.height(16.dp))

        // ── Map view for selecting coordinates ──
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(220.dp)
                .background(CardBgSecondary, RoundedCornerShape(16.dp))
                .border(1.dp, Border, RoundedCornerShape(16.dp))
                .clip(RoundedCornerShape(16.dp))
        ) {
            val selectedPoint = if (selectedLat != null && selectedLng != null) LatLng(selectedLat!!, selectedLng!!) else null
            val initialPoint = selectedPoint ?: safeZones.firstOrNull()?.let { LatLng(it.latitude, it.longitude) }
            val cameraPositionState = rememberCameraPositionState {
                initialPoint?.let { position = CameraPosition.fromLatLngZoom(it, 14f) }
            }
            
            LaunchedEffect(selectedPoint) {
                selectedPoint?.let { cameraPositionState.animate(CameraUpdateFactory.newLatLngZoom(it, 14.5f)) }
            }

            if (LocalInspectionMode.current) {
                Box(modifier = Modifier.fillMaxSize().background(Color(0xFFE5E2DA)), contentAlignment = Alignment.Center) {
                    com.saferoam.app.core.ui.SafeRoamMap()
                }
            } else if (selectedPoint == null && safeZones.isEmpty()) {
                Text(
                    "Current location is unavailable. Enable precise location, or select an existing safe place.",
                    color = TextMuted,
                    modifier = Modifier.align(Alignment.Center).padding(24.dp)
                )
            } else {
                GoogleMap(
                    modifier = Modifier.fillMaxSize(),
                    cameraPositionState = cameraPositionState,
                    uiSettings = MapUiSettings(zoomControlsEnabled = false)
                ) {
                    // Draw selected location pin
                    selectedPoint?.let { point ->
                        Marker(state = MarkerState(position = point), title = "Selected Location", snippet = "Radius: ${zoneRadius.toInt()}m")
                        Circle(center = point, radius = zoneRadius, strokeColor = Color.Green, strokeWidth = 2f, fillColor = Color.Green.copy(alpha = 0.2f))
                    }

                    // Draw other already saved zones
                    safeZones.forEach { zone ->
                        Marker(
                            state = MarkerState(position = LatLng(zone.latitude, zone.longitude)),
                            title = zone.name,
                            snippet = "Saved Safe Zone"
                        )
                        Circle(
                            center = LatLng(zone.latitude, zone.longitude),
                            radius = zone.radiusMeters,
                            strokeColor = Color.Blue,
                            strokeWidth = 2f,
                            fillColor = Color.Blue.copy(alpha = 0.2f)
                        )
                    }
                }
            }

            // Overlay indicator
            Box(
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .padding(8.dp)
                    .background(CardBg.copy(alpha = 0.8f), RoundedCornerShape(8.dp))
                    .border(1.dp, Border, RoundedCornerShape(8.dp))
                    .padding(horizontal = 8.dp, vertical = 4.dp)
            ) {
                Text(
                    text = "Tap list item to center map",
                    color = SafeGreen,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold
                )
            }
        }

        Spacer(modifier = Modifier.height(16.dp))

        // ── Form to create new Safe Zone ──
        Card(
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, Border, RoundedCornerShape(16.dp)),
            colors = CardDefaults.cardColors(containerColor = CardBg),
            shape = RoundedCornerShape(16.dp)
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("ADD NEW SAFE LOCATION", color = SafeGreen, fontWeight = FontWeight.Bold, fontSize = 11.sp)
                
                CustomTextField(
                    value = zoneName,
                    onValueChange = { zoneName = it },
                    label = "Zone Name (e.g. Home, Office, school)"
                )

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "Boundary Radius: ${zoneRadius.toInt()}m",
                        color = Color.White,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Medium
                    )
                    Slider(
                        value = zoneRadius.toFloat(),
                        onValueChange = { zoneRadius = it.toDouble() },
                        valueRange = 100f..1000f,
                        modifier = Modifier.weight(1f).padding(start = 16.dp),
                        colors = SliderDefaults.colors(
                            thumbColor = SafeGreen,
                            activeTrackColor = SafeGreen,
                            inactiveTrackColor = Border
                        )
                    )
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    PrimaryButton(
                        text = "SAVE LOCATION",
                        onClick = {
                            val lat = selectedLat
                            val lng = selectedLng
                            if (zoneName.isNotBlank() && lat != null && lng != null) {
                                viewModel.addSafeZone(zoneName, lat, lng, zoneRadius)
                                Toast.makeText(context, "Safe zone saved!", Toast.LENGTH_SHORT).show()
                                zoneName = ""
                            } else if (lat == null || lng == null) {
                                Toast.makeText(context, "Wait for a precise location before saving", Toast.LENGTH_SHORT).show()
                            } else {
                                Toast.makeText(context, "Please enter a location name", Toast.LENGTH_SHORT).show()
                            }
                        },
                        modifier = Modifier.weight(1f)
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(16.dp))

        Text(
            text = "SAVED SAFE PLACES",
            style = MaterialTheme.typography.labelLarge.copy(color = TextPrimary.copy(alpha = 0.5f)),
            modifier = Modifier.padding(bottom = 6.dp)
        )

        // ── List of Saved Safe Zones ──
        LazyColumn(
            verticalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.fillMaxSize()
        ) {
            items(safeZones) { zone ->
                Card(
                    modifier = Modifier
                        .fillMaxWidth()
                        .border(1.dp, Border, RoundedCornerShape(12.dp))
                        .clickable {
                            selectedLat = zone.latitude
                            selectedLng = zone.longitude
                            zoneRadius = zone.radiusMeters
                        },
                    colors = CardDefaults.cardColors(containerColor = CardBgSecondary),
                    shape = RoundedCornerShape(12.dp)
                ) {
                    Row(
                        modifier = Modifier.padding(14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(36.dp)
                                    .background(SafeGreenGlow, RoundedCornerShape(8.dp)),
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(
                                    imageVector = Icons.Default.LocationOn,
                                    contentDescription = null,
                                    tint = SafeGreen,
                                    modifier = Modifier.size(20.dp)
                                )
                            }
                            Column {
                                Text(
                                    text = zone.name,
                                    color = Color.White,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 14.sp
                                )
                                Text(
                                    text = "Radius: ${zone.radiusMeters.toInt()}m | Coords: ${String.format("%.4f", zone.latitude)}, ${String.format("%.4f", zone.longitude)}",
                                    color = TextMuted,
                                    fontSize = 11.sp
                                )
                            }
                        }

                        IconButton(onClick = {
                            viewModel.deleteSafeZone(zone)
                            Toast.makeText(context, "Safe zone deleted", Toast.LENGTH_SHORT).show()
                        }) {
                            Icon(
                                imageVector = Icons.Default.Delete,
                                contentDescription = "Delete",
                                tint = SafeRed
                            )
                        }
                    }
                }
            }
        }
    }
}
