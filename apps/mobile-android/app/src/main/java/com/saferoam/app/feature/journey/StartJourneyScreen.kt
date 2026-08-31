package com.saferoam.app.feature.journey

import android.Manifest
import android.content.pm.PackageManager
import android.widget.Toast
import androidx.compose.ui.res.stringResource
import com.saferoam.app.R

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.DirectionsWalk
import androidx.compose.material.icons.filled.DirectionsBus
import androidx.compose.material.icons.filled.DirectionsCar
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.MyLocation
import androidx.compose.material.icons.filled.Place
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.google.android.gms.location.LocationServices
import com.google.android.gms.maps.CameraUpdateFactory
import com.google.android.gms.maps.model.CameraPosition
import com.google.android.gms.maps.model.LatLng
import com.google.android.gms.maps.model.LatLngBounds
import com.google.maps.android.compose.*

import com.saferoam.app.core.ui.AppLayout
import com.saferoam.app.theme.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import kotlinx.coroutines.launch

enum class TransportMode { CAR, WALKING, TRANSIT }

@Composable
fun StartJourneyScreen(
    viewModel: JourneyViewModel,
    onBackClick: () -> Unit,
    onNavigateToActiveJourney: (String) -> Unit,
    onCancelClick: () -> Unit = onBackClick
) {
    val context = LocalContext.current
    val coroutineScope = rememberCoroutineScope()
    
    // Local form states
    var searchQuery by remember { mutableStateOf("") }
    var lastSearchedQuery by remember { mutableStateOf("") }
    var transportMode by remember { mutableStateOf(TransportMode.WALKING) }
    var isSharingJourney by remember { mutableStateOf(false) }
    var selectedDestination by remember { mutableStateOf<LatLng?>(null) }
    var destinationAddress by remember { mutableStateOf("") }
    var showSearchResults by remember { mutableStateOf(false) }
    
    // Debounced search logic
    LaunchedEffect(searchQuery) {
        if (searchQuery.isNotBlank() && searchQuery != lastSearchedQuery) {
            kotlinx.coroutines.delay(500)
            lastSearchedQuery = searchQuery
            viewModel.searchDestination(searchQuery)
            showSearchResults = true
        } else if (searchQuery.isBlank()) {
            showSearchResults = false
            lastSearchedQuery = ""
        }
    }
    
    // Location tracking
    val fusedLocationClient = remember { LocationServices.getFusedLocationProviderClient(context) }
    var currentLocation by remember { mutableStateOf<LatLng?>(null) }
    
    LaunchedEffect(Unit) {
        if (ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.ACCESS_FINE_LOCATION
            ) == PackageManager.PERMISSION_GRANTED
        ) {
            fusedLocationClient.lastLocation.addOnSuccessListener { loc ->
                if (loc != null) {
                    currentLocation = LatLng(loc.latitude, loc.longitude)
                }
            }
        }
    }

    // API state hooks
    val searchResults by viewModel.searchResults.collectAsState()
    val routeGeometry by viewModel.routeGeometry.collectAsState()
    val uiState by viewModel.uiState.collectAsState()

    // Polyline decoding
    val polylinePoints = remember(routeGeometry) {
        val polyline = routeGeometry?.routePolyline
        if (!polyline.isNullOrBlank()) {
            com.saferoam.app.core.utils.PolylineDecoder.decode(polyline)
        } else {
            emptyList()
        }
    }

    val cameraPositionState = rememberCameraPositionState {
        currentLocation?.let {
            position = CameraPosition.fromLatLngZoom(it, 14f)
        }
    }

    // Animate camera to user's location when first loaded
    LaunchedEffect(currentLocation) {
        currentLocation?.let { loc ->
            cameraPositionState.animate(CameraUpdateFactory.newLatLngZoom(loc, 15f))
        }
    }

    // Animate camera to fit route bounds showing BOTH start and end locations
    LaunchedEffect(currentLocation, selectedDestination) {
        val current = currentLocation
        val dest = selectedDestination
        if (current != null && dest != null) {
            val builder = LatLngBounds.Builder()
            builder.include(current)
            builder.include(dest)
            coroutineScope.launch {
                try {
                    cameraPositionState.animate(
                        CameraUpdateFactory.newLatLngBounds(builder.build(), 120)
                    )
                } catch (e: Exception) {
                    // Fallback to center point
                    val centerLat = (current.latitude + dest.latitude) / 2
                    val centerLng = (current.longitude + dest.longitude) / 2
                    cameraPositionState.animate(
                        CameraUpdateFactory.newLatLngZoom(LatLng(centerLat, centerLng), 13f)
                    )
                }
            }
        }
    }

    // Format expected duration (e.g. "24 min")
    val estimatedArrival = remember(routeGeometry) {
        val seconds = routeGeometry?.expectedDurationS
        if (seconds != null) {
            val mins = seconds / 60
            if (mins < 60) {
                "$mins min"
            } else {
                val hrs = mins / 60
                val remainingMins = mins % 60
                "${hrs}h ${remainingMins}m"
            }
        } else {
            ""
        }
    }

    // Calculate arrival clock time based on distance/mode (e.g. "Arrive 8:12 PM")
    val arrivalTimeText = remember(routeGeometry, transportMode) {
        val durationSeconds = routeGeometry?.expectedDurationS
        if (durationSeconds != null && durationSeconds > 0) {
            val calendar = java.util.Calendar.getInstance()
            calendar.add(java.util.Calendar.SECOND, durationSeconds)
            val sdf = java.text.SimpleDateFormat("h:mm a", java.util.Locale.getDefault())
            sdf.format(calendar.time)
        } else {
            // Fallback estimation using distance
            val distance = routeGeometry?.distanceMeters ?: 0
            if (distance > 0) {
                val speedMps = when (transportMode) {
                    TransportMode.CAR -> 13.8f // 50 km/h
                    TransportMode.WALKING -> 1.4f // 5 km/h
                    TransportMode.TRANSIT -> 6.9f // 25 km/h
                }
                val estSeconds = (distance / speedMps).toInt()
                val calendar = java.util.Calendar.getInstance()
                calendar.add(java.util.Calendar.SECOND, estSeconds)
                val sdf = java.text.SimpleDateFormat("h:mm a", java.util.Locale.getDefault())
                sdf.format(calendar.time)
            } else {
                ""
            }
        }
    }

    val isLoading = uiState is JourneyUiState.Loading

    AppLayout(
        title = stringResource(id = R.string.journey_start_journey_title),
        onBackClick = onBackClick,
        isLoading = isLoading
    ) { paddingValues ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(Background)
                .verticalScroll(rememberScrollState())
                .padding(start = 16.dp, end = 16.dp, bottom = 16.dp, top = 0.dp)
        ) {
            // 1. Where to go search field (Standalone, no Card wrapper!)
            OutlinedTextField(
                value = searchQuery,
                onValueChange = {
                    searchQuery = it
                },
                modifier = Modifier.fillMaxWidth(),
                placeholder = { Text(stringResource(id = R.string.journey_where_to), color = TextMuted) },
                leadingIcon = { Icon(Icons.Default.Search, contentDescription = null, tint = TextMuted) },
                shape = RoundedCornerShape(12.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    unfocusedContainerColor = CardBg,
                    focusedContainerColor = CardBg,
                    unfocusedBorderColor = Border,
                    focusedBorderColor = SafeRed,
                    focusedTextColor = Color.White,
                    unfocusedTextColor = Color.White
                ),
                singleLine = true
            )

            Spacer(modifier = Modifier.height(10.dp))

            // 2. Search Results Suggestion List (Floating style dropdown under search input)
            if (showSearchResults && searchResults.isNotEmpty()) {
                Card(
                    modifier = Modifier
                        .fillMaxWidth()
                        .border(1.dp, Border, RoundedCornerShape(12.dp)),
                    colors = CardDefaults.cardColors(containerColor = CardBgSecondary),
                    shape = RoundedCornerShape(12.dp)
                ) {
                    Column(modifier = Modifier.padding(6.dp)) {
                        searchResults.take(5).forEachIndexed { idx, result ->
                            if (idx > 0) HorizontalDivider(color = Border.copy(alpha = 0.5f))
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable {
                                        searchQuery = result.name
                                        lastSearchedQuery = result.name
                                        selectedDestination = LatLng(result.lat, result.lon)
                                        destinationAddress = result.displayName ?: result.name
                                        showSearchResults = false
                                        
                                        currentLocation?.let { current ->
                                            viewModel.fetchRouteDetails(
                                                current.latitude, current.longitude,
                                                result.lat, result.lon
                                            )
                                        }
                                    }
                                    .padding(vertical = 10.dp, horizontal = 12.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                // Maps Suggestion Circle Icon
                                Box(
                                    modifier = Modifier
                                        .size(32.dp)
                                        .background(Border, CircleShape),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Icon(
                                        imageVector = Icons.Default.Place,
                                        contentDescription = null,
                                        tint = SafeRed,
                                        modifier = Modifier.size(16.dp)
                                    )
                                }
                                Spacer(modifier = Modifier.width(12.dp))
                                Column {
                                    Text(
                                        text = result.name,
                                        color = Color.White,
                                        fontWeight = FontWeight.Bold,
                                        fontSize = 13.5.sp
                                    )
                                    result.displayName?.let {
                                        Text(
                                            text = it,
                                            color = TextMuted,
                                            fontSize = 11.sp,
                                            maxLines = 1,
                                            overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
                Spacer(modifier = Modifier.height(16.dp))
            }

            // 3. Header BELOW "Where to go" input
            Text(
                text = "ROUTE PREVIEW",
                style = MaterialTheme.typography.labelLarge.copy(
                    color = TextPrimary.copy(alpha = 0.5f),
                    letterSpacing = 1.sp
                ),
                modifier = Modifier.padding(top = 8.dp, bottom = 8.dp)
            )

            // Google Map View Card
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(280.dp)
                    .border(1.dp, Border, RoundedCornerShape(16.dp)),
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(containerColor = CardBg)
            ) {
                Box(modifier = Modifier.fillMaxSize()) {
                    if (LocalInspectionMode.current) {
                        Box(
                            modifier = Modifier.fillMaxSize().background(Color(0xFFE5E2DA)),
                            contentAlignment = Alignment.Center
                        ) {
                            com.saferoam.app.core.ui.SafeRoamMap()
                        }
                    } else if (currentLocation == null) {
                        Text(
                            "Waiting for precise device location. Check location permission and GPS.",
                            color = TextMuted,
                            textAlign = TextAlign.Center,
                            modifier = Modifier.align(Alignment.Center).padding(24.dp)
                        )
                    } else {
                        GoogleMap(
                            modifier = Modifier.fillMaxSize(),
                            cameraPositionState = cameraPositionState,
                            properties = MapProperties(isMyLocationEnabled = currentLocation != null),
                            uiSettings = MapUiSettings(zoomControlsEnabled = false, myLocationButtonEnabled = false)
                        ) {
                            // Polyline Route Direction (between current location & destination)
                            if (polylinePoints.isNotEmpty()) {
                                Polyline(
                                    points = polylinePoints,
                                    color = SafeRed,
                                    width = 10f
                                )
                            }

                            // Current Location fallback blue pulse marker
                            if (currentLocation != null && !showSearchResults) {
                                MarkerComposable(
                                    state = MarkerState(position = currentLocation!!)
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .size(22.dp)
                                            .background(SafeBlue.copy(alpha = 0.2f), CircleShape)
                                            .border(1.5.dp, Color.White, CircleShape)
                                            .padding(4.dp)
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .fillMaxSize()
                                                .background(SafeBlue, CircleShape)
                                        )
                                    }
                                }
                            }

                            // Destination Marker
                            selectedDestination?.let { destination ->
                                Marker(
                                    state = MarkerState(position = destination),
                                    title = destinationAddress.ifBlank { "Destination" }
                                )
                            }
                        }
                    }

                    // Go to current location button
                    FloatingActionButton(
                        onClick = {
                            currentLocation?.let { loc ->
                                coroutineScope.launch {
                                    cameraPositionState.animate(CameraUpdateFactory.newLatLngZoom(loc, 15.5f))
                                }
                            } ?: Toast.makeText(context, "Locating GPS...", Toast.LENGTH_SHORT).show()
                        },
                        modifier = Modifier
                            .align(Alignment.BottomEnd)
                            .padding(12.dp)
                            .size(40.dp),
                        containerColor = CardBgSecondary,
                        contentColor = Color.White,
                        shape = CircleShape
                    ) {
                        Icon(
                            imageVector = Icons.Default.MyLocation,
                            contentDescription = "Center Location",
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(20.dp))

            // Controls Form Card
            Text(
                text = "JOURNEY OPTIONS",
                style = MaterialTheme.typography.labelLarge.copy(
                    color = TextPrimary.copy(alpha = 0.5f),
                    letterSpacing = 1.sp
                ),
                modifier = Modifier.padding(bottom = 8.dp)
            )

            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, Border, RoundedCornerShape(16.dp)),
                colors = CardDefaults.cardColors(containerColor = CardBg),
                shape = RoundedCornerShape(16.dp)
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(16.dp)
                ) {
                    // Transport Mode Chips
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        TransportChip(
                            text = stringResource(id = R.string.journey_car),
                            icon = Icons.Default.DirectionsCar,
                            isSelected = transportMode == TransportMode.CAR,
                            onClick = { transportMode = TransportMode.CAR },
                            modifier = Modifier.weight(1f)
                        )
                        TransportChip(
                            text = stringResource(id = R.string.journey_walking),
                            icon = Icons.AutoMirrored.Filled.DirectionsWalk,
                            isSelected = transportMode == TransportMode.WALKING,
                            onClick = { transportMode = TransportMode.WALKING },
                            modifier = Modifier.weight(1f)
                        )
                        TransportChip(
                            text = stringResource(id = R.string.journey_transit),
                            icon = Icons.Default.DirectionsBus,
                            isSelected = transportMode == TransportMode.TRANSIT,
                            onClick = { transportMode = TransportMode.TRANSIT },
                            modifier = Modifier.weight(1f)
                        )
                    }

                    Spacer(modifier = Modifier.height(16.dp))

                    // Arrival Time Info
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(CardBgSecondary, RoundedCornerShape(12.dp))
                            .border(1.dp, Border, RoundedCornerShape(12.dp))
                            .padding(16.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Default.Schedule, contentDescription = null, tint = TextMuted)
                            Spacer(modifier = Modifier.width(8.dp))
                            Text(stringResource(id = R.string.journey_arrival_time), color = TextPrimary)
                        }
                        
                        val displayArrival = remember(estimatedArrival, arrivalTimeText) {
                            if (estimatedArrival.isNotBlank() && arrivalTimeText.isNotBlank()) {
                                "$estimatedArrival (Arrive $arrivalTimeText)"
                            } else if (estimatedArrival.isNotBlank()) {
                                estimatedArrival
                            } else {
                                "-- min"
                            }
                        }
                        
                        Text(
                            text = displayArrival,
                            color = SafeRed,
                            fontWeight = FontWeight.Bold,
                            fontSize = 13.5.sp
                        )
                    }

                    Spacer(modifier = Modifier.height(20.dp))

                    // Share Journey Toggle
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(stringResource(id = R.string.journey_share_journey), color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                            Text("Guardian will receive live location link", color = TextMuted, fontSize = 11.sp)
                        }
                        Switch(
                            checked = isSharingJourney,
                            onCheckedChange = { isSharingJourney = it },
                            colors = SwitchDefaults.colors(
                                checkedThumbColor = Color.White,
                                checkedTrackColor = SafeGreen,
                                uncheckedThumbColor = TextMuted,
                                uncheckedTrackColor = CardBgSecondary
                            )
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(24.dp))

            // Primary Action Button
            Button(
                onClick = {
                    val dest = selectedDestination
                    val current = currentLocation
                    if (dest != null && current != null) {
                        viewModel.startJourney(
                            originLat = current.latitude,
                            originLng = current.longitude,
                            originAddress = "My Location",
                            destLat = dest.latitude,
                            destLng = dest.longitude,
                            destAddress = destinationAddress,
                            transportMode = transportMode.name.lowercase(),
                            onStarted = onNavigateToActiveJourney
                        )
                    } else {
                        Toast.makeText(context, "Please select a destination first.", Toast.LENGTH_SHORT).show()
                    }
                },
                modifier = Modifier
                    .fillMaxWidth()
                    .height(50.dp),
                colors = ButtonDefaults.buttonColors(containerColor = SafeRed),
                shape = RoundedCornerShape(25.dp)
            ) {
                Text(stringResource(id = R.string.journey_start_monitoring), color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            }

            Spacer(modifier = Modifier.height(12.dp))

            // Cancel Button
            TextButton(
                onClick = onCancelClick,
                modifier = Modifier.align(Alignment.CenterHorizontally)
            ) {
                Text(stringResource(id = R.string.journey_cancel), color = TextMuted, fontSize = 14.sp)
            }
        }
    }
}

@Composable
fun TransportChip(
    text: String,
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    isSelected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val backgroundColor = if (isSelected) SafeGreenGlow else CardBgSecondary
    val contentColor = if (isSelected) SafeGreen else TextMuted
    val borderColor = if (isSelected) SafeGreen.copy(alpha = 0.5f) else Border

    Surface(
        modifier = modifier.height(40.dp),
        shape = RoundedCornerShape(20.dp),
        color = backgroundColor,
        border = BorderStroke(1.dp, borderColor),
        onClick = onClick
    ) {
        Row(
            modifier = Modifier.fillMaxSize(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center
        ) {
            Icon(icon, contentDescription = null, tint = contentColor, modifier = Modifier.size(18.dp))
            Spacer(modifier = Modifier.width(6.dp))
            Text(text, color = contentColor, fontSize = 12.sp, fontWeight = FontWeight.Bold)
        }
    }
}
