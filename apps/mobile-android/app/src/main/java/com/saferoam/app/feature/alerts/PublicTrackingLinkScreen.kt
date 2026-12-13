package com.saferoam.app.feature.alerts

import com.saferoam.app.core.ui.AppLayout

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Share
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
import com.saferoam.app.core.ui.CustomTextField
import com.saferoam.app.core.ui.PrimaryButton
import com.saferoam.app.core.ui.SafeToolbar
import com.saferoam.app.theme.*

@Composable
fun PublicTrackingLinkScreen(
    onTrackToken: (String) -> Unit,
    onNavigateBack: () -> Unit
) {
    val context = LocalContext.current
    var tokenInput by remember { mutableStateOf("") }
    var tokenError by remember { mutableStateOf<String?>(null) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Background)
            .padding(18.dp)
            .verticalScroll(rememberScrollState()),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        

        Spacer(modifier = Modifier.height(32.dp))

        Icon(
            imageVector = Icons.Default.Share,
            contentDescription = null,
            tint = SafeRed,
            modifier = Modifier.size(72.dp)
        )

        Spacer(modifier = Modifier.height(24.dp))

        Text(
            text = "Track Active Journeys",
            style = MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.Bold, color = Color.White),
            textAlign = TextAlign.Center
        )

        Spacer(modifier = Modifier.height(8.dp))

        Text(
            text = "Enter a public tracking token or link shared by a SafeRoam user to view their active journey route and live safety updates.",
            style = MaterialTheme.typography.bodyMedium.copy(color = TextMuted),
            textAlign = TextAlign.Center,
            modifier = Modifier.padding(horizontal = 16.dp)
        )

        Spacer(modifier = Modifier.height(32.dp))

        CustomTextField(
            value = tokenInput,
            onValueChange = {
                tokenInput = it
                tokenError = null
            },
            label = "Enter Share Token / Link",
            error = tokenError
        )

        Spacer(modifier = Modifier.height(48.dp))

        PrimaryButton(
            text = "LOCATE ACTIVE SESSION",
            onClick = {
                val formattedToken = tokenInput.trim().substringAfterLast("/")
                if (formattedToken.length < 4) {
                    tokenError = "Please enter a valid share token or tracking link"
                } else {
                    tokenError = null
                    onTrackToken(formattedToken)
                }
            }
        )
    }
}
