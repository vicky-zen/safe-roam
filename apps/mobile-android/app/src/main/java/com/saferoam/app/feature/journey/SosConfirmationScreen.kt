package com.saferoam.app.feature.journey

import com.saferoam.app.core.ui.AppLayout

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.theme.*
import kotlinx.coroutines.delay

@Composable
fun SosConfirmationScreen(
    viewModel: JourneyViewModel,
    sessionId: String,
    onNavigateToSosDashboard: (String) -> Unit,
    onNavigateBack: () -> Unit
) {
    var secondsLeft by remember { mutableStateOf(3) }

    LaunchedEffect(Unit) {
        while (secondsLeft > 0) {
            delay(1000L)
            secondsLeft--
        }
        viewModel.triggerSos(sessionId)
        onNavigateToSosDashboard(sessionId)
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Background)
            .padding(24.dp)
            .verticalScroll(rememberScrollState()),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        Icon(
            imageVector = Icons.Default.Warning,
            contentDescription = null,
            tint = SafeRed,
            modifier = Modifier.size(96.dp)
        )

        Spacer(modifier = Modifier.height(24.dp))

        Text(
            text = "TRIGGERING SOS EMERGENCY",
            style = MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.ExtraBold, color = Color.White),
            textAlign = TextAlign.Center
        )

        Spacer(modifier = Modifier.height(16.dp))

        Text(
            text = "Initiating alert broadcast. Tap CANCEL to abort.",
            style = MaterialTheme.typography.bodyLarge.copy(color = TextPrimary),
            textAlign = TextAlign.Center
        )

        Spacer(modifier = Modifier.height(32.dp))

        Text(
            text = "$secondsLeft",
            style = MaterialTheme.typography.displayLarge.copy(
                fontWeight = FontWeight.Bold,
                color = SafeRed,
                fontSize = 96.sp
            )
        )

        Spacer(modifier = Modifier.height(48.dp))

        Button(
            onClick = onNavigateBack,
            modifier = Modifier.fillMaxWidth().height(60.dp),
            colors = ButtonDefaults.buttonColors(containerColor = CardBg),
            shape = RoundedCornerShape(10.dp),
            border = BorderStroke(1.dp, Border)
        ) {
            Text(text = "CANCEL", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 18.sp)
        }
    }
}
