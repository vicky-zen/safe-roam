package com.saferoam.app.feature.zones

import com.saferoam.app.core.ui.AppLayout

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AddAlert
import androidx.compose.material.icons.filled.Brightness3
import androidx.compose.material.icons.filled.Campaign
import androidx.compose.material.icons.filled.Layers
import androidx.compose.material.icons.filled.Lightbulb
import androidx.compose.material.icons.filled.LocalMall
import androidx.compose.material.icons.filled.Warning
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.material3.*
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
import com.saferoam.app.core.ui.CustomTextField
import com.saferoam.app.core.ui.EmptyView
import com.saferoam.app.core.ui.LoadingView
import com.google.android.gms.maps.model.CameraPosition
import com.google.android.gms.maps.model.LatLng
import com.google.maps.android.compose.Circle
import com.google.maps.android.compose.GoogleMap
import com.google.maps.android.compose.MapUiSettings
import com.google.maps.android.compose.Marker
import com.google.maps.android.compose.MarkerState
import com.google.maps.android.compose.rememberCameraPositionState
import androidx.compose.ui.platform.LocalInspectionMode
import com.saferoam.app.data.remote.dto.ZoneResponse
import com.saferoam.app.theme.*

@Composable
fun SafetyMapScreen(
    viewModel: ZonesViewModel,
    onNavigateBack: () -> Unit
) {
    val context = LocalContext.current
    val uiState by viewModel.uiState.collectAsState()

    var showReportDialog by remember { mutableStateOf(false) }
    var reportTitle by remember { mutableStateOf("") }
    var reportDesc by remember { mutableStateOf("") }
    var reportCategory by remember { mutableStateOf("poor_lighting") }

    val categories = listOf(
        "poor_lighting" to "Poor Lighting",
        "isolated_area" to "Isolated Area",
        "harassment" to "Harassment Spot",
        "theft" to "Theft Zone",
        "assault" to "High Risk Area"
    )

    LaunchedEffect(Unit) {
        viewModel.fetchZones()
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Background)
            .padding(18.dp)
            ) {
        

        Spacer(modifier = Modifier.height(16.dp))

        // ── Real MapLibre Map showing reported incident hazards ──
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(240.dp)
                .background(CardBg, RoundedCornerShape(16.dp))
                .border(1.dp, Border, RoundedCornerShape(16.dp))
                .clip(RoundedCornerShape(16.dp))
        ) {
            val zones = (uiState as? ZonesUiState.Success)?.zones ?: emptyList()
            val mappedZones = zones.mapNotNull { zone ->
                val lat = zone.lat.toDoubleOrNull()
                val lng = zone.lng.toDoubleOrNull()
                if (lat == null || lng == null) null else Triple(zone, lat, lng)
            }

            if (LocalInspectionMode.current) {
                Box(modifier = Modifier.fillMaxSize().background(Color(0xFFE5E2DA)), contentAlignment = Alignment.Center) {
                    com.saferoam.app.core.ui.SafeRoamMap()
                }
            } else if (mappedZones.isEmpty()) {
                Text(
                    text = if (uiState is ZonesUiState.Error) "Hazard map unavailable. ${(uiState as ZonesUiState.Error).message}" else "No mapped hazard coordinates are available.",
                    color = TextMuted,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.align(Alignment.Center).padding(24.dp)
                )
            } else {
                val cameraPositionState = rememberCameraPositionState {
                    position = CameraPosition.fromLatLngZoom(LatLng(mappedZones.first().second, mappedZones.first().third), 13f)
                }
                GoogleMap(
                    modifier = Modifier.fillMaxSize(),
                    cameraPositionState = cameraPositionState,
                    uiSettings = MapUiSettings(zoomControlsEnabled = false)
                ) {
                    // Add markers for all reported unsafe zones
                    mappedZones.forEach { (zone, latVal, lngVal) ->
                        
                        Marker(
                            state = MarkerState(position = LatLng(latVal, lngVal)),
                            title = zone.title ?: "Reported Hazard",
                            snippet = "${zone.category.uppercase().replace("_", " ")}: ${zone.description}"
                        )
                        // Draw boundary circles for hazard zones
                        Circle(
                            center = LatLng(latVal, lngVal),
                            radius = zone.radiusMeters.toDouble(),
                            strokeColor = Color.Red,
                            strokeWidth = 2f,
                            fillColor = Color.Red.copy(alpha = 0.2f)
                        )
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(24.dp))

        Text(
            text = "NEARBY HAZARDS",
            style = MaterialTheme.typography.labelLarge.copy(color = TextPrimary.copy(alpha = 0.5f)),
            modifier = Modifier.padding(bottom = 8.dp)
        )

        // Main List
        when (val state = uiState) {
            is ZonesUiState.Loading -> LoadingView()
            is ZonesUiState.Error -> {
                Text(text = state.message, color = SafeRed, textAlign = TextAlign.Center)
            }
            is ZonesUiState.Success -> {
                if (state.zones.isEmpty()) {
                    EmptyView(
                        title = "No Hazard Reports",
                        message = "The community has not reported any unsafe zones in this sector yet.",
                        icon = Icons.Default.Warning
                    )
                } else {
                    ZonesList(zones = state.zones)
                }
            }
        }

        // Report Dialog
        if (showReportDialog) {
            AlertDialog(
                onDismissRequest = { showReportDialog = false },
                title = { Text("Report Unsafe Spot", color = Color.White) },
                text = {
                    Column(
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                        modifier = Modifier.verticalScroll(rememberScrollState())
                    ) {
                        CustomTextField(value = reportTitle, onValueChange = { reportTitle = it }, label = "Hazard Title")
                        CustomTextField(value = reportDesc, onValueChange = { reportDesc = it }, label = "Describe Issue")
                        
                        Text(
                            text = "Hazard Category",
                            style = MaterialTheme.typography.labelLarge.copy(color = TextPrimary.copy(alpha = 0.6f))
                        )
                        categories.forEach { (cat, label) ->
                            val isSelected = reportCategory == cat
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(44.dp)
                                    .background(CardBgSecondary, RoundedCornerShape(8.dp))
                                    .border(
                                        width = if (isSelected) 1.5.dp else 1.dp,
                                        color = if (isSelected) SafeRed else Border,
                                        shape = RoundedCornerShape(8.dp)
                                    )
                                    .clickable { reportCategory = cat }
                                    .padding(horizontal = 12.dp),
                                contentAlignment = Alignment.CenterStart
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    Icon(
                                        imageVector = getCategoryIcon(cat),
                                        contentDescription = null,
                                        tint = if (isSelected) SafeRed else TextPrimary.copy(alpha = 0.6f),
                                        modifier = Modifier.size(20.dp)
                                    )
                                    Text(label, color = TextPrimary)
                                }
                            }
                        }
                    }
                },
                confirmButton = {
                    Button(
                        onClick = {
                            if (reportTitle.isNotBlank() && reportDesc.isNotBlank()) {
                                viewModel.reportUnsafeZone(
                                    lat = 12.9616,
                                    lng = 77.5846,
                                    title = reportTitle,
                                    description = reportDesc,
                                    category = reportCategory
                                ) {
                                    Toast.makeText(context, "Unsafe spot reported successfully!", Toast.LENGTH_SHORT).show()
                                    showReportDialog = false
                                    reportTitle = ""
                                    reportDesc = ""
                                }
                            } else {
                                Toast.makeText(context, "Please fill in all fields", Toast.LENGTH_SHORT).show()
                            }
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = SafeRed)
                    ) {
                        Text("SUBMIT REPORT", color = TextPrimary)
                    }
                },
                dismissButton = {
                    TextButton(onClick = { showReportDialog = false }) {
                        Text("CANCEL", color = TextPrimary.copy(alpha = 0.6f))
                    }
                },
                containerColor = CardBg
            )
        }
    }
}

@Composable
fun ZonesList(zones: List<ZoneResponse>) {
    LazyColumn(
        verticalArrangement = Arrangement.spacedBy(12.dp),
        modifier = Modifier.fillMaxSize()
    ) {
        items(zones) { zone ->
            ZoneItemCard(zone = zone)
        }
    }
}

@Composable
fun ZoneItemCard(zone: ZoneResponse) {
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
                    text = zone.title ?: "Reported Hazard",
                    style = MaterialTheme.typography.titleLarge.copy(
                        fontWeight = FontWeight.Bold,
                        color = Color.White
                    )
                )
                 Box(
                     modifier = Modifier
                         .background(SafeAmberGlow, RoundedCornerShape(4.dp))
                         .border(1.dp, SafeAmber, RoundedCornerShape(4.dp))
                         .padding(horizontal = 6.dp, vertical = 2.dp)
                     ) {
                     Row(
                         verticalAlignment = Alignment.CenterVertically,
                         horizontalArrangement = Arrangement.spacedBy(4.dp)
                     ) {
                         Icon(
                             imageVector = getCategoryIcon(zone.category),
                             contentDescription = null,
                             tint = SafeAmber,
                             modifier = Modifier.size(12.dp)
                         )
                         Text(
                             text = zone.category.uppercase().replace("_", " "),
                             style = MaterialTheme.typography.labelMedium.copy(
                                 color = SafeAmber,
                                 fontWeight = FontWeight.Bold,
                                 fontSize = 11.sp
                             )
                         )
                     }
                 }
            }
            Spacer(modifier = Modifier.height(8.dp))
            Text(
                text = zone.description ?: "",
                style = MaterialTheme.typography.bodyMedium.copy(color = TextMuted)
            )
        }
    }
}

fun getCategoryIcon(category: String): ImageVector {
    return when (category) {
        "poor_lighting" -> Icons.Default.Lightbulb
        "isolated_area" -> Icons.Default.Brightness3
        "harassment" -> Icons.Default.Campaign
        "theft" -> Icons.Default.LocalMall
        "assault" -> Icons.Default.Warning
        else -> Icons.Default.Warning
    }
}

