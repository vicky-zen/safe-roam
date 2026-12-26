package com.saferoam.app.feature.journey

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.NotificationsActive
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.core.ui.EmergencyButton
import com.saferoam.app.theme.*
import kotlinx.coroutines.delay

@Composable
fun SosConfirmationScreen(
    viewModel: JourneyViewModel,
    sessionId: String,
    onNavigateToSosDashboard: (String) -> Unit,
    onNavigateBack: () -> Unit
) {
    val context = LocalContext.current
    var secondsLeft by remember { mutableStateOf(3) }
    var dispatched by remember { mutableStateOf(false) }

    val sendSosNow: () -> Unit = {
        if (!dispatched) {
            dispatched = true
            viewModel.triggerSos(sessionId)
            onNavigateToSosDashboard(sessionId)
        }
    }

    // Deadline-based 3-second countdown (matches SosDashboardScreen and PWA SosCountdown)
    LaunchedEffect(sessionId) {
        val deadlineMs = System.currentTimeMillis() + 3_000L
        while (!dispatched) {
            val remainingMs = deadlineMs - System.currentTimeMillis()
            if (remainingMs <= 0L) {
                secondsLeft = 0
                sendSosNow()
                break
            }
            secondsLeft = kotlin.math.ceil(remainingMs / 1000.0).toInt().coerceAtLeast(1)
            delay(100L)
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Background)
            .systemBarsPadding()
            .padding(24.dp)
            .verticalScroll(rememberScrollState()),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        Icon(
            imageVector = Icons.Default.Warning,
            contentDescription = null,
            tint = SafeRedTextDark,
            modifier = Modifier.size(80.dp)
        )

        Spacer(modifier = Modifier.height(20.dp))

        Text(
            text = "Sending SOS alert",
            style = MaterialTheme.typography.headlineMedium.copy(fontWeight = FontWeight.Bold, color = TextPrimary),
            textAlign = TextAlign.Center
        )

        Spacer(modifier = Modifier.height(12.dp))

        Text(
            text = "Tap \"Send SOS now\" to alert immediately, or cancel if tapped by mistake.",
            style = MaterialTheme.typography.bodyLarge.copy(color = TextSecondary),
            textAlign = TextAlign.Center
        )

        Spacer(modifier = Modifier.height(28.dp))

        Text(
            text = "$secondsLeft",
            style = MaterialTheme.typography.displayLarge.copy(
                fontWeight = FontWeight.Bold,
                color = SafeRedTextDark,
                fontSize = 88.sp
            ),
            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }
        )

        Spacer(modifier = Modifier.height(36.dp))

        EmergencyButton(
            text = "Send SOS now",
            icon = Icons.Default.NotificationsActive,
            onClick = sendSosNow,
            modifier = Modifier.fillMaxWidth()
        )

        Spacer(modifier = Modifier.height(12.dp))

        EmergencyButton(
            text = "Call 112",
            icon = Icons.Default.Phone,
            onClick = { context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:112"))) },
            modifier = Modifier.fillMaxWidth()
        )

        Spacer(modifier = Modifier.height(12.dp))

        OutlinedButton(
            onClick = onNavigateBack,
            modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp),
            colors = ButtonDefaults.outlinedButtonColors(containerColor = CardBg, contentColor = TextPrimary),
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(1.dp, Border)
        ) {
            Text(text = "Cancel", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 16.sp)
        }
    }
}
