package com.saferoam.app.feature.alerts

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.DoneAll
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.core.ui.EmptyView
import com.saferoam.app.core.ui.LoadingView
import com.saferoam.app.core.ui.SafeToolbar
import com.saferoam.app.core.ui.SafePullToRefresh
import com.saferoam.app.core.ui.OnResume
import com.saferoam.app.data.remote.dto.AlertResponse
import com.saferoam.app.theme.*

import com.saferoam.app.core.ui.AppLayout

@Composable
fun AlertCenterScreen(
    viewModel: AlertViewModel,
    onNavigateToDetails: (String) -> Unit,
    onNavigateBack: () -> Unit
) {
    val uiState by viewModel.uiState.collectAsState()
    var unreadOnly by remember { mutableStateOf(false) }
    var isRefreshing by remember { mutableStateOf(false) }
    var isFirstLoad by remember { mutableStateOf(true) }

    LaunchedEffect(uiState) {
        if (uiState !is AlertsUiState.Loading) {
            isRefreshing = false
        }
    }

    OnResume {
        if (!isFirstLoad) {
            viewModel.fetchAlerts(unreadOnly)
        }
        isFirstLoad = false
    }

    LaunchedEffect(unreadOnly) {
        viewModel.fetchAlerts(unreadOnly)
    }

    AppLayout(
        topBar = {
            SafeToolbar(
                title = "Alert Center",
                onBackClick = onNavigateBack,
                actions = {
                    IconButton(onClick = { viewModel.markAllRead() }) {
                        Icon(imageVector = Icons.Default.DoneAll, contentDescription = "Mark All Read", tint = SafeGreen)
                    }
                }
            )
        }
    ) { _ ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 18.dp)
        ) {

        Spacer(modifier = Modifier.height(12.dp))

        // Filter tabs
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Button(
                onClick = { unreadOnly = false },
                colors = ButtonDefaults.buttonColors(
                    containerColor = if (!unreadOnly) CardBgSecondary else CardBg
                ),
                shape = RoundedCornerShape(20.dp),
                border = BorderStroke(1.dp, if (!unreadOnly) SafeRed else Border)
            ) {
                Text(text = "ALL ALERTS", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 12.sp)
            }

            Button(
                onClick = { unreadOnly = true },
                colors = ButtonDefaults.buttonColors(
                    containerColor = if (unreadOnly) CardBgSecondary else CardBg
                ),
                shape = RoundedCornerShape(20.dp),
                border = BorderStroke(1.dp, if (unreadOnly) SafeRed else Border)
            ) {
                Text(text = "UNREAD", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 12.sp)
            }
        }

        Spacer(modifier = Modifier.height(16.dp))

        Box(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
        ) {
            SafePullToRefresh(
                isRefreshing = isRefreshing,
                onRefresh = {
                    isRefreshing = true
                    viewModel.fetchAlerts(unreadOnly)
                }
            ) {
                when (val state = uiState) {
                    is AlertsUiState.Idle -> LoadingView()
                    is AlertsUiState.Loading -> {
                        if (!isRefreshing) {
                            LoadingView()
                        } else {
                            val currentAlerts = (viewModel.uiState.value as? AlertsUiState.Success)?.alerts ?: emptyList()
                            if (currentAlerts.isEmpty()) {
                                EmptyView(
                                    title = "No Incoming Alerts",
                                    message = if (unreadOnly) "You have no unread security notifications." else "Your safety feed is quiet.",
                                    icon = Icons.Default.Notifications
                                )
                            } else {
                                LazyColumn(
                                    verticalArrangement = Arrangement.spacedBy(12.dp),
                                    modifier = Modifier.fillMaxSize()
                                ) {
                                    items(currentAlerts) { alert ->
                                        AlertItemCard(alert = alert, onClick = { onNavigateToDetails(alert.id) })
                                    }
                                }
                            }
                        }
                    }
                    is AlertsUiState.Error -> {
                        EmptyView(
                            title = "Error Loading Alerts",
                            message = state.message,
                            icon = Icons.Default.Notifications
                        )
                    }
                    is AlertsUiState.Success -> {
                        if (state.alerts.isEmpty()) {
                            EmptyView(
                                title = "No Incoming Alerts",
                                message = if (unreadOnly) "You have no unread security notifications." else "Your safety feed is quiet.",
                                icon = Icons.Default.Notifications
                            )
                        } else {
                            LazyColumn(
                                verticalArrangement = Arrangement.spacedBy(12.dp),
                                modifier = Modifier.fillMaxSize()
                            ) {
                                items(state.alerts) { alert ->
                                    AlertItemCard(alert = alert, onClick = { onNavigateToDetails(alert.id) })
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
}

@Composable
fun AlertItemCard(
    alert: AlertResponse,
    onClick: () -> Unit
) {
    val severityColor = when (alert.severity.lowercase()) {
        "critical" -> SafeRed
        "high" -> SafeRed
        "medium" -> SafeAmber
        else -> SafeBlue
    }

    val severityBg = when (alert.severity.lowercase()) {
        "critical" -> SafeRedGlow
        "high" -> SafeRedGlow
        "medium" -> SafeAmberGlow
        else -> SafeBlueGlow
    }

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .background(CardBg, RoundedCornerShape(12.dp))
            .border(
                1.dp,
                if (!alert.isRead) SafeRed.copy(alpha = 0.5f) else Border,
                RoundedCornerShape(12.dp)
            )
            .clickable { onClick() }
            .padding(16.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        text = alert.alertType.replace("_", " ").uppercase(),
                        style = MaterialTheme.typography.bodyLarge.copy(
                            fontWeight = FontWeight.Bold,
                            color = Color.White
                        )
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    if (!alert.isRead) {
                        Box(
                            modifier = Modifier
                                .size(8.dp)
                                .background(SafeRed, RoundedCornerShape(4.dp))
                        )
                    }
                }

                Spacer(modifier = Modifier.height(6.dp))

                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Text(
                        text = "Triggered: ${alert.createdAt.substringBefore("T")}",
                        style = MaterialTheme.typography.bodySmall.copy(color = TextMuted)
                    )
                    Box(
                        modifier = Modifier
                            .background(severityBg, RoundedCornerShape(4.dp))
                            .border(1.dp, severityColor, RoundedCornerShape(4.dp))
                            .padding(horizontal = 6.dp, vertical = 2.dp)
                    ) {
                        Text(
                            text = alert.severity.uppercase(),
                            style = MaterialTheme.typography.labelSmall.copy(
                                color = severityColor,
                                fontWeight = FontWeight.Bold,
                                fontSize = 12.sp
                            )
                        )
                    }
                }
            }
            Icon(imageVector = Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = TextMuted)
        }
    }
}
