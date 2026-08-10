package com.saferoam.app.feature.checkin

import com.saferoam.app.core.ui.AppLayout

import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Alarm
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Check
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
import com.saferoam.app.core.ui.SafeToolbar
import com.saferoam.app.theme.*
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

private fun parseIsoDate(dateStr: String): Date? {
    val formats = listOf(
        "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
        "yyyy-MM-dd'T'HH:mm:ss'Z'",
        "yyyy-MM-dd'T'HH:mm:ss",
        "yyyy-MM-dd HH:mm:ss"
    )
    for (format in formats) {
        try {
            val parser = SimpleDateFormat(format, Locale.getDefault()).apply {
                timeZone = TimeZone.getTimeZone("UTC")
            }
            return parser.parse(dateStr)
        } catch (e: Exception) {
            // continue
        }
    }
    return null
}

private fun formatDeadline(deadlineStr: String): String {
    val date = parseIsoDate(deadlineStr) ?: return deadlineStr
    val formatter = SimpleDateFormat("MMM dd, yyyy h:mm a", Locale.getDefault())
    return formatter.format(date)
}

private fun calculateOverdueTime(deadlineStr: String): String {
    val date = parseIsoDate(deadlineStr) ?: return "Overdue"
    val diff = System.currentTimeMillis() - date.time
    if (diff <= 0) {
        return "due soon"
    }
    val minutes = diff / (1000 * 60)
    val hours = minutes / 60
    return if (hours > 0) {
        "$hours hr ${minutes % 60} min overdue"
    } else {
        "$minutes min overdue"
    }
}

@Composable
fun MissedCheckinAlertScreen(
    viewModel: CheckinViewModel,
    checkinId: String,
    onNavigateBack: () -> Unit
) {
    val context = LocalContext.current
    val checkinState by viewModel.selectedCheckin.collectAsState()
    var acknowledged by remember { mutableStateOf(false) }

    LaunchedEffect(checkinId) {
        viewModel.getCheckinById(checkinId)
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Background)
            .padding(18.dp)
            ) {
        

        Spacer(modifier = Modifier.height(16.dp))

        checkinState?.let { checkin ->
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState()),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                // Emergency Alert Banner
                Card(
                    modifier = Modifier
                        .fillMaxWidth()
                        .border(1.dp, SafeRed, RoundedCornerShape(12.dp)),
                    colors = CardDefaults.cardColors(containerColor = SafeRedGlow),
                    shape = RoundedCornerShape(12.dp)
                ) {
                    Row(
                        modifier = Modifier.padding(16.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Default.Alarm,
                            contentDescription = null,
                            tint = SafeRed,
                            modifier = Modifier.size(36.dp)
                        )
                        Column {
                            Text(
                                text = "MISSED CHECK-IN",
                                style = MaterialTheme.typography.labelMedium.copy(
                                    color = SafeRed,
                                    fontWeight = FontWeight.Bold
                                )
                            )
                            Text(
                                text = "A user has missed their scheduled safety check-in.",
                                style = MaterialTheme.typography.bodyMedium.copy(color = Color.White)
                            )
                        }
                    }
                }

                Spacer(modifier = Modifier.height(24.dp))

                // Detail Information
                Card(
                    modifier = Modifier
                        .fillMaxWidth()
                        .border(1.dp, Border, RoundedCornerShape(12.dp)),
                    colors = CardDefaults.cardColors(containerColor = CardBg),
                    shape = RoundedCornerShape(12.dp)
                ) {
                    Column(
                        modifier = Modifier.padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(16.dp)
                    ) {
                        Column {
                            Text(
                                text = "ALERT DETAILS",
                                style = MaterialTheme.typography.labelSmall.copy(color = TextMuted)
                            )
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(
                                text = "User missed their safety check-in.",
                                style = MaterialTheme.typography.titleMedium.copy(
                                    color = Color.White,
                                    fontWeight = FontWeight.Bold
                                )
                            )
                        }

                        HorizontalDivider(color = Border)

                        Column {
                            Text(
                                text = "MESSAGE / CONTEXT",
                                style = MaterialTheme.typography.labelSmall.copy(color = TextMuted)
                            )
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(
                                text = checkin.message ?: "No custom message was provided.",
                                style = MaterialTheme.typography.bodyLarge.copy(color = Color.White)
                            )
                        }

                        HorizontalDivider(color = Border)

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Column {
                                Text(
                                    text = "EXPECTED CHECK-IN",
                                    style = MaterialTheme.typography.labelSmall.copy(color = TextMuted)
                                )
                                Text(
                                    text = formatDeadline(checkin.deadline),
                                    style = MaterialTheme.typography.bodyMedium.copy(color = Color.White)
                                )
                            }
                            Column(horizontalAlignment = Alignment.End) {
                                Text(
                                    text = "TIME ELAPSED",
                                    style = MaterialTheme.typography.labelSmall.copy(color = TextMuted)
                                )
                                Text(
                                    text = calculateOverdueTime(checkin.deadline),
                                    style = MaterialTheme.typography.bodyMedium.copy(
                                        color = SafeRed,
                                        fontWeight = FontWeight.Bold
                                    )
                                )
                            }
                        }

                        HorizontalDivider(color = Border)

                        Column {
                            Text(
                                text = "LAST KNOWN LOCATION",
                                style = MaterialTheme.typography.labelSmall.copy(color = TextMuted)
                            )
                            Spacer(modifier = Modifier.height(6.dp))
                            // Mock Location/Address Card
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .background(Border.copy(alpha = 0.3f), RoundedCornerShape(8.dp))
                                    .padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.Default.LocationOn,
                                    contentDescription = null,
                                    tint = SafeRed,
                                    modifier = Modifier.size(20.dp)
                                )
                                Text(
                                    text = "Koramangala 4th Block, Bengaluru, Karnataka 560034",
                                    style = MaterialTheme.typography.bodyMedium.copy(color = Color.White)
                                )
                            }
                        }
                    }
                }

                Spacer(modifier = Modifier.height(24.dp))

                // Action Buttons
                if (!acknowledged) {
                    Button(
                        onClick = {
                            val intent = Intent(Intent.ACTION_DIAL, Uri.parse("tel:9988776655"))
                            context.startActivity(intent)
                        },
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(50.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = SafeBlue),
                        shape = RoundedCornerShape(10.dp)
                    ) {
                        Icon(imageVector = Icons.Default.Call, contentDescription = null, tint = Color.White)
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(text = "CALL USER", color = Color.White, fontWeight = FontWeight.Bold)
                    }

                    Spacer(modifier = Modifier.height(12.dp))

                    Button(
                        onClick = {
                            val intent = Intent(Intent.ACTION_VIEW, Uri.parse("geo:12.971598,77.594562?q=12.971598,77.594562(Last+Known+Location)"))
                            context.startActivity(intent)
                        },
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(50.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = CardBg),
                        shape = RoundedCornerShape(10.dp),
                        border = BorderStroke(1.dp, Border)
                    ) {
                        Icon(imageVector = Icons.Default.LocationOn, contentDescription = null, tint = SafeRed)
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(text = "VIEW LIVE LOCATION", color = Color.White, fontWeight = FontWeight.Bold)
                    }

                    Spacer(modifier = Modifier.height(12.dp))

                    PrimaryButton(
                        text = "I'VE CONTACTED THEM",
                        onClick = {
                            acknowledged = true
                            Toast.makeText(context, "Acknowledgment submitted.", Toast.LENGTH_SHORT).show()
                        }
                    )
                } else {
                    Card(
                        modifier = Modifier
                            .fillMaxWidth()
                            .border(1.dp, SafeGreen, RoundedCornerShape(12.dp)),
                        colors = CardDefaults.cardColors(containerColor = SafeGreenGlow),
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Row(
                            modifier = Modifier.padding(16.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.Center
                        ) {
                            Icon(imageVector = Icons.Default.Check, contentDescription = null, tint = SafeGreen)
                            Spacer(modifier = Modifier.width(8.dp))
                            Text(
                                text = "Acknowledge recorded. Thank you.",
                                color = SafeGreen,
                                fontWeight = FontWeight.Bold
                            )
                        }
                    }
                }

                Spacer(modifier = Modifier.height(24.dp))

                Text(
                    text = "This alert was triggered automatically because they did not confirm safety by the deadline.",
                    style = MaterialTheme.typography.bodySmall.copy(color = TextMuted),
                    textAlign = TextAlign.Center,
                    modifier = Modifier.padding(horizontal = 16.dp)
                )

                Spacer(modifier = Modifier.height(16.dp))

                TextButton(
                    onClick = {
                        val browserIntent = Intent(Intent.ACTION_VIEW, Uri.parse("https://saferoam.app/info"))
                        context.startActivity(browserIntent)
                    }
                ) {
                    Text(
                        text = "Not an emergency? Learn about SafeRoam check-ins",
                        color = SafeBlue,
                        style = MaterialTheme.typography.bodySmall
                    )
                }
                
                Spacer(modifier = Modifier.height(24.dp))
            }
        } ?: run {
            Box(
                modifier = Modifier.fillMaxSize(),
                contentAlignment = Alignment.Center
            ) {
                CircularProgressIndicator(color = SafeRed)
            }
        }
    }
}
