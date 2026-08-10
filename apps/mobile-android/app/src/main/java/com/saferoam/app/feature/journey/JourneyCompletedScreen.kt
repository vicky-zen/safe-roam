package com.saferoam.app.feature.journey

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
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
                            Icon(Icons.Default.ArrowBack, contentDescription = "Back")
                        }
                    } else {
                        // For Contact view, we might want an icon or nothing
                        Box(modifier = Modifier.padding(16.dp)) {
                            Icon(Icons.Default.Security, contentDescription = null, tint = Color.Black)
                        }
                    }
                },
                colors = TopAppBarDefaults.centerAlignedTopAppBarColors(containerColor = Color(0xFFFAF9F6))
            )
        },
        containerColor = Color(0xFFFAF9F6)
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
                    .background(Color(0xFF386641), CircleShape),
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = Icons.Default.Check,
                    contentDescription = "Success",
                    tint = Color.White,
                    modifier = Modifier.size(40.dp)
                )
            }

            Spacer(modifier = Modifier.height(24.dp))

            Text(
                text = uiState.title,
                color = Color(0xFF2E5A36),
                fontSize = 28.sp,
                fontWeight = FontWeight.Bold
            )

            Spacer(modifier = Modifier.height(8.dp))

            if (uiState.isContactView) {
                Text(
                    text = "${uiState.contactName} completed her journey at ${uiState.completionTime}",
                    color = Color.DarkGray,
                    fontSize = 16.sp,
                    textAlign = TextAlign.Center
                )
                Spacer(modifier = Modifier.height(16.dp))
                Surface(
                    color = Color(0xFFF3F2F0),
                    shape = RoundedCornerShape(16.dp)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Box(modifier = Modifier.size(8.dp).background(Color(0xFF386641), CircleShape))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("COMPLETED", color = Color.DarkGray, fontSize = 12.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
                    }
                }
            } else {
                Text(
                    text = uiState.subtitle,
                    color = Color.DarkGray,
                    fontSize = 16.sp,
                    textAlign = TextAlign.Center
                )
            }

            Spacer(modifier = Modifier.height(32.dp))

            // Summary Card
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(24.dp),
                colors = CardDefaults.cardColors(containerColor = Color(0xFFF3F2F0)),
                elevation = CardDefaults.cardElevation(defaultElevation = 0.dp)
            ) {
                Column(modifier = Modifier.padding(20.dp)) {
                    
                    // Mock Static Map Placeholder
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(120.dp)
                            .clip(RoundedCornerShape(16.dp))
                            .background(Color(0xFFE5E2DA))
                    ) {
                        // Drawing a fake squiggly line for aesthetic representation
                        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                             // Route View Badge
                             Surface(
                                 modifier = Modifier.align(Alignment.BottomEnd).padding(8.dp),
                                 shape = RoundedCornerShape(8.dp),
                                 color = Color.White.copy(alpha = 0.8f)
                             ) {
                                 Text("Route View", modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp), fontSize = 10.sp, fontWeight = FontWeight.Bold, color = Color.DarkGray)
                             }
                        }
                    }

                    Spacer(modifier = Modifier.height(24.dp))

                    // Origin & Destination Stepper
                    Row(modifier = Modifier.fillMaxWidth()) {
                        Column(
                            horizontalAlignment = Alignment.CenterHorizontally,
                            modifier = Modifier.width(24.dp)
                        ) {
                            Box(modifier = Modifier.size(12.dp).background(Color.White, CircleShape).border(3.dp, Color.Gray, CircleShape))
                            Box(modifier = Modifier.width(1.dp).height(40.dp).background(Color(0xFFE0E0E0)))
                            Box(modifier = Modifier.size(12.dp).background(Color(0xFFC8E6C9), CircleShape).border(3.dp, Color(0xFF386641), CircleShape))
                        }
                        Spacer(modifier = Modifier.width(16.dp))
                        Column(modifier = Modifier.height(64.dp), verticalArrangement = Arrangement.SpaceBetween) {
                            Column {
                                Text("START", color = Color.Gray, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
                                Text(uiState.origin, color = Color.Black, fontSize = 16.sp)
                            }
                            Column {
                                Text("END", color = Color.Gray, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
                                Text(uiState.destination, color = Color.Black, fontSize = 16.sp)
                            }
                        }
                    }

                    Spacer(modifier = Modifier.height(24.dp))
                    HorizontalDivider(color = Color(0xFFE0E0E0))
                    Spacer(modifier = Modifier.height(20.dp))

                    // Metrics Row
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column {
                            Text("DURATION", color = Color.Gray, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(uiState.duration, color = Color.Black, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                        }
                        Column {
                            Text("DISTANCE", color = Color.Gray, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(uiState.distance, color = Color.Black, fontSize = 18.sp, fontWeight = FontWeight.Bold)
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
                        .background(Color(0xFFFFF3E0), RoundedCornerShape(16.dp))
                        .border(1.dp, Color(0xFFFFE0B2), RoundedCornerShape(16.dp))
                        .padding(16.dp),
                    verticalAlignment = Alignment.Top
                ) {
                    Icon(
                        imageVector = Icons.Default.Security,
                        contentDescription = "Anomaly",
                        tint = Color(0xFFE65100),
                        modifier = Modifier.padding(top = 2.dp)
                    )
                    Spacer(modifier = Modifier.width(12.dp))
                    Column {
                        Text(
                            text = "${uiState.anomaliesResolvedCount} anomaly resolved",
                            color = Color(0xFFE65100),
                            fontSize = 16.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(
                            text = uiState.anomalyMessage,
                            color = Color.DarkGray,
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
                        border = androidx.compose.foundation.BorderStroke(1.dp, Color.LightGray),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = Color.Black)
                    ) {
                        Icon(Icons.Outlined.Share, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(8.dp))
                        Text("Share", fontSize = 15.sp, fontWeight = FontWeight.Medium)
                    }
                    
                    Button(
                        onClick = onViewHistoryClick,
                        modifier = Modifier.weight(1f).height(56.dp),
                        shape = RoundedCornerShape(28.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFE0E0E0), contentColor = Color.Black)
                    ) {
                        Text("View History", fontSize = 15.sp, fontWeight = FontWeight.Medium)
                    }
                }
            } else {
                 OutlinedButton(
                    onClick = onShareClick,
                    modifier = Modifier.fillMaxWidth().height(56.dp),
                    shape = RoundedCornerShape(28.dp),
                    border = androidx.compose.foundation.BorderStroke(1.dp, Color.LightGray),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = Color.Black)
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
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF1A1A1A)),
                    shape = RoundedCornerShape(28.dp)
                ) {
                    Text("Done", color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                }
                Spacer(modifier = Modifier.height(32.dp))
            } else {
                 Text(
                     "Powered by SafeRoam", 
                     color = Color.Gray, 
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
    val mockState = JourneyCompletedUiState(
        origin = "124 Maple Street",
        destination = "789 River Walk",
        duration = "42 min",
        distance = "2.4 mi",
        anomaliesResolvedCount = 1,
        anomalyMessage = "Brief route deviation detected at 4:15 PM. Marked as safe."
    )
    MaterialTheme {
        JourneyCompletedScreen(
            uiState = mockState,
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
    val mockState = JourneyCompletedUiState(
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
            uiState = mockState,
            onBackClick = {},
            onShareClick = {},
            onViewHistoryClick = {},
            onDoneClick = {}
        )
    }
}
