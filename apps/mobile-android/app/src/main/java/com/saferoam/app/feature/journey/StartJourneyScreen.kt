package com.saferoam.app.feature.journey

import android.Manifest
import android.content.pm.PackageManager
import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.DirectionsWalk
import androidx.compose.material.icons.filled.DirectionsBus
import androidx.compose.material.icons.filled.DirectionsCar
import androidx.compose.material.icons.filled.MyLocation
import androidx.compose.material.icons.filled.Place
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import com.google.android.gms.location.LocationServices
import com.google.android.gms.maps.CameraUpdateFactory
import com.google.android.gms.maps.model.CameraPosition
import com.google.android.gms.maps.model.LatLng
import com.google.android.gms.maps.model.LatLngBounds
import com.google.maps.android.compose.*
import com.saferoam.app.R
import com.saferoam.app.core.ui.AppButton
import com.saferoam.app.core.ui.AppButtonType
import com.saferoam.app.core.ui.AppCard
import com.saferoam.app.core.ui.AppLayout
import com.saferoam.app.core.ui.LocalAppRadius
import com.saferoam.app.core.ui.LocalAppSpacing
import com.saferoam.app.theme.*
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
    val spacing = LocalAppSpacing.current
    val radius = LocalAppRadius.current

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

    // Calculate arrival clock time based on distance/mode
    val arrivalTimeText = remember(routeGeometry, transportMode) {
        val durationSeconds = routeGeometry?.expectedDurationS
        if (durationSeconds != null && durationSeconds > 0) {
            val calendar = java.util.Calendar.getInstance()
            calendar.add(java.util.Calendar.SECOND, durationSeconds)
            val sdf = java.text.SimpleDateFormat("h:mm a", java.util.Locale.getDefault())
            sdf.format(calendar.time)
        } else {
            val distance = routeGeometry?.distanceMeters ?: 0
            if (distance > 0) {
                val speedMps = when (transportMode) {
                    TransportMode.CAR -> 13.8f
                    TransportMode.WALKING -> 1.4f
                    TransportMode.TRANSIT -> 6.9f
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
    ) { _ ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(MaterialTheme.colorScheme.background)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = spacing.Space20, vertical = spacing.Space8)
        ) {
            // 1. Destination search input
            OutlinedTextField(
                value = searchQuery,
                onValueChange = { searchQuery = it },
                modifier = Modifier.fillMaxWidth(),
                placeholder = {
                    Text(
                        stringResource(id = R.string.journey_where_to),
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                },
                leadingIcon = {
                    Icon(
                        Icons.Default.Search,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                },
                shape = RoundedCornerShape(radius.Medium),
                colors = OutlinedTextFieldDefaults.colors(
                    unfocusedContainerColor = MaterialTheme.colorScheme.surface,
                    focusedContainerColor = MaterialTheme.colorScheme.surface,
                    unfocusedBorderColor = MaterialTheme.colorScheme.outline,
                    focusedBorderColor = MaterialTheme.colorScheme.primary,
                    focusedTextColor = MaterialTheme.colorScheme.onSurface,
                    unfocusedTextColor = MaterialTheme.colorScheme.onSurface,
                    cursorColor = MaterialTheme.colorScheme.primary
                ),
                singleLine = true
            )

            Spacer(modifier = Modifier.height(spacing.Space12))

            // 2. Search Results Suggestion List
            if (showSearchResults && searchResults.isNotEmpty()) {
                AppCard(modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(spacing.Space4)) {
                        searchResults.take(5).forEachIndexed { idx, result ->
                            if (idx > 0) {
                                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                            }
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
                                    .padding(vertical = spacing.Space12, horizontal = spacing.Space12),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(34.dp)
                                        .clip(CircleShape)
                                        .background(SafeRed.copy(alpha = 0.10f)),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Icon(
                                        imageVector = Icons.Default.Place,
                                        contentDescription = null,
                                        tint = SafeRed,
                                        modifier = Modifier.size(18.dp)
                                    )
                                }
                                Spacer(modifier = Modifier.width(spacing.Space12))
                                Column {
                                    Text(
                                        text = result.name,
                                        style = MaterialTheme.typography.titleSmall.copy(
                                            color = MaterialTheme.colorScheme.onSurface,
                                            fontWeight = FontWeight.SemiBold
                                        ),
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    result.displayName?.let {
                                        Text(
                                            text = it,
                                            style = MaterialTheme.typography.bodySmall.copy(
                                                color = MaterialTheme.colorScheme.onSurfaceVariant
                                            ),
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
                Spacer(modifier = Modifier.height(spacing.Space16))
            }

            // 3. Route Preview
            Text(
                text = "Route preview",
                style = MaterialTheme.typography.titleMedium.copy(
                    color = MaterialTheme.colorScheme.onBackground,
                    fontWeight = FontWeight.SemiBold
                ),
                modifier = Modifier.padding(top = spacing.Space4, bottom = spacing.Space8)
            )

            AppCard(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(260.dp)
            ) {
                Box(modifier = Modifier.fillMaxSize()) {
                    if (LocalInspectionMode.current) {
                        Box(
                            modifier = Modifier
                                .fillMaxSize()
                                .background(MaterialTheme.colorScheme.surfaceVariant),
                            contentAlignment = Alignment.Center
                        ) {
                            com.saferoam.app.core.ui.SafeRoamMap()
                        }
                    } else if (currentLocation == null) {
                        Text(
                            text = "Waiting for precise device location. Check location permission and GPS.",
                            style = MaterialTheme.typography.bodyMedium.copy(
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            ),
                            textAlign = TextAlign.Center,
                            modifier = Modifier
                                .align(Alignment.Center)
                                .padding(spacing.Space24)
                        )
                    } else {
                        GoogleMap(
                            modifier = Modifier.fillMaxSize(),
                            cameraPositionState = cameraPositionState,
                            properties = MapProperties(isMyLocationEnabled = currentLocation != null),
                            uiSettings = MapUiSettings(zoomControlsEnabled = false, myLocationButtonEnabled = false)
                        ) {
                            if (polylinePoints.isNotEmpty()) {
                                Polyline(
                                    points = polylinePoints,
                                    color = SafeRed,
                                    width = 10f
                                )
                            }

                            if (currentLocation != null && !showSearchResults) {
                                MarkerComposable(
                                    state = MarkerState(position = currentLocation!!)
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .size(22.dp)
                                            .background(SafeBlue.copy(alpha = 0.2f), CircleShape)
                                            .border(1.5.dp, MaterialTheme.colorScheme.surface, CircleShape)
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

                            selectedDestination?.let { destination ->
                                Marker(
                                    state = MarkerState(position = destination),
                                    title = destinationAddress.ifBlank { "Destination" }
                                )
                            }
                        }
                    }

                    // Center on current location button
                    Surface(
                        onClick = {
                            currentLocation?.let { loc ->
                                coroutineScope.launch {
                                    cameraPositionState.animate(CameraUpdateFactory.newLatLngZoom(loc, 15.5f))
                                }
                            } ?: Toast.makeText(context, "Locating GPS...", Toast.LENGTH_SHORT).show()
                        },
                        modifier = Modifier
                            .align(Alignment.BottomEnd)
                            .padding(spacing.Space12)
                            .size(44.dp),
                        shape = CircleShape,
                        color = MaterialTheme.colorScheme.surface,
                        contentColor = MaterialTheme.colorScheme.onSurface,
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(
                                imageVector = Icons.Default.MyLocation,
                                contentDescription = "Center Location",
                                modifier = Modifier.size(20.dp)
                            )
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(spacing.Space20))

            // 4. Journey Options
            Text(
                text = "Journey options",
                style = MaterialTheme.typography.titleMedium.copy(
                    color = MaterialTheme.colorScheme.onBackground,
                    fontWeight = FontWeight.SemiBold
                ),
                modifier = Modifier.padding(bottom = spacing.Space8)
            )

            AppCard(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(spacing.Space16)
                ) {
                    // Transport Mode Chips
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(spacing.Space8)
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

                    Spacer(modifier = Modifier.height(spacing.Space16))

                    // Arrival Time Info
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(radius.Medium))
                            .border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(radius.Medium))
                            .padding(spacing.Space16),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(spacing.Space8)
                        ) {
                            Icon(
                                Icons.Default.Schedule,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.size(18.dp)
                            )
                            Text(
                                text = stringResource(id = R.string.journey_arrival_time),
                                style = MaterialTheme.typography.bodyMedium.copy(
                                    color = MaterialTheme.colorScheme.onSurface
                                )
                            )
                        }

                        val displayArrival = remember(estimatedArrival, arrivalTimeText) {
                            if (estimatedArrival.isNotBlank() && arrivalTimeText.isNotBlank()) {
                                "$estimatedArrival · $arrivalTimeText"
                            } else if (estimatedArrival.isNotBlank()) {
                                estimatedArrival
                            } else {
                                "-- min"
                            }
                        }

                        Text(
                            text = displayArrival,
                            style = MaterialTheme.typography.titleSmall.copy(
                                color = SafeRed,
                                fontWeight = FontWeight.Bold,
                                fontFamily = SafeRoamMonoFamily
                            )
                        )
                    }

                    Spacer(modifier = Modifier.height(spacing.Space16))

                    // Share Journey Toggle
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = stringResource(id = R.string.journey_share_journey),
                                style = MaterialTheme.typography.titleMedium.copy(
                                    color = MaterialTheme.colorScheme.onSurface,
                                    fontWeight = FontWeight.SemiBold
                                )
                            )
                            Text(
                                text = "Trusted contacts receive a live location link",
                                style = MaterialTheme.typography.bodySmall.copy(
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            )
                        }
                        Spacer(modifier = Modifier.width(spacing.Space12))
                        Switch(
                            checked = isSharingJourney,
                            onCheckedChange = { isSharingJourney = it },
                            colors = SwitchDefaults.colors(
                                checkedThumbColor = MaterialTheme.colorScheme.onSecondary,
                                checkedTrackColor = MaterialTheme.colorScheme.secondary,
                                uncheckedThumbColor = MaterialTheme.colorScheme.onSurfaceVariant,
                                uncheckedTrackColor = MaterialTheme.colorScheme.surfaceVariant
                            )
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(spacing.Space24))

            // Primary Action Button
            AppButton(
                text = stringResource(id = R.string.journey_start_monitoring),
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
                type = AppButtonType.Primary,
                modifier = Modifier.fillMaxWidth()
            )

            Spacer(modifier = Modifier.height(spacing.Space8))

            // Cancel Button
            TextButton(
                onClick = onCancelClick,
                modifier = Modifier.align(Alignment.CenterHorizontally)
            ) {
                Text(
                    text = stringResource(id = R.string.journey_cancel),
                    style = MaterialTheme.typography.labelLarge.copy(
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                )
            }

            Spacer(modifier = Modifier.height(spacing.Space16))
        }
    }
}

@Composable
fun TransportChip(
    text: String,
    icon: ImageVector,
    isSelected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val radius = LocalAppRadius.current
    val backgroundColor = if (isSelected) SafeGreen.copy(alpha = 0.12f) else MaterialTheme.colorScheme.surfaceVariant
    val contentColor = if (isSelected) SafeGreen else MaterialTheme.colorScheme.onSurfaceVariant
    val borderColor = if (isSelected) SafeGreen.copy(alpha = 0.45f) else MaterialTheme.colorScheme.outline

    Surface(
        modifier = modifier.height(42.dp),
        shape = RoundedCornerShape(radius.Medium),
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
            Text(
                text = text,
                style = MaterialTheme.typography.labelLarge.copy(
                    color = contentColor,
                    fontWeight = FontWeight.SemiBold
                ),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}
