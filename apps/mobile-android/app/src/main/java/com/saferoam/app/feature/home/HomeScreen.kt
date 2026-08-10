package com.saferoam.app.feature.home

import android.annotation.SuppressLint
import androidx.compose.animation.core.*
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.unit.Dp
import androidx.hilt.navigation.compose.hiltViewModel
import com.saferoam.app.core.permission.*
import com.saferoam.app.core.ui.*
import com.saferoam.app.core.ui.AppLayout
import com.saferoam.app.data.remote.dto.ActiveSessionSummary
import com.saferoam.app.theme.*

@SuppressLint("MissingPermission")
@Composable
fun HomeScreen(
    viewModel: HomeViewModel,
    userName: String?,
    permissionViewModel: PermissionViewModel = hiltViewModel(),
    onNavigateToStartJourney: () -> Unit,
    onNavigateToContacts: () -> Unit,
    onNavigateToCreateCheckin: () -> Unit,
    onNavigateToEvidenceJournal: () -> Unit,
    onNavigateToSafetyMap: () -> Unit,
    onNavigateToSos: () -> Unit,
    onNavigateToFakeCall: () -> Unit,
    onNavigateToProfile: () -> Unit,
    onNavigateToAlerts: () -> Unit,
    onNavigateToSafeZones: () -> Unit,
    onNavigateToNearbyServices: () -> Unit,
    onNavigateToAppSettings: () -> Unit,
    onLogout: () -> Unit
) {
    val uiState by viewModel.uiState.collectAsState()
    val contacts by viewModel.contacts.collectAsState()
    val loadedUserName by viewModel.userName.collectAsState()
    val isRefreshing by viewModel.isRefreshing.collectAsState()

    val context = LocalContext.current

    LaunchedEffect(Unit) {
        viewModel.refreshHomeData()
    }

    // Refresh permission states on resume
    val lifecycle = androidx.compose.ui.platform.LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle) {
        val observer = androidx.lifecycle.LifecycleEventObserver { _, event ->
            if (event == androidx.lifecycle.Lifecycle.Event.ON_RESUME) {
                permissionViewModel.refreshAllStates(context.findActivity())
            }
        }
        lifecycle.addObserver(observer)
        onDispose {
            lifecycle.removeObserver(observer)
        }
    }

    val activeSession = (uiState as? HomeUiState.Success)?.activeSession

    val spacing = LocalAppSpacing.current
    val radius = LocalAppRadius.current

    SafePullToRefresh(
        isRefreshing = isRefreshing,
        onRefresh = { viewModel.refreshHomeData() },
        modifier = Modifier
            .fillMaxSize()
            .background(
                brush = Brush.verticalGradient(
                    colors = listOf(
                        MaterialTheme.colorScheme.background,
                        MaterialTheme.colorScheme.background.copy(red = 0.08f, green = 0.06f, blue = 0.06f)
                    )
                )
            )
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(bottom = spacing.Space16)
        ) {
            // ── TOP BAR (Greeting & Alerts) ──────────────────────────────────
            HomeTopBar(
                userName = if (loadedUserName.isNotBlank()) loadedUserName else (userName ?: "User"),
                onNavigateToAlerts = onNavigateToAlerts
            )

            Spacer(modifier = Modifier.height(spacing.Space20))

            // ── SAFETY STATUS CARD ───────────────────────────────────────────
            SafetyStatusCard(
                activeSession = activeSession,
                onEndSession = { id -> viewModel.endActiveSession(id) }
            )

            Spacer(modifier = Modifier.height(spacing.Space24))

            // ── QUICK ACTIONS GRID (3x2) ─────────────────────────────────────
            Text(
                text = "QUICK ACTIONS",
                style = MaterialTheme.typography.labelLarge.copy(
                    color = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.6f)
                ),
                modifier = Modifier.padding(start = spacing.Space20, end = spacing.Space20, bottom = spacing.Space12)
            )

            QuickActionsGrid(
                onStartJourney = onNavigateToStartJourney,
                onShareLocation = onNavigateToSafetyMap,
                onSOS = onNavigateToSos,
                onFakeCall = onNavigateToFakeCall,
                onEvidenceVault = onNavigateToEvidenceJournal,
                onSafetyCheckIn = onNavigateToCreateCheckin
            )

            Spacer(modifier = Modifier.height(spacing.Space24))

            // ── JOURNEY SUMMARY SECTION ─────────────────────────────────────
            JourneySummarySection(
                activeSession = activeSession,
                onStartJourney = onNavigateToStartJourney
            )

            Spacer(modifier = Modifier.height(spacing.Space24))

            // ── TRUSTED CONTACTS ROW ─────────────────────────────────────────
            TrustedContactsRow(
                contacts = contacts,
                onNavigateToContacts = onNavigateToContacts
            )
        }

        PermissionGate(viewModel = permissionViewModel)
    }
}

@Composable
private fun HomeTopBar(
    userName: String?,
    onNavigateToAlerts: () -> Unit
) {
    val spacing = LocalAppSpacing.current
    val radius = LocalAppRadius.current
    
    val greeting = remember {
        val hour = java.util.Calendar.getInstance().get(java.util.Calendar.HOUR_OF_DAY)
        when {
            hour < 12 -> "Good Morning"
            hour < 17 -> "Good Afternoon"
            else -> "Good Evening"
        }
    }

    val displayName = remember(userName) {
        userName?.split(" ")?.firstOrNull() ?: "there"
    }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = spacing.Space20, vertical = spacing.Space12),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Column {
            Text(
                text = "$greeting,",
                style = MaterialTheme.typography.bodyLarge.copy(
                    color = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.6f),
                    fontWeight = FontWeight.Medium
                )
            )
            Text(
                text = displayName,
                style = MaterialTheme.typography.displayMedium.copy(
                    color = MaterialTheme.colorScheme.onBackground,
                    fontWeight = FontWeight.Bold
                )
            )
        }

        // Notification Bell
        Box(
            modifier = Modifier
                .size(48.dp) // Touch target minimum compliant
                .clip(CircleShape)
                .background(MaterialTheme.colorScheme.surface)
                .border(1.dp, MaterialTheme.colorScheme.outline, CircleShape)
                .clickable { onNavigateToAlerts() },
            contentAlignment = Alignment.Center
        ) {
            Icon(
                imageVector = Icons.Default.Notifications,
                contentDescription = "Alerts",
                tint = MaterialTheme.colorScheme.onBackground,
                modifier = Modifier.size(24.dp)
            )
        }
    }
}

@Composable
private fun SafetyStatusCard(
    activeSession: ActiveSessionSummary?,
    onEndSession: (String) -> Unit
) {
    val spacing = LocalAppSpacing.current
    val radius = LocalAppRadius.current
    
    AppCard(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = spacing.Space20),
        border = BorderStroke(
            1.dp,
            if (activeSession != null) SafeAmber.copy(alpha = 0.5f) else SafeGreen.copy(alpha = 0.4f)
        ),
        content = {
            Row(
                modifier = Modifier.padding(spacing.Space20),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(spacing.Space16)
            ) {
                val infiniteTransition = rememberInfiniteTransition(label = "status_pulse")
                val pulseScale by infiniteTransition.animateFloat(
                    initialValue = 0.8f,
                    targetValue = 1.2f,
                    animationSpec = infiniteRepeatable(
                        animation = tween(1000, easing = FastOutSlowInEasing),
                        repeatMode = RepeatMode.Reverse
                    ),
                    label = "pulse"
                )

                Box(
                    modifier = Modifier
                        .size(44.dp)
                        .clip(CircleShape)
                        .background(
                            if (activeSession != null) SafeAmber.copy(alpha = 0.15f)
                            else SafeGreen.copy(alpha = 0.15f)
                        ),
                    contentAlignment = Alignment.Center
                ) {
                    Box(
                        modifier = Modifier
                            .size(14.dp)
                            .scale(pulseScale)
                            .background(
                                if (activeSession != null) SafeAmber else SafeGreen,
                                CircleShape
                            )
                    )
                }

                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = if (activeSession != null) "Journey Monitoring Active" else "You Are Protected",
                        style = MaterialTheme.typography.titleMedium.copy(
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.onBackground
                        )
                    )
                    Spacer(modifier = Modifier.height(spacing.Space4))
                    Text(
                        text = if (activeSession != null)
                            "Tracking path to ${activeSession.destAddress?.substringBefore(",") ?: "destination"}"
                        else
                            "All security fallbacks and alerts active",
                        style = MaterialTheme.typography.bodyMedium.copy(
                            color = if (activeSession != null) SafeAmber else SafeGreen,
                            fontWeight = FontWeight.Medium
                        )
                    )
                }

                if (activeSession != null) {
                    TextButton(
                        onClick = { onEndSession(activeSession.sessionId) },
                        colors = ButtonDefaults.textButtonColors(contentColor = SafeAmber)
                    ) {
                        Text("END", style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Bold))
                    }
                }
            }
        }
    )
}

@Composable
private fun QuickActionsGrid(
    onStartJourney: () -> Unit,
    onShareLocation: () -> Unit,
    onSOS: () -> Unit,
    onFakeCall: () -> Unit,
    onEvidenceVault: () -> Unit,
    onSafetyCheckIn: () -> Unit
) {
    val spacing = LocalAppSpacing.current
    
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = spacing.Space20),
        verticalArrangement = Arrangement.spacedBy(spacing.Space12)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(IntrinsicSize.Min),
            horizontalArrangement = Arrangement.spacedBy(spacing.Space12)
        ) {
            // Start Journey
            QuickActionCard(
                title = "Start Journey",
                subtitle = "Track route & ETA",
                icon = Icons.Default.Navigation,
                backgroundColor = SafeRed.copy(alpha = 0.15f),
                borderColor = SafeRed.copy(alpha = 0.4f),
                iconColor = SafeRed,
                onClick = onStartJourney,
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
            )

            // SOS
            QuickActionCard(
                title = "SOS Trigger",
                subtitle = "Alert priority contacts",
                icon = Icons.Default.Warning,
                backgroundColor = SafeRed.copy(alpha = 0.25f),
                borderColor = SafeRed.copy(alpha = 0.6f),
                iconColor = SafeRed,
                onClick = onSOS,
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
            )
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(IntrinsicSize.Min),
            horizontalArrangement = Arrangement.spacedBy(spacing.Space12)
        ) {
            // Safety Map
            QuickActionCard(
                title = "Safety Map",
                subtitle = "View safe zones",
                icon = Icons.Default.Map,
                backgroundColor = MaterialTheme.colorScheme.surface,
                borderColor = MaterialTheme.colorScheme.outline,
                iconColor = SafeBlue,
                onClick = onShareLocation,
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
            )

            // Fake Call
            QuickActionCard(
                title = "Fake Call",
                subtitle = "Simulate call",
                icon = Icons.Default.Phone,
                backgroundColor = MaterialTheme.colorScheme.surface,
                borderColor = MaterialTheme.colorScheme.outline,
                iconColor = SafeGreen,
                onClick = onFakeCall,
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
            )
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(IntrinsicSize.Min),
            horizontalArrangement = Arrangement.spacedBy(spacing.Space12)
        ) {
            // Evidence Vault
            QuickActionCard(
                title = "Evidence Vault",
                subtitle = "Record evidence",
                icon = Icons.Default.FolderShared,
                backgroundColor = MaterialTheme.colorScheme.surface,
                borderColor = MaterialTheme.colorScheme.outline,
                iconColor = SafePurple,
                onClick = onEvidenceVault,
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
            )

            // Safety Check-In
            QuickActionCard(
                title = "Safety Check-In",
                subtitle = "Schedule check-in",
                icon = Icons.Default.CheckCircle,
                backgroundColor = MaterialTheme.colorScheme.surface,
                borderColor = MaterialTheme.colorScheme.outline,
                iconColor = SafeAmber,
                onClick = onSafetyCheckIn,
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
            )
        }
    }
}

@Composable
private fun QuickActionCard(
    title: String,
    subtitle: String,
    icon: ImageVector,
    backgroundColor: Color,
    borderColor: Color,
    iconColor: Color,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val spacing = LocalAppSpacing.current
    
    AppCard(
        modifier = modifier
            .height(110.dp),
        onClick = onClick,
        border = BorderStroke(1.dp, borderColor),
        content = {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(spacing.Space16),
                verticalArrangement = Arrangement.SpaceBetween
            ) {
                Icon(
                    imageVector = icon,
                    contentDescription = title,
                    tint = iconColor,
                    modifier = Modifier.size(24.dp)
                )
                Spacer(modifier = Modifier.height(spacing.Space12))
                Column {
                    Text(
                        text = title,
                        style = MaterialTheme.typography.titleMedium.copy(
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.onBackground
                        ),
                        maxLines = 1,
                        overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis
                    )
                    Spacer(modifier = Modifier.height(spacing.Space4))
                    Text(
                        text = subtitle,
                        style = MaterialTheme.typography.bodyMedium.copy(
                            color = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.6f)
                        ),
                        maxLines = 1,
                        overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis
                    )
                }
            }
        }
    )
}

@Composable
private fun JourneySummarySection(
    activeSession: ActiveSessionSummary?,
    onStartJourney: () -> Unit
) {
    val spacing = LocalAppSpacing.current
    
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = spacing.Space20)
    ) {
        Text(
            text = "JOURNEY STATUS",
            style = MaterialTheme.typography.labelLarge.copy(
                color = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.6f)
            ),
            modifier = Modifier.padding(bottom = spacing.Space12)
        )

        AppCard(
            modifier = Modifier.fillMaxWidth(),
            content = {
                Column(
                    modifier = Modifier.padding(spacing.Space16)
                ) {
                    if (activeSession != null) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = "Active Trip",
                                style = MaterialTheme.typography.titleMedium.copy(
                                    fontWeight = FontWeight.Bold,
                                    color = MaterialTheme.colorScheme.onBackground
                                )
                            )
                            Box(
                                modifier = Modifier
                                    .background(SafeRed.copy(alpha = 0.2f), RoundedCornerShape(LocalAppRadius.current.Small))
                                    .padding(horizontal = spacing.Space8, vertical = spacing.Space4)
                            ) {
                                Text(
                                    text = activeSession.transportMode.uppercase(),
                                    color = SafeRed,
                                    style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.Bold)
                                )
                            }
                        }

                        Spacer(modifier = Modifier.height(spacing.Space12))

                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(spacing.Space8)
                        ) {
                            Icon(
                                imageVector = Icons.Default.MyLocation,
                                contentDescription = null,
                                tint = SafeBlue,
                                modifier = Modifier.size(16.dp)
                            )
                            Text(
                                text = "Start Location",
                                style = MaterialTheme.typography.bodyMedium.copy(color = MaterialTheme.colorScheme.onBackground)
                            )
                        }

                        Spacer(modifier = Modifier.height(spacing.Space8))

                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(spacing.Space8)
                        ) {
                            Icon(
                                imageVector = Icons.Default.Place,
                                contentDescription = null,
                                tint = SafeRed,
                                modifier = Modifier.size(16.dp)
                            )
                            Text(
                                text = activeSession.destAddress?.substringBefore(",") ?: "Destination",
                                style = MaterialTheme.typography.bodyLarge.copy(
                                    color = MaterialTheme.colorScheme.onBackground,
                                    fontWeight = FontWeight.Medium
                                )
                            )
                        }
                    } else {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = spacing.Space16),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.Center
                        ) {
                            // Sonar Radar Icon Layout
                            Box(
                                modifier = Modifier
                                    .size(72.dp)
                                    .background(SafeRed.copy(alpha = 0.08f), CircleShape)
                                    .border(1.dp, SafeRed.copy(alpha = 0.2f), CircleShape),
                                contentAlignment = Alignment.Center
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(52.dp)
                                        .background(SafeRed.copy(alpha = 0.12f), CircleShape),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Icon(
                                        imageVector = Icons.Default.MyLocation,
                                        contentDescription = null,
                                        tint = SafeRed,
                                        modifier = Modifier.size(28.dp)
                                    )
                                }
                            }

                            Spacer(modifier = Modifier.height(spacing.Space16))

                            Text(
                                text = "No Active Journey",
                                style = MaterialTheme.typography.titleMedium.copy(
                                    color = Color.White,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 17.sp
                                )
                            )

                            Spacer(modifier = Modifier.height(spacing.Space4))

                            Text(
                                text = "Start a monitored trip to share route telemetry and ETA with your trusted circles.",
                                style = MaterialTheme.typography.bodyMedium.copy(
                                    color = TextMuted,
                                    fontSize = 12.5.sp,
                                    lineHeight = 18.sp
                                ),
                                textAlign = TextAlign.Center,
                                modifier = Modifier.padding(horizontal = spacing.Space24)
                            )

                            Spacer(modifier = Modifier.height(spacing.Space20))

                            AppButton(
                                text = "Setup Journey",
                                onClick = onStartJourney,
                                type = AppButtonType.Primary,
                                modifier = Modifier
                                    .height(42.dp)
                                    .width(160.dp)
                            )
                        }
                    }
                }
            }
        )
    }
}

@Composable
private fun TrustedContactsRow(
    contacts: List<com.saferoam.app.data.remote.dto.ContactResponse>,
    onNavigateToContacts: () -> Unit
) {
    val spacing = LocalAppSpacing.current
    
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = spacing.Space20)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = "TRUSTED CONTACTS",
                style = MaterialTheme.typography.labelLarge.copy(
                    color = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.6f)
                )
            )
            Text(
                text = "Manage",
                color = SafeRed,
                style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Bold),
                modifier = Modifier.clickable { onNavigateToContacts() }
            )
        }

        Spacer(modifier = Modifier.height(spacing.Space12))

        Row(
            horizontalArrangement = Arrangement.spacedBy(spacing.Space12),
            verticalAlignment = Alignment.CenterVertically
        ) {
            if (contacts.isEmpty()) {
                Text(
                    text = "No contacts added yet",
                    style = MaterialTheme.typography.bodyMedium.copy(
                        color = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.6f)
                    ),
                    modifier = Modifier.weight(1f)
                )
            } else {
                contacts.take(4).forEach { contact ->
                    val initial = contact.contactName.take(1).uppercase()
                    ContactAvatar(name = contact.contactName, initial = initial)
                }
            }

            // Manage/Add button
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(spacing.Space8)
            ) {
                Box(
                    modifier = Modifier
                        .size(46.dp)
                        .clip(CircleShape)
                        .background(MaterialTheme.colorScheme.surface)
                        .border(1.dp, MaterialTheme.colorScheme.outline, CircleShape)
                        .clickable { onNavigateToContacts() },
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = Icons.Default.Add,
                        contentDescription = "Manage",
                        tint = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.7f),
                        modifier = Modifier.size(20.dp)
                    )
                }
                Text(
                    text = "Add",
                    style = MaterialTheme.typography.bodyMedium.copy(
                        color = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.6f),
                        fontWeight = FontWeight.Medium
                    ),
                    textAlign = TextAlign.Center
                )
            }
        }
    }
}

@Composable
private fun ContactAvatar(name: String, initial: String) {
    val spacing = LocalAppSpacing.current
    
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(spacing.Space8)
    ) {
        Box(
            modifier = Modifier
                .size(46.dp)
                .clip(CircleShape)
                .background(
                    Brush.linearGradient(
                        listOf(SafeRed.copy(alpha = 0.6f), SafePurple.copy(alpha = 0.6f))
                    )
                )
                .border(1.5.dp, SafeRed.copy(alpha = 0.3f), CircleShape),
            contentAlignment = Alignment.Center
        ) {
            Text(
                text = initial,
                style = MaterialTheme.typography.titleMedium.copy(
                    color = Color.White,
                    fontWeight = FontWeight.Bold
                )
            )
        }
        Text(
            text = name,
            style = MaterialTheme.typography.bodyMedium.copy(
                color = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.6f),
                fontWeight = FontWeight.Medium
            ),
            textAlign = TextAlign.Center
        )
    }
}

