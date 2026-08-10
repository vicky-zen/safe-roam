package com.saferoam.app.feature.journey

import com.saferoam.app.core.ui.AppLayout

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material.icons.filled.Shield
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.core.ui.PrimaryButton
import com.saferoam.app.theme.*

@Composable
fun ActiveEmergencyScreen(
    viewModel: JourneyViewModel,
    sessionId: String,
    onNavigateBack: () -> Unit
) {
    val context = LocalContext.current
    val emergencyState by viewModel.activeEmergency.collectAsState()

    LaunchedEffect(Unit) {
        viewModel.loadActiveEmergency()
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Background)
            .padding(24.dp)
            .verticalScroll(rememberScrollState()),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.SpaceBetween
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Spacer(modifier = Modifier.height(16.dp))
            Icon(
                imageVector = Icons.Default.Shield,
                contentDescription = null,
                tint = SafeRed,
                modifier = Modifier.size(64.dp)
            )
            Spacer(modifier = Modifier.height(12.dp))
            Text(
                text = "ACTIVE EMERGENCY RESPONSE",
                style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold, color = SafeRed)
            )
        }

        // Animated mic indicator representing background recording
        Box(
            modifier = Modifier
                .size(140.dp)
                .background(SafeRedGlow, RoundedCornerShape(70.dp))
                .border(2.dp, SafeRed.copy(alpha = 0.4f), RoundedCornerShape(70.dp)),
            contentAlignment = Alignment.Center
        ) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Icon(
                    imageVector = Icons.Default.Mic,
                    contentDescription = "Microphone Active",
                    tint = SafeRed,
                    modifier = Modifier.size(48.dp)
                )
                Spacer(modifier = Modifier.height(8.dp))
                Text(
                    text = "RECORDING AUDIO",
                    style = MaterialTheme.typography.labelSmall.copy(color = SafeRed, fontWeight = FontWeight.Bold)
                )
            }
        }

        Column(
            modifier = Modifier.fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            // Speed dial police button
            Button(
                onClick = {
                    val callIntent = Intent(Intent.ACTION_DIAL, Uri.parse("tel:112"))
                    context.startActivity(callIntent)
                },
                modifier = Modifier.fillMaxWidth().height(56.dp),
                colors = ButtonDefaults.buttonColors(containerColor = SafeRed),
                shape = RoundedCornerShape(10.dp)
            ) {
                Icon(imageVector = Icons.Default.Phone, contentDescription = null, tint = Color.Black)
                Spacer(modifier = Modifier.width(8.dp))
                Text(text = "CALL EMERGENCY SERVICES (112)", color = Color.Black, fontWeight = FontWeight.Bold, fontSize = 16.sp)
            }

            // Cancel SOS button
            Button(
                onClick = {
                    viewModel.endJourney(sessionId) {
                        onNavigateBack()
                    }
                },
                modifier = Modifier.fillMaxWidth().height(56.dp),
                colors = ButtonDefaults.buttonColors(containerColor = CardBg),
                shape = RoundedCornerShape(10.dp),
                border = BorderStroke(1.dp, Border)
            ) {
                Text(text = "CANCEL EMERGENCY ALARM", color = Color.White, fontWeight = FontWeight.Bold)
            }
        }
    }
}
