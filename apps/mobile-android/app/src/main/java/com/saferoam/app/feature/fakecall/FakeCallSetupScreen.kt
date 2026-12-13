package com.saferoam.app.feature.fakecall

import com.saferoam.app.core.ui.AppLayout

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Phone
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
fun FakeCallSetupScreen(
    onTriggerFakeCall: (callerName: String, delaySeconds: Int) -> Unit,
    onNavigateBack: () -> Unit
) {
    val context = LocalContext.current

    var callerName by remember { mutableStateOf("Mom") }
    var callerNameError by remember { mutableStateOf<String?>(null) }
    var selectedDelay by remember { mutableStateOf(10) } // Default 10 seconds
    val delays = listOf(0, 10, 30, 60, 300)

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
            imageVector = Icons.Default.Phone,
            contentDescription = null,
            tint = SafeRed,
            modifier = Modifier.size(72.dp)
        )

        Spacer(modifier = Modifier.height(24.dp))

        Text(
            text = "QUICK-SELECT CALLER ID",
            style = MaterialTheme.typography.labelLarge.copy(color = TextPrimary.copy(alpha = 0.5f)),
            modifier = Modifier.align(Alignment.Start)
        )
        Spacer(modifier = Modifier.height(8.dp))
        Row(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.fillMaxWidth()
        ) {
            val quickCallers = listOf("Mom", "Dad", "Friend", "Office")
            quickCallers.forEach { name ->
                val isSelected = callerName == name
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .height(40.dp)
                        .background(CardBg, RoundedCornerShape(20.dp))
                        .border(
                            width = 1.dp,
                            color = if (isSelected) SafeRed else Border,
                            shape = RoundedCornerShape(20.dp)
                        )
                        .clickable {
                            callerName = name
                            callerNameError = null
                        },
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = name,
                        style = MaterialTheme.typography.bodyMedium.copy(
                            fontWeight = FontWeight.Bold,
                            color = if (isSelected) SafeRed else TextPrimary
                        )
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(16.dp))

        CustomTextField(
            value = callerName,
            onValueChange = {
                callerName = it
                callerNameError = null
            },
            label = "Or enter custom Caller Name / ID",
            error = callerNameError
        )

        Spacer(modifier = Modifier.height(24.dp))

        Text(
            text = "TRIGGER DELAY",
            style = MaterialTheme.typography.labelLarge.copy(color = TextPrimary.copy(alpha = 0.5f)),
            modifier = Modifier.align(Alignment.Start)
        )
        Text(
            text = "Choose how long before the phone begins ringing.",
            style = MaterialTheme.typography.bodySmall.copy(color = TextMuted),
            modifier = Modifier.align(Alignment.Start)
        )

        Spacer(modifier = Modifier.height(12.dp))

        Row(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.fillMaxWidth()
        ) {
            delays.forEach { delay ->
                val isSelected = selectedDelay == delay
                val label = when (delay) {
                    0 -> "Now"
                    60 -> "1 min"
                    300 -> "5 min"
                    else -> "${delay}s"
                }
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .height(48.dp)
                        .background(CardBg, RoundedCornerShape(8.dp))
                        .border(
                            width = if (isSelected) 1.5.dp else 1.dp,
                            color = if (isSelected) SafeRed else Border,
                            shape = RoundedCornerShape(8.dp)
                        )
                        .clickable { selectedDelay = delay },
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = label,
                        style = MaterialTheme.typography.bodyMedium.copy(
                            fontWeight = FontWeight.Bold,
                            color = if (isSelected) SafeRed else TextPrimary
                        )
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(48.dp))

        PrimaryButton(
            text = "SET FAKE INCOMING CALL",
            onClick = {
                if (callerName.isBlank()) {
                    callerNameError = "Caller ID is required"
                } else {
                    callerNameError = null
                    Toast.makeText(context, "Fake call scheduled in $selectedDelay seconds", Toast.LENGTH_SHORT).show()
                    onTriggerFakeCall(callerName.trim(), selectedDelay)
                }
            }
        )
    }
}
