package com.saferoam.app.feature.journey

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Security
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.theme.SafeAmber

data class JourneyCompletedUiState(
    val title: String = "Arrived Safely",
    val subtitle: String = "Your trusted contacts have been notified.",
    val origin: String = "",
    val destination: String = "",
    val duration: String = "",
    val distance: String = "",
    val anomaliesResolvedCount: Int = 0,
    val anomalyMessage: String = "",
    val isContactView: Boolean = false,
    val contactName: String = "",
    val completionTime: String = ""
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun JourneyCompletedScreen(
    uiState: JourneyCompletedUiState,
    onBackClick: () -> Unit,
    onShareClick: () -> Unit,
    onViewHistoryClick: () -> Unit,
    onDoneClick: () -> Unit
) {
    Scaffold(
        topBar = {
            CenterAlignedTopAppBar(
                title = { 
                    Text(
                        if (uiState.isContactView) "SafeRoam" else "Journey Completed",
                        fontWeight = FontWeight.Medium,
                        fontSize = 18.sp
                    )
                },
                navigationIcon = {
                    if (!uiState.isContactView) {
                        IconButton(onClick = onBackClick) {
                            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                        }
                    } else {
                        // For Contact view, we might want an icon or nothing
                        Box(modifier = Modifier.padding(16.dp)) {
                            Icon(
                                Icons.Default.Security,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.onBackground
                            )
                        }
                    }
                },
                colors = TopAppBarDefaults.centerAlignedTopAppBarColors(
                    containerColor = MaterialTheme.colorScheme.background
                )
            )
        },
        containerColor = MaterialTheme.colorScheme.background
    ) { paddingValues ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(paddingValues)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Spacer(modifier = Modifier.height(32.dp))

            // Success Header
            Box(
                modifier = Modifier
                    .size(80.dp)
                    .background(MaterialTheme.colorScheme.secondary, CircleShape),
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = Icons.Default.Check,
                    contentDescription = "Success",
                    tint = MaterialTheme.colorScheme.onSecondary,
                    modifier = Modifier.size(40.dp)
                )
            }

            Spacer(modifier = Modifier.height(24.dp))

            Text(
                text = uiState.title,
                color = MaterialTheme.colorScheme.onSecondaryContainer,
                fontSize = 28.sp,
                fontWeight = FontWeight.Bold
            )

            Spacer(modifier = Modifier.height(8.dp))

            if (uiState.isContactView) {
                Text(
                    text = "${uiState.contactName} completed her journey at ${uiState.completionTime}",
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    fontSize = 16.sp,
                    textAlign = TextAlign.Center
                )
                Spacer(modifier = Modifier.height(16.dp))
                Surface(
                    color = MaterialTheme.colorScheme.surfaceVariant,
                    shape = RoundedCornerShape(16.dp)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Box(modifier = Modifier.size(8.dp).background(MaterialTheme.colorScheme.secondary, CircleShape))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("COMPLETED", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
                    }
                }
            } else {
                Text(
                    text = uiState.subtitle,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    fontSize = 16.sp,
                    textAlign = TextAlign.Center
                )
            }

            Spacer(modifier = Modifier.height(32.dp))

            // Summary Card
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(24.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                elevation = CardDefaults.cardElevation(defaultElevation = 0.dp)
            ) {
                Column(modifier = Modifier.padding(20.dp)) {
                    
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(120.dp)
                            .clip(RoundedCornerShape(16.dp))
                            .background(MaterialTheme.colorScheme.surfaceContainerHighest)
                    ) {
                        com.saferoam.app.core.ui.SafeRoamMap(showMarker = false)
                    }

                    Spacer(modifier = Modifier.height(24.dp))

                    // Origin & Destination Stepper
                    Row(modifier = Modifier.fillMaxWidth()) {
                        Column(
                            horizontalAlignment = Alignment.CenterHorizontally,
                            modifier = Modifier.width(24.dp)
                        ) {
                            Box(modifier = Modifier.size(12.dp).background(MaterialTheme.colorScheme.surface, CircleShape).border(3.dp, MaterialTheme.colorScheme.onSurfaceVariant, CircleShape))
                            Box(modifier = Modifier.width(1.dp).height(40.dp).background(MaterialTheme.colorScheme.outline))
                            Box(modifier = Modifier.size(12.dp).background(MaterialTheme.colorScheme.secondaryContainer, CircleShape).border(3.dp, MaterialTheme.colorScheme.secondary, CircleShape))
                        }
                        Spacer(modifier = Modifier.width(16.dp))
                        Column(modifier = Modifier.height(64.dp), verticalArrangement = Arrangement.SpaceBetween) {
                            Column {
                                Text("START", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
                                Text(uiState.origin, color = MaterialTheme.colorScheme.onSurface, fontSize = 16.sp)
                            }
                            Column {
                                Text("END", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
                                Text(uiState.destination, color = MaterialTheme.colorScheme.onSurface, fontSize = 16.sp)
                            }
                        }
                    }

                    Spacer(modifier = Modifier.height(24.dp))
                    HorizontalDivider(color = MaterialTheme.colorScheme.outline)
                    Spacer(modifier = Modifier.height(20.dp))

                    // Metrics Row
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column {
                            Text("DURATION", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(uiState.duration, color = MaterialTheme.colorScheme.onSurface, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                        }
                        Column {
                            Text("DISTANCE", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(uiState.distance, color = MaterialTheme.colorScheme.onSurface, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                        }
                        Spacer(modifier = Modifier.width(32.dp)) // Padding to align left roughly
                    }
                }
            }

            Spacer(modifier = Modifier.height(24.dp))

            // Anomaly Banner (Optional)
            if (uiState.anomaliesResolvedCount > 0) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(SafeAmber.copy(alpha = 0.14f), RoundedCornerShape(16.dp))
                        .border(1.dp, SafeAmber.copy(alpha = 0.4f), RoundedCornerShape(16.dp))
                        .padding(16.dp),
                    verticalAlignment = Alignment.Top
                ) {
                    Icon(
                        imageVector = Icons.Default.Security,
                        contentDescription = "Anomaly",
                        tint = SafeAmber,
                        modifier = Modifier.padding(top = 2.dp)
                    )
                    Spacer(modifier = Modifier.width(12.dp))
                    Column {
                        Text(
                            text = "${uiState.anomaliesResolvedCount} anomaly resolved",
                            color = MaterialTheme.colorScheme.onSurface,
                            fontSize = 16.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(
                            text = uiState.anomalyMessage,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            fontSize = 14.sp
                        )
                    }
                }
                Spacer(modifier = Modifier.height(24.dp))
            }

            // Action Row
            if (!uiState.isContactView) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    OutlinedButton(
                        onClick = onShareClick,
                        modifier = Modifier.weight(1f).height(56.dp),
                        shape = RoundedCornerShape(28.dp),
                        border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.onBackground)
                    ) {
                        Icon(Icons.Outlined.Share, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(8.dp))
                        Text("Share", fontSize = 15.sp, fontWeight = FontWeight.Medium)
                    }
                    
                    Button(
                        onClick = onViewHistoryClick,
                        modifier = Modifier.weight(1f).height(56.dp),
                        shape = RoundedCornerShape(28.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = MaterialTheme.colorScheme.surfaceContainerHighest,
                            contentColor = MaterialTheme.colorScheme.onSurface
                        )
                    ) {
                        Text("View History", fontSize = 15.sp, fontWeight = FontWeight.Medium)
                    }
                }
            } else {
                 OutlinedButton(
                    onClick = onShareClick,
                    modifier = Modifier.fillMaxWidth().height(56.dp),
                    shape = RoundedCornerShape(28.dp),
                    border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.onBackground)
                ) {
                    Icon(Icons.Outlined.Share, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("Share Status", fontSize = 16.sp, fontWeight = FontWeight.Medium)
                }
            }

            Spacer(modifier = Modifier.height(32.dp))

            // Primary Done Action
            if (!uiState.isContactView) {
                Button(
                    onClick = onDoneClick,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(56.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = MaterialTheme.colorScheme.primary,
                        contentColor = MaterialTheme.colorScheme.onPrimary
                    ),
                    shape = RoundedCornerShape(28.dp)
                ) {
                    Text("Done", color = MaterialTheme.colorScheme.onPrimary, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                }
                Spacer(modifier = Modifier.height(32.dp))
            } else {
                 Text(
                     "Powered by SafeRoam", 
                     color = MaterialTheme.colorScheme.onSurfaceVariant, 
                     fontSize = 12.sp,
                     modifier = Modifier.padding(bottom = 32.dp)
                 )
            }
        }
    }
}

@Preview(showBackground = true)
@Composable
fun JourneyCompletedScreenPreview_User() {
    val sampleState = JourneyCompletedUiState(
        origin = "124 Maple Street",
        destination = "789 River Walk",
        duration = "42 min",
        distance = "2.4 mi",
        anomaliesResolvedCount = 1,
        anomalyMessage = "Brief route deviation detected at 4:15 PM. Marked as safe."
    )
    MaterialTheme {
        JourneyCompletedScreen(
            uiState = sampleState,
            onBackClick = {},
            onShareClick = {},
            onViewHistoryClick = {},
            onDoneClick = {}
        )
    }
}

@Preview(showBackground = true)
@Composable
fun JourneyCompletedScreenPreview_Contact() {
    val sampleState = JourneyCompletedUiState(
        origin = "124 Main Street, Studio 4",
        destination = "890 West End Ave",
        duration = "24 mins",
        distance = "1.2 miles",
        isContactView = true,
        contactName = "Elena",
        completionTime = "10:42 PM"
    )
    MaterialTheme {
        JourneyCompletedScreen(
            uiState = sampleState,
            onBackClick = {},
            onShareClick = {},
            onViewHistoryClick = {},
            onDoneClick = {}
        )
    }
}
