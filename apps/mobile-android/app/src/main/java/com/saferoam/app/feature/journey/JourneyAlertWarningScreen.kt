package com.saferoam.app.feature.journey

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

data class JourneyAlertUiState(
    val alertTitle: String = "We noticed something unusual",
    val alertMessage: String = "You've moved away from your planned route.",
    val selectedSnoozeOption: SnoozeOption? = null
)

enum class SnoozeOption(val label: String) {
    MINUTES_15("15 min"),
    MINUTES_30("30 min"),
    HOUR_1("1 hour")
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun JourneyAlertWarningScreen(
    uiState: JourneyAlertUiState,
    onSnoozeOptionSelected: (SnoozeOption) -> Unit,
    onDismissAlertClick: () -> Unit,
    onEditDestinationClick: () -> Unit,
    onBottomSheetDismiss: () -> Unit
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    ModalBottomSheet(
        onDismissRequest = onBottomSheetDismiss,
        sheetState = sheetState,
        containerColor = Color(0xFFFAF9F6),
        shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp),
        dragHandle = {
            BottomSheetDefaults.DragHandle(
                color = Color.LightGray,
                width = 40.dp,
                height = 4.dp
            )
        }
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 24.dp, vertical = 16.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            // Concentric Rings Warning Icon
            Box(
                modifier = Modifier
                    .size(96.dp),
                contentAlignment = Alignment.Center
            ) {
                // Outer ring
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .border(2.dp, Color(0xFFE57373).copy(alpha = 0.5f), CircleShape)
                )
                // Inner ring
                Box(
                    modifier = Modifier
                        .size(72.dp)
                        .border(2.dp, Color(0xFFE57373).copy(alpha = 0.8f), CircleShape)
                )
                // Center icon background
                Box(
                    modifier = Modifier
                        .size(56.dp)
                        .background(Color(0xFFFBE9E9), CircleShape),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = Icons.Default.Warning,
                        contentDescription = "Warning",
                        tint = Color(0xFFD32F2F),
                        modifier = Modifier.size(28.dp)
                    )
                }
            }

            Spacer(modifier = Modifier.height(24.dp))

            // Alert Texts
            Text(
                text = uiState.alertTitle,
                color = Color.Black,
                fontSize = 24.sp,
                fontWeight = FontWeight.Bold,
                textAlign = TextAlign.Center
            )
            
            Spacer(modifier = Modifier.height(12.dp))
            
            Text(
                text = uiState.alertMessage,
                color = Color.DarkGray,
                fontSize = 16.sp,
                textAlign = TextAlign.Center
            )

            Spacer(modifier = Modifier.height(32.dp))

            // Snooze Options
            Column(
                modifier = Modifier.fillMaxWidth(),
                horizontalAlignment = Alignment.Start
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        imageVector = Icons.Default.Schedule,
                        contentDescription = null,
                        tint = Color.Gray,
                        modifier = Modifier.size(16.dp)
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        text = "SNOOZE ALERT",
                        color = Color.Gray,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 1.sp
                    )
                }
                
                Spacer(modifier = Modifier.height(16.dp))
                
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    SnoozeOption.values().forEach { option ->
                        SnoozeChip(
                            label = option.label,
                            isSelected = uiState.selectedSnoozeOption == option,
                            onClick = { onSnoozeOptionSelected(option) },
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(32.dp))

            // Primary Dismiss Button
            Button(
                onClick = onDismissAlertClick,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(56.dp),
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF1A1A1A)),
                shape = RoundedCornerShape(28.dp)
            ) {
                Text("I'm safe — dismiss", color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            }

            Spacer(modifier = Modifier.height(16.dp))

            // Edit Destination Text Button
            TextButton(
                onClick = onEditDestinationClick,
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(
                    text = "Edit destination",
                    color = Color.Gray,
                    fontSize = 15.sp,
                    fontWeight = FontWeight.Medium,
                    style = androidx.compose.ui.text.TextStyle(textDecoration = androidx.compose.ui.text.style.TextDecoration.Underline)
                )
            }
            
            Spacer(modifier = Modifier.height(16.dp))
        }
    }
}

@Composable
fun SnoozeChip(
    label: String,
    isSelected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Surface(
        modifier = modifier.height(48.dp),
        shape = RoundedCornerShape(24.dp),
        color = if (isSelected) Color(0xFFE0E0E0) else Color(0xFFF3F2F0),
        border = BorderStroke(1.dp, if (isSelected) Color.Gray else Color.Transparent),
        onClick = onClick
    ) {
        Box(contentAlignment = Alignment.Center) {
            Text(
                text = label,
                color = if (isSelected) Color.Black else Color.DarkGray,
                fontSize = 14.sp,
                fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Medium
            )
        }
    }
}

@Preview(showBackground = true)
@Composable
fun JourneyAlertWarningScreenPreview() {
    val sampleState = JourneyAlertUiState(
        selectedSnoozeOption = null
    )

    MaterialTheme {
        // We use a Box to simulate the dimming background usually provided by the ModalBottomSheet in reality
        Box(modifier = Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.5f))) {
            JourneyAlertWarningScreen(
                uiState = sampleState,
                onSnoozeOptionSelected = {},
                onDismissAlertClick = {},
                onEditDestinationClick = {},
                onBottomSheetDismiss = {}
            )
        }
    }
}
