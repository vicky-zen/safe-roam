package com.saferoam.app.feature.zones

import com.saferoam.app.core.ui.AppLayout

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.core.ui.CustomTextField
import com.saferoam.app.core.ui.PrimaryButton
import com.saferoam.app.core.ui.SafeToolbar
import com.saferoam.app.theme.*

@Composable
fun ReportIncidentScreen(
    viewModel: ZonesViewModel,
    lat: Double,
    lng: Double,
    onNavigateBack: () -> Unit
) {
    val context = LocalContext.current

    var title by remember { mutableStateOf("") }
    var description by remember { mutableStateOf("") }
    var category by remember { mutableStateOf("Poor Lighting") }
    val categories = listOf("Poor Lighting", "Isolated Area", "Harassment", "Theft", "Assault")

    var expanded by remember { mutableStateOf(false) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Background)
            .padding(18.dp)
            .verticalScroll(rememberScrollState()),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        

        Spacer(modifier = Modifier.height(24.dp))

        CustomTextField(
            value = title,
            onValueChange = { title = it },
            label = "Incident Summary / Title"
        )

        Spacer(modifier = Modifier.height(16.dp))

        CustomTextField(
            value = description,
            onValueChange = { description = it },
            label = "Describe Unsafe Conditions"
        )

        Spacer(modifier = Modifier.height(16.dp))

        // Category Selection Dropdown
        Box(modifier = Modifier.fillMaxWidth()) {
            OutlinedButton(
                onClick = { expanded = true },
                modifier = Modifier.fillMaxWidth().height(56.dp).border(1.dp, Border, RoundedCornerShape(8.dp)),
                colors = ButtonDefaults.outlinedButtonColors(containerColor = CardBg),
                shape = RoundedCornerShape(8.dp)
            ) {
                Text(text = "Category: $category", color = Color.White, fontWeight = FontWeight.SemiBold)
            }
            DropdownMenu(
                expanded = expanded,
                onDismissRequest = { expanded = false },
                modifier = Modifier.fillMaxWidth().background(CardBgSecondary)
            ) {
                categories.forEach { cat ->
                    DropdownMenuItem(
                        text = { Text(text = cat, color = Color.White) },
                        onClick = {
                            category = cat
                            expanded = false
                        }
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(24.dp))

        // Coordinates display
        Card(
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, Border, RoundedCornerShape(10.dp)),
            colors = CardDefaults.cardColors(containerColor = CardBg),
            shape = RoundedCornerShape(10.dp)
        ) {
            Column(modifier = Modifier.padding(16.dp)) {
                Text(text = "LOCATION COORDINATES", style = MaterialTheme.typography.labelSmall.copy(color = TextMuted))
                Spacer(modifier = Modifier.height(4.dp))
                Text(text = "Latitude: $lat", style = MaterialTheme.typography.bodyMedium.copy(color = Color.White))
                Text(text = "Longitude: $lng", style = MaterialTheme.typography.bodyMedium.copy(color = Color.White))
            }
        }

        Spacer(modifier = Modifier.height(40.dp))

        PrimaryButton(
            text = "SUBMIT SAFETY REPORT",
            onClick = {
                if (title.isBlank() || description.isBlank()) {
                    Toast.makeText(context, "Summary and Description are required", Toast.LENGTH_SHORT).show()
                } else {
                    viewModel.reportUnsafeZone(
                        lat = lat,
                        lng = lng,
                        title = title.trim(),
                        description = description.trim(),
                        category = category,
                        onComplete = {
                            Toast.makeText(context, "Incident reported successfully. Thank you!", Toast.LENGTH_LONG).show()
                            onNavigateBack()
                        }
                    )
                }
            }
        )
    }
}
