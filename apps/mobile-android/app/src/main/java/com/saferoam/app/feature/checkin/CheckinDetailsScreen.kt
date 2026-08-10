package com.saferoam.app.feature.checkin

import com.saferoam.app.core.ui.AppLayout

import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Alarm
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Error
import androidx.compose.material.icons.filled.Notifications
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
import com.saferoam.app.data.remote.dto.CheckinResponse
import com.saferoam.app.feature.contacts.ContactsUiState
import com.saferoam.app.feature.contacts.ContactsViewModel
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

private fun calculateTimeRemaining(deadlineStr: String): String {
    val date = parseIsoDate(deadlineStr) ?: return ""
    val diff = date.time - System.currentTimeMillis()
    if (diff <= 0) {
        return "Expired"
    }
    val hours = diff / (1000 * 60 * 60)
    val minutes = (diff % (1000 * 60 * 60)) / (1000 * 60)
    return if (hours > 0) {
        "$hours hr $minutes min left"
    } else {
        "$minutes min left"
    }
}

@Composable
fun CheckinDetailsScreen(
    viewModel: CheckinViewModel,
    contactsViewModel: ContactsViewModel,
    onNavigateBack: () -> Unit
) {
    val checkinState by viewModel.selectedCheckin.collectAsState()
    val contactsState by contactsViewModel.uiState.collectAsState()
    val context = LocalContext.current

    LaunchedEffect(Unit) {
        contactsViewModel.fetchContacts()
    }

    val contactNamesMap = remember(contactsState) {
        if (contactsState is ContactsUiState.Success) {
            (contactsState as ContactsUiState.Success).contacts.associate { it.id to it.contactName }
        } else {
            emptyMap()
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Background)
            .padding(18.dp)
            ) {
        

        Spacer(modifier = Modifier.height(16.dp))

        checkinState?.let { checkin ->
            val isPending = checkin.status.equals("pending", ignoreCase = true)
            val isConfirmed = checkin.status.equals("confirmed", ignoreCase = true) || checkin.confirmedAt != null
            val isMissed = checkin.status.equals("missed", ignoreCase = true)
            val isCancelled = checkin.status.equals("cancelled", ignoreCase = true)

            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState()),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Spacer(modifier = Modifier.height(16.dp))

                // Icon and Main Status Title
                val statusIcon = when {
                    isConfirmed -> Icons.Default.CheckCircle
                    isMissed -> Icons.Default.Error
                    else -> Icons.Default.Alarm
                }
                val statusColor = when {
                    isConfirmed -> SafeGreen
                    isMissed -> SafeRed
                    isCancelled -> TextMuted
                    else -> SafeAmber
                }
                val statusText = when {
                    isConfirmed -> "Check-In Confirmed"
                    isMissed -> "Missed Deadline"
                    isCancelled -> "Check-In Cancelled"
                    else -> "Pending Safe Check-In"
                }

                Icon(
                    imageVector = statusIcon,
                    contentDescription = null,
                    tint = statusColor,
                    modifier = Modifier.size(72.dp)
                )

                Spacer(modifier = Modifier.height(12.dp))

                Text(
                    text = statusText,
                    style = MaterialTheme.typography.titleLarge.copy(
                        fontWeight = FontWeight.Bold,
                        color = Color.White
                    ),
                    textAlign = TextAlign.Center
                )

                Spacer(modifier = Modifier.height(24.dp))

                // Details Card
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
                                text = "MESSAGE / CONTEXT",
                                style = MaterialTheme.typography.labelSmall.copy(color = TextMuted)
                            )
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(
                                text = checkin.message ?: "No custom message defined",
                                style = MaterialTheme.typography.bodyLarge.copy(color = Color.White)
                            )
                        }

                        HorizontalDivider(color = Border)

                        Column {
                            Text(
                                text = "DEADLINE",
                                style = MaterialTheme.typography.labelSmall.copy(color = TextMuted)
                            )
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(
                                text = formatDeadline(checkin.deadline),
                                style = MaterialTheme.typography.bodyLarge.copy(
                                    color = Color.White,
                                    fontWeight = FontWeight.Bold
                                )
                            )
                        }

                        if (isPending) {
                            HorizontalDivider(color = Border)
                            Column {
                                Text(
                                    text = "TIME REMAINING",
                                    style = MaterialTheme.typography.labelSmall.copy(color = TextMuted)
                                )
                                Spacer(modifier = Modifier.height(4.dp))
                                Text(
                                    text = calculateTimeRemaining(checkin.deadline),
                                    style = MaterialTheme.typography.bodyLarge.copy(
                                        color = SafeRed,
                                        fontWeight = FontWeight.Bold
                                    )
                                )
                            }
                        }

                        if (isConfirmed && checkin.confirmedAt != null) {
                            HorizontalDivider(color = Border)
                            Column {
                                Text(
                                    text = "CONFIRMED AT",
                                    style = MaterialTheme.typography.labelSmall.copy(color = TextMuted)
                                )
                                Spacer(modifier = Modifier.height(4.dp))
                                Text(
                                    text = formatDeadline(checkin.confirmedAt),
                                    style = MaterialTheme.typography.bodyMedium.copy(color = SafeGreen)
                                )
                            }
                        }
                    }
                }

                Spacer(modifier = Modifier.height(16.dp))

                // Contacts Card
                val contactNames = checkin.contactIds?.mapNotNull { contactNamesMap[it] } ?: emptyList()
                val contactsStr = if (contactNames.isEmpty()) "None" else contactNames.joinToString(", ")

                Card(
                    modifier = Modifier
                        .fillMaxWidth()
                        .border(1.dp, Border, RoundedCornerShape(12.dp)),
                    colors = CardDefaults.cardColors(containerColor = CardBg),
                    shape = RoundedCornerShape(12.dp)
                ) {
                    Row(
                        modifier = Modifier.padding(16.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Default.Notifications,
                            contentDescription = null,
                            tint = TextMuted,
                            modifier = Modifier.size(24.dp)
                        )
                        Column {
                            Text(
                                text = "NOTIFIED CONTACTS",
                                style = MaterialTheme.typography.labelSmall.copy(color = TextMuted)
                            )
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(
                                text = contactsStr,
                                style = MaterialTheme.typography.bodyMedium.copy(
                                    color = Color.White,
                                    fontWeight = FontWeight.SemiBold
                                )
                            )
                        }
                    }
                }

                Spacer(modifier = Modifier.height(32.dp))

                if (isPending) {
                    PrimaryButton(
                        text = "I AM SAFE (CONFIRM CHECK-IN)",
                        onClick = {
                            viewModel.confirmCheckin(checkin.id) {
                                Toast.makeText(context, "You're safe! Contacts have been notified.", Toast.LENGTH_SHORT).show()
                                onNavigateBack()
                            }
                        }
                    )

                    Spacer(modifier = Modifier.height(12.dp))

                    Button(
                        onClick = {
                            viewModel.cancelCheckin(checkin.id) {
                                Toast.makeText(context, "Check-in cancelled.", Toast.LENGTH_SHORT).show()
                                onNavigateBack()
                            }
                        },
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(50.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = SafeRedGlow),
                        shape = RoundedCornerShape(10.dp),
                        border = BorderStroke(1.dp, SafeRed.copy(alpha = 0.3f))
                    ) {
                        Text(text = "CANCEL SWITCH / DELETE", color = SafeRed, fontWeight = FontWeight.Bold)
                    }
                }
            }
        } ?: run {
            Box(
                modifier = Modifier.fillMaxSize(),
                contentAlignment = Alignment.Center
            ) {
                Text(text = "No check-in selected.", color = TextMuted)
            }
        }
    }
}
