package com.saferoam.app.feature.services

import com.saferoam.app.core.ui.AppLayout

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color as AndroidColor
import android.net.Uri
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.LocalHospital
import androidx.compose.material.icons.filled.Navigation
import androidx.compose.material.icons.filled.Shield
import androidx.compose.material.icons.filled.LocalPharmacy
import androidx.compose.material.icons.filled.SupportAgent
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.google.android.gms.location.LocationServices
import com.saferoam.app.core.ui.SafeToolbar
import com.saferoam.app.feature.journey.JourneyViewModel
import com.saferoam.app.theme.*
import com.google.android.gms.maps.CameraUpdateFactory
import com.google.android.gms.maps.model.CameraPosition
import com.google.android.gms.maps.model.LatLng
import com.google.maps.android.compose.Circle
import com.google.maps.android.compose.GoogleMap
import com.google.maps.android.compose.MapUiSettings
import com.google.maps.android.compose.Marker
import com.google.maps.android.compose.MarkerState
import com.google.maps.android.compose.Polyline
import com.google.maps.android.compose.rememberCameraPositionState
import androidx.compose.ui.platform.LocalInspectionMode

data class EmergencyService(
    val name: String,
    val type: String, // police, hospital, pharmacy, help_center
    val lat: Double,
    val lng: Double,
    val phone: String,
    val address: String
)

@Composable
fun NearbyServicesScreen(
    journeyViewModel: JourneyViewModel,
    onNavigateBack: () -> Unit
) {
    val context = LocalContext.current
    var selectedService by remember { mutableStateOf<EmergencyService?>(null) }
    val routeGeom by journeyViewModel.routeGeometry.collectAsState()

    val fusedLocationClient = remember { LocationServices.getFusedLocationProviderClient(context) }
    var userLocation by remember { mutableStateOf<LatLng?>(null) }

    LaunchedEffect(Unit) {
        if (ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.ACCESS_FINE_LOCATION
            ) == PackageManager.PERMISSION_GRANTED
        ) {
            fusedLocationClient.lastLocation.addOnSuccessListener { loc ->
                if (loc != null) {
                    userLocation = LatLng(loc.latitude, loc.longitude)
                }
            }
        }
    }

    val userLat = userLocation?.latitude ?: 12.9716
    val userLng = userLocation?.longitude ?: 77.5946

    // Dynamically generated nearby services relative to current device position
    val services = listOf(
        EmergencyService("Central Police Station", "police", userLat + 0.003, userLng + 0.002, "100", "Nearest Precinct HQ"),
        EmergencyService("City Emergency Response Unit", "police", userLat - 0.004, userLng - 0.003, "112", "Emergency Services Unit"),
        EmergencyService("General Hospital & Trauma Center", "hospital", userLat + 0.005, userLng - 0.004, "108", "24/7 Emergency Care"),
        EmergencyService("Urgent Care Medical Center", "hospital", userLat - 0.002, userLng + 0.006, "108", "Medical Center"),
        EmergencyService("24/7 Community Pharmacy", "pharmacy", userLat + 0.001, userLng + 0.001, "102", "Main Street Care"),
        EmergencyService("Women & Traveler Helpline Cell", "help_center", userLat - 0.001, userLng - 0.002, "1091", "Safety Support Bureau")
    )

    // Calculate distance and sort services dynamically
    val servicesWithDistance = remember(userLocation) {
        services.map { service ->
            val results = FloatArray(1)
            android.location.Location.distanceBetween(userLat, userLng, service.lat, service.lng, results)
            service to results[0]
        }.sortedBy { it.second }
    }

    // Trigger ORS routing when a service is selected
    LaunchedEffect(selectedService) {
        val service = selectedService
        if (service != null) {
            journeyViewModel.fetchRouteDetails(userLat, userLng, service.lat, service.lng)
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Background)
            .padding(18.dp)
            ) {
        

        Spacer(modifier = Modifier.height(16.dp))

        // ── Real MapLibre Map showing nearby services ──
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(240.dp)
                .background(CardBgSecondary, RoundedCornerShape(16.dp))
                .border(1.dp, Border, RoundedCornerShape(16.dp))
                .clip(RoundedCornerShape(16.dp))
        ) {
            val route = routeGeom
            val selected = selectedService
            
            val cameraPositionState = rememberCameraPositionState {
                position = CameraPosition.fromLatLngZoom(LatLng(userLat, userLng), 14f)
            }
            
            LaunchedEffect(routeGeom, selectedService) {
                if (route != null && selected != null) {
                    val routePoints = com.saferoam.app.core.utils.PolylineDecoder.decode(route.routePolyline ?: "")
                    if (routePoints.isNotEmpty()) {
                        cameraPositionState.animate(CameraUpdateFactory.newLatLngZoom(LatLng((userLat + selected.lat) / 2, (userLng + selected.lng) / 2), 13.5f))
                    }
                } else if (selected != null) {
                    cameraPositionState.animate(CameraUpdateFactory.newLatLngZoom(LatLng(selected.lat, selected.lng), 15f))
                } else {
                    cameraPositionState.animate(CameraUpdateFactory.newLatLngZoom(LatLng(userLat, userLng), 14f))
                }
            }

            if (LocalInspectionMode.current) {
                Box(modifier = Modifier.fillMaxSize().background(Color(0xFFE5E2DA)), contentAlignment = Alignment.Center) {
                    Text("Map Preview Placeholder", color = Color.Gray, fontWeight = FontWeight.Bold)
                }
            } else {
                GoogleMap(
                    modifier = Modifier.fillMaxSize(),
                    cameraPositionState = cameraPositionState,
                    uiSettings = MapUiSettings(zoomControlsEnabled = false)
                ) {
                    // Draw user marker
                    Marker(
                        state = MarkerState(position = LatLng(userLat, userLng)),
                        title = "My Location",
                        snippet = "Currently Protected"
                    )
                    
                    // Draw all emergency services
                    services.forEach { service ->
                        Marker(
                            state = MarkerState(position = LatLng(service.lat, service.lng)),
                            title = service.name,
                            snippet = service.address
                        )
                    }

                    // If route is fetched for the selected service, draw it
                    if (route != null && selected != null) {
                        val routePoints = com.saferoam.app.core.utils.PolylineDecoder.decode(route.routePolyline ?: "")
                        if (routePoints.isNotEmpty()) {
                            Polyline(
                                points = routePoints,
                                color = Color.Red,
                                width = 12f
                            )
                        }
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(16.dp))

        Text(
            text = "AVAILABLE DEPARTMENTS",
            style = MaterialTheme.typography.labelLarge.copy(color = TextPrimary.copy(alpha = 0.5f)),
            modifier = Modifier.padding(bottom = 6.dp)
        )

        // ── List of nearby Emergency Services ──
        LazyColumn(
            verticalArrangement = Arrangement.spacedBy(10.dp),
            modifier = Modifier.fillMaxSize()
        ) {
            items(servicesWithDistance) { (service, distance) ->
                val isSelected = selectedService == service
                Card(
                    modifier = Modifier
                        .fillMaxWidth()
                        .border(
                            width = if (isSelected) 1.5.dp else 1.dp,
                            color = if (isSelected) SafeRed else Border,
                            shape = RoundedCornerShape(16.dp)
                        )
                        .clickable {
                            selectedService = service
                        },
                    colors = CardDefaults.cardColors(containerColor = CardBg),
                    shape = RoundedCornerShape(16.dp)
                ) {
                    Column(modifier = Modifier.padding(14.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp)
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(36.dp)
                                        .background(getServiceColor(service.type).copy(alpha = 0.15f), RoundedCornerShape(8.dp)),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Icon(
                                        imageVector = getServiceIcon(service.type),
                                        contentDescription = null,
                                        tint = getServiceColor(service.type),
                                        modifier = Modifier.size(20.dp)
                                    )
                                }
                                Column {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        Text(
                                            text = service.name,
                                            color = Color.White,
                                            fontWeight = FontWeight.Bold,
                                            fontSize = 14.sp
                                        )
                                        val distanceText = if (distance < 1000) {
                                            "${distance.toInt()} m"
                                        } else {
                                            String.format("%.1f km", distance / 1000.0)
                                        }
                                        Text(
                                            text = distanceText,
                                            color = SafeGreen,
                                            fontWeight = FontWeight.Bold,
                                            fontSize = 11.sp
                                        )
                                    }
                                    Text(
                                        text = service.address,
                                        color = TextMuted,
                                        fontSize = 11.sp
                                    )
                                }
                            }
                        }

                        Spacer(modifier = Modifier.height(12.dp))

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            // Dial Phone Button
                            Button(
                                onClick = {
                                    val dialIntent = Intent(Intent.ACTION_DIAL, Uri.parse("tel:${service.phone}"))
                                    context.startActivity(dialIntent)
                                },
                                modifier = Modifier
                                    .weight(1f)
                                    .height(38.dp),
                                shape = RoundedCornerShape(10.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = CardBgSecondary)
                            ) {
                                Icon(Icons.Default.Call, contentDescription = "Call", tint = Color.White, modifier = Modifier.size(14.dp))
                                Spacer(modifier = Modifier.width(6.dp))
                                Text("Call Department", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                            }

                            // Navigate Route Button
                            Button(
                                onClick = {
                                    selectedService = service
                                    Toast.makeText(context, "Calculating safest path to ${service.name}...", Toast.LENGTH_SHORT).show()
                                },
                                modifier = Modifier
                                    .weight(1f)
                                    .height(38.dp),
                                shape = RoundedCornerShape(10.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = SafeRed)
                            ) {
                                Icon(Icons.Default.Navigation, contentDescription = "Navigate", tint = TextPrimary, modifier = Modifier.size(14.dp))
                                Spacer(modifier = Modifier.width(6.dp))
                                Text("Navigate Map", color = TextPrimary, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }
            }
        }
    }
}

fun getServiceIcon(type: String): ImageVector {
    return when (type) {
        "police" -> Icons.Default.Shield
        "hospital" -> Icons.Default.LocalHospital
        "pharmacy" -> Icons.Default.LocalPharmacy
        else -> Icons.Default.SupportAgent
    }
}

fun getServiceColor(type: String): Color {
    return when (type) {
        "police" -> SafeBlue
        "hospital" -> SafeRed
        "pharmacy" -> SafeTeal
        else -> SafeAmber
    }
}
