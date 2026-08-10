package com.saferoam.app.feature.checkin

import com.saferoam.app.core.ui.AppLayout

import android.widget.Toast
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Alarm
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.core.ui.EmptyView
import com.saferoam.app.core.ui.LoadingView
import com.saferoam.app.core.ui.SafeToolbar
import com.saferoam.app.core.ui.SafePullToRefresh
import com.saferoam.app.core.ui.OnResume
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
fun CheckinListScreen(
    viewModel: CheckinViewModel,
    contactsViewModel: ContactsViewModel,
    onNavigateToCreateCheckin: () -> Unit,
    onNavigateToDetails: (CheckinResponse) -> Unit,
    onNavigateBack: () -> Unit
) {
    val uiState by viewModel.uiState.collectAsState()
    val contactsState by contactsViewModel.uiState.collectAsState()
    val context = LocalContext.current
    var isPastExpanded by remember { mutableStateOf(false) }

    OnResume {
        viewModel.fetchCheckins()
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

        var isRefreshing by remember { mutableStateOf(false) }
        LaunchedEffect(uiState) {
            if (uiState !is CheckinUiState.Loading) {
                isRefreshing = false
            }
        }

        Box(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
        ) {
            SafePullToRefresh(
                isRefreshing = isRefreshing,
                onRefresh = {
                    isRefreshing = true
                    viewModel.fetchCheckins()
                    contactsViewModel.fetchContacts()
                }
            ) {
                when (val state = uiState) {
                    is CheckinUiState.Idle, is CheckinUiState.Loading -> {
                        if (!isRefreshing) {
                            LoadingView()
                        } else {
                            val checkins = (viewModel.uiState.value as? CheckinUiState.Success)?.checkins ?: emptyList()
                            CheckinsLazyList(
                                checkins = checkins,
                                contactNamesMap = contactNamesMap,
                                isPastExpanded = isPastExpanded,
                                onPastExpandedChange = { isPastExpanded = it },
                                onNavigateToDetails = onNavigateToDetails,
                                onConfirmCheckin = { id ->
                                    viewModel.confirmCheckin(id) {
                                        Toast.makeText(context, "You are safe! Contacts notified.", Toast.LENGTH_SHORT).show()
                                    }
                                },
                                onCancelCheckin = { id ->
                                    viewModel.cancelCheckin(id) {
                                        Toast.makeText(context, "Check-in cancelled.", Toast.LENGTH_SHORT).show()
                                    }
                                },
                                context = context
                            )
                        }
                    }
                    is CheckinUiState.Error -> {
                        EmptyView(title = "No Check-ins", message = "Offline fallback check-in list.", icon = Icons.Default.Alarm)
                    }
                    is CheckinUiState.Success -> {
                        CheckinsLazyList(
                            checkins = state.checkins,
                            contactNamesMap = contactNamesMap,
                            isPastExpanded = isPastExpanded,
                            onPastExpandedChange = { isPastExpanded = it },
                            onNavigateToDetails = onNavigateToDetails,
                            onConfirmCheckin = { id ->
                                viewModel.confirmCheckin(id) {
                                    Toast.makeText(context, "You are safe! Contacts notified.", Toast.LENGTH_SHORT).show()
                                }
                            },
                            onCancelCheckin = { id ->
                                viewModel.cancelCheckin(id) {
                                    Toast.makeText(context, "Check-in cancelled.", Toast.LENGTH_SHORT).show()
                                }
                            },
                            context = context
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun CheckinsLazyList(
    checkins: List<CheckinResponse>,
    contactNamesMap: Map<String, String>,
    isPastExpanded: Boolean,
    onPastExpandedChange: (Boolean) -> Unit,
    onNavigateToDetails: (CheckinResponse) -> Unit,
    onConfirmCheckin: (String) -> Unit,
    onCancelCheckin: (String) -> Unit,
    context: android.content.Context
) {
    val activeCheckins = checkins.filter { it.status.equals("pending", ignoreCase = true) }
    val pastCheckins = checkins.filter { !it.status.equals("pending", ignoreCase = true) }

    LazyColumn(
        verticalArrangement = Arrangement.spacedBy(16.dp),
        modifier = Modifier.fillMaxSize()
    ) {
        item {
            Text(
                text = "ACTIVE CHECK-INS",
                style = MaterialTheme.typography.labelMedium.copy(
                    color = TextMuted,
                    fontWeight = FontWeight.Bold
                ),
                modifier = Modifier.padding(bottom = 8.dp)
            )
        }

        if (activeCheckins.isEmpty()) {
            item {
                Card(
                    modifier = Modifier
                        .fillMaxWidth()
                        .border(1.dp, Border, RoundedCornerShape(12.dp)),
                    colors = CardDefaults.cardColors(containerColor = CardBg),
                    shape = RoundedCornerShape(12.dp)
                ) {
                    Text(
                        text = "No active check-ins. Create one to stay safe during dates, meetings, or travel.",
                        style = MaterialTheme.typography.bodyMedium.copy(color = TextMuted),
                        modifier = Modifier.padding(16.dp),
                        textAlign = TextAlign.Center
                    )
                }
            }
        } else {
            items(activeCheckins) { checkin ->
                val contactNames = checkin.contactIds?.mapNotNull { contactNamesMap[it] } ?: emptyList()
                val contactsStr = if (contactNames.isEmpty()) "None" else contactNames.joinToString(", ")

                Card(
                    modifier = Modifier
                        .fillMaxWidth()
                        .border(1.dp, Border, RoundedCornerShape(16.dp))
                        .clickable { onNavigateToDetails(checkin) },
                    colors = CardDefaults.cardColors(containerColor = CardBg),
                    shape = RoundedCornerShape(16.dp)
                ) {
                    Column(modifier = Modifier.padding(16.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                modifier = Modifier.weight(1f)
                            ) {
                                Icon(
                                    imageVector = Icons.Default.Alarm,
                                    contentDescription = null,
                                    tint = SafeRed,
                                    modifier = Modifier.size(20.dp)
                                )
                                Text(
                                    text = checkin.message ?: "Safety Check-In",
                                    style = MaterialTheme.typography.titleMedium.copy(
                                        color = Color.White,
                                        fontWeight = FontWeight.Bold
                                    ),
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }

                            Row(
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                IconButton(
                                    onClick = { onConfirmCheckin(checkin.id) },
                                    modifier = Modifier
                                        .size(36.dp)
                                        .background(SafeGreenGlow, CircleShape)
                                        .border(1.dp, SafeGreen, CircleShape)
                                ) {
                                    Icon(
                                        imageVector = Icons.Default.Check,
                                        contentDescription = "Confirm Safe",
                                        tint = SafeGreen,
                                        modifier = Modifier.size(18.dp)
                                    )
                                }

                                IconButton(
                                    onClick = { onCancelCheckin(checkin.id) },
                                    modifier = Modifier
                                        .size(36.dp)
                                        .background(SafeRedGlow, CircleShape)
                                        .border(1.dp, SafeRed, CircleShape)
                                ) {
                                    Icon(
                                        imageVector = Icons.Default.Close,
                                        contentDescription = "Cancel Check-in",
                                        tint = SafeRed,
                                        modifier = Modifier.size(18.dp)
                                    )
                                }
                            }
                        }

                        Spacer(modifier = Modifier.height(12.dp))

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Column {
                                Text(
                                    text = "DEADLINE",
                                    style = MaterialTheme.typography.labelSmall.copy(color = TextMuted)
                                )
                                Text(
                                    text = formatDeadline(checkin.deadline),
                                    style = MaterialTheme.typography.bodyMedium.copy(color = Color.White)
                                )
                            }
                            Column(horizontalAlignment = Alignment.End) {
                                Text(
                                    text = "TIME REMAINING",
                                    style = MaterialTheme.typography.labelSmall.copy(color = TextMuted)
                                )
                                Text(
                                    text = calculateTimeRemaining(checkin.deadline),
                                    style = MaterialTheme.typography.bodyMedium.copy(
                                        color = SafeRed,
                                        fontWeight = FontWeight.Bold
                                    )
                                )
                            }
                        }

                        Spacer(modifier = Modifier.height(8.dp))

                        HorizontalDivider(color = Border, thickness = 1.dp)

                        Spacer(modifier = Modifier.height(8.dp))

                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Default.Notifications,
                                contentDescription = null,
                                tint = TextMuted,
                                modifier = Modifier.size(14.dp)
                            )
                            Text(
                                text = "Alerts: $contactsStr",
                                style = MaterialTheme.typography.bodySmall.copy(color = TextMuted)
                            )
                        }
                    }
                }
            }
        }

        item {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { onPastExpandedChange(!isPastExpanded) }
                    .padding(vertical = 8.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "PAST CHECK-INS",
                    style = MaterialTheme.typography.labelMedium.copy(
                        color = TextMuted,
                        fontWeight = FontWeight.Bold
                    )
                )
                Icon(
                    imageVector = if (isPastExpanded) Icons.Default.KeyboardArrowUp else Icons.Default.KeyboardArrowDown,
                    contentDescription = if (isPastExpanded) "Collapse" else "Expand",
                    tint = TextMuted
                )
            }
        }

        if (isPastExpanded) {
            if (pastCheckins.isEmpty()) {
                item {
                    Text(
                        text = "No past check-ins yet.",
                        style = MaterialTheme.typography.bodyMedium.copy(color = TextMuted),
                        modifier = Modifier.fillMaxWidth().padding(vertical = 16.dp),
                        textAlign = TextAlign.Center
                    )
                }
            } else {
                items(pastCheckins) { checkin ->
                    val isConfirmed = checkin.status.equals("confirmed", true) || checkin.confirmedAt != null
                    val isMissed = checkin.status.equals("missed", true)

                    val badgeColor = when {
                        isConfirmed -> SafeGreen
                        isMissed -> SafeRed
                        else -> TextMuted
                    }
                    val badgeBg = when {
                        isConfirmed -> SafeGreenGlow
                        isMissed -> SafeRedGlow
                        else -> Border
                    }
                    val badgeText = when {
                        isConfirmed -> "COMPLETED"
                        isMissed -> "MISSED"
                        else -> "CANCELLED"
                    }

                    Card(
                        modifier = Modifier
                            .fillMaxWidth()
                            .border(1.dp, Border, RoundedCornerShape(12.dp))
                            .clickable { onNavigateToDetails(checkin) },
                        colors = CardDefaults.cardColors(containerColor = CardBg),
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Row(
                            modifier = Modifier.padding(16.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = checkin.message ?: "Safety Check-In",
                                    style = MaterialTheme.typography.bodyLarge.copy(
                                        color = Color.White,
                                        fontWeight = FontWeight.Bold
                                    ),
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Spacer(modifier = Modifier.height(4.dp))
                                Text(
                                    text = formatDeadline(checkin.deadline),
                                    style = MaterialTheme.typography.bodySmall.copy(color = TextMuted)
                                )
                            }

                            Box(
                                modifier = Modifier
                                    .background(badgeBg, RoundedCornerShape(4.dp))
                                    .border(1.dp, badgeColor, RoundedCornerShape(4.dp))
                                    .padding(horizontal = 8.dp, vertical = 4.dp)
                            ) {
                                Text(
                                    text = badgeText,
                                    style = MaterialTheme.typography.labelSmall.copy(
                                        color = badgeColor,
                                        fontWeight = FontWeight.Bold
                                    )
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
