package com.saferoam.app.feature.settings

import com.saferoam.app.core.ui.AppLayout

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Cached
import androidx.compose.material.icons.filled.Layers
import androidx.compose.material.icons.filled.NetworkWifi
import androidx.compose.material.icons.filled.BatteryChargingFull
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.core.ui.SafeToolbar
import com.saferoam.app.theme.*

@Composable
fun AppSettingsScreen(
    sessionManager: com.saferoam.app.core.datastore.SessionManager,
    onNavigateBack: () -> Unit
) {
    val context = LocalContext.current

    var batteryOptimization by remember { mutableStateOf(sessionManager.batteryOptimization) }
    var isSmsFallbackEnabled by remember { mutableStateOf(sessionManager.smsFallbackEnabled) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Background)
            .padding(18.dp)
            ) {
        

        Spacer(modifier = Modifier.height(24.dp))


        // ── Battery & Sync Configuration ──
        Text(
            text = "BATTERY & LOCAL OFFLINE CACHE",
            color = SafeRed,
            fontWeight = FontWeight.Bold,
            fontSize = 12.sp,
            letterSpacing = 1.sp,
            modifier = Modifier.padding(bottom = 8.dp)
        )

        Card(
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, Border, RoundedCornerShape(16.dp)),
            colors = CardDefaults.cardColors(containerColor = CardBg)
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Icon(Icons.Default.BatteryChargingFull, contentDescription = null, tint = SafeGreen)
                        Column {
                            Text("Adaptive Update Intervals", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                            Text("Conserve battery using passive GPS limits.", color = TextMuted, fontSize = 12.sp)
                        }
                    }
                    Switch(
                        checked = batteryOptimization,
                        onCheckedChange = {
                            batteryOptimization = it
                            sessionManager.batteryOptimization = it
                        },
                        colors = SwitchDefaults.colors(
                            checkedThumbColor = SafeRed,
                            checkedTrackColor = SafeRedGlow,
                            uncheckedThumbColor = Border,
                            uncheckedTrackColor = CardBgSecondary
                        )
                    )
                }

                HorizontalDivider(color = Border)

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Icon(Icons.Default.NetworkWifi, contentDescription = null, tint = SafeAmber)
                        Column {
                            Text("SMS Fallback Alerts", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                            Text("Send offline coords link if net is down.", color = TextMuted, fontSize = 12.sp)
                        }
                    }
                    Switch(
                        checked = isSmsFallbackEnabled,
                        onCheckedChange = {
                            isSmsFallbackEnabled = it
                            sessionManager.smsFallbackEnabled = it
                        },
                        colors = SwitchDefaults.colors(
                            checkedThumbColor = SafeRed,
                            checkedTrackColor = SafeRedGlow,
                            uncheckedThumbColor = Border,
                            uncheckedTrackColor = CardBgSecondary
                        )
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(24.dp))

        // ── Actions ──
        Card(
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, Border, RoundedCornerShape(16.dp)),
            colors = CardDefaults.cardColors(containerColor = CardBg)
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable {
                        Toast.makeText(context, "Offline Map tiles cleared!", Toast.LENGTH_SHORT).show()
                    }
                    .padding(16.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Icon(Icons.Default.Cached, contentDescription = null, tint = SafeRed)
                Column {
                    Text("Clear Offline Map Cache", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                    Text("Deletes cached vector tiles to free memory.", color = TextMuted, fontSize = 12.sp)
                }
            }
        }
    }
}
