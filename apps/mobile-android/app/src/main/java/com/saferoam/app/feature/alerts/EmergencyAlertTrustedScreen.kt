package com.saferoam.app.feature.alerts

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
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material.icons.filled.Warning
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
fun EmergencyAlertTrustedScreen(
    viewModel: AlertViewModel,
    alertId: String,
    onNavigateToLiveTracking: (String) -> Unit,
    onNavigateBack: () -> Unit
) {
    val context = LocalContext.current
    val selectedAlert by viewModel.selectedAlert.collectAsState()

    LaunchedEffect(alertId) {
        viewModel.fetchAlertDetails(alertId)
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
            text = "CRITICAL EMERGENCY ALERT",
            style = MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.ExtraBold, color = SafeRed),
            textAlign = TextAlign.Center
        )

        Spacer(modifier = Modifier.height(12.dp))

        selectedAlert?.let { alert ->
            Text(
                text = "Your trusted contact is in danger. A distress signal has been triggered.",
                style = MaterialTheme.typography.bodyLarge.copy(color = Color.White),
                textAlign = TextAlign.Center
            )

            Spacer(modifier = Modifier.height(32.dp))

            // Details Card
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, Border, RoundedCornerShape(12.dp)),
                colors = CardDefaults.cardColors(containerColor = CardBg),
                shape = RoundedCornerShape(12.dp)
            ) {
                Column(modifier = Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(text = "ALERT TYPE", style = MaterialTheme.typography.bodyMedium.copy(color = TextMuted))
                        Text(text = alert.alertType.replace("_", " ").uppercase(), style = MaterialTheme.typography.bodyMedium.copy(color = Color.White, fontWeight = FontWeight.Bold))
                    }

                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(text = "SEVERITY", style = MaterialTheme.typography.bodyMedium.copy(color = TextMuted))
                        Text(text = alert.severity.uppercase(), style = MaterialTheme.typography.bodyMedium.copy(color = SafeRed, fontWeight = FontWeight.Bold))
                    }

                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(text = "TRIGGERED AT", style = MaterialTheme.typography.bodyMedium.copy(color = TextMuted))
                        Text(text = alert.createdAt.replace("T", " ").substringBefore("."), style = MaterialTheme.typography.bodyMedium.copy(color = Color.White))
                    }
                }
            }

            Spacer(modifier = Modifier.height(48.dp))

            // Speed Dial Police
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
                Text(text = "CALL EMERGENCY SERVICES (112)", color = Color.Black, fontWeight = FontWeight.Bold)
            }

            Spacer(modifier = Modifier.height(16.dp))

            // View Live Tracking
            PrimaryButton(
                text = "VIEW LIVE TRACKING",
                onClick = {
                    // Navigate using share token if available or alert's session id
                    alert.sessionId?.let { onNavigateToLiveTracking(it) }
                }
            )

            Spacer(modifier = Modifier.height(16.dp))

            // Dismiss
            Button(
                onClick = onNavigateBack,
                modifier = Modifier.fillMaxWidth().height(56.dp),
                colors = ButtonDefaults.buttonColors(containerColor = CardBg),
                shape = RoundedCornerShape(10.dp),
                border = BorderStroke(1.dp, Border)
            ) {
                Text(text = "DISMISS", color = Color.White, fontWeight = FontWeight.Bold)
            }
        } ?: run {
            Text(text = "Resolving distress signals...", color = TextMuted)
        }
    }
}
