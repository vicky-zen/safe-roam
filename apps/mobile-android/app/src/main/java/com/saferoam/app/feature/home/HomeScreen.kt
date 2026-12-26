package com.saferoam.app.feature.home

import android.annotation.SuppressLint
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import com.saferoam.app.core.permission.*
import com.saferoam.app.core.ui.*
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

    SafePullToRefresh(
        isRefreshing = isRefreshing,
        onRefresh = { viewModel.refreshHomeData() },
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(bottom = spacing.Space24)
        ) {
            // ── TOP BAR (Greeting & Alerts) ──────────────────────────────────
            HomeTopBar(
                userName = if (loadedUserName.isNotBlank()) loadedUserName else (userName ?: "there"),
                onNavigateToAlerts = onNavigateToAlerts
            )

            Spacer(modifier = Modifier.height(spacing.Space16))

            // ── HERO PROTECTION STATUS CARD ──────────────────────────────────
            SafetyStatusCard(
                activeSession = activeSession,
                onEndSession = { id -> viewModel.endActiveSession(id) }
            )

            Spacer(modifier = Modifier.height(spacing.Space24))

            // ── QUICK ACTIONS GRID (2x3) ─────────────────────────────────────
            Text(
                text = "Quick actions",
                style = MaterialTheme.typography.titleMedium.copy(
                    color = MaterialTheme.colorScheme.onBackground,
                    fontWeight = FontWeight.SemiBold
                ),
                modifier = Modifier.padding(
                    start = spacing.Space20,
                    end = spacing.Space20,
                    bottom = spacing.Space12
                )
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

            // ── JOURNEY SUMMARY SECTION ──────────────────────────────────────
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

    val greeting = remember {
        val hour = java.util.Calendar.getInstance().get(java.util.Calendar.HOUR_OF_DAY)
        when {
            hour < 12 -> "Good morning"
            hour < 17 -> "Good afternoon"
            else -> "Good evening"
        }
    }

    val displayName = remember(userName) {
        userName?.trim()?.split(" ")?.firstOrNull()?.takeIf { it.isNotBlank() } ?: "there"
    }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = spacing.Space20, vertical = spacing.Space12),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                text = greeting,
                style = MaterialTheme.typography.bodyMedium.copy(
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    fontWeight = FontWeight.Medium
                )
            )
            Text(
                text = displayName,
                style = MaterialTheme.typography.headlineLarge.copy(
                    color = MaterialTheme.colorScheme.onBackground,
                    fontWeight = FontWeight.Bold
                )
            )
        }

        // Alerts button (48dp touch target)
        Box(
            modifier = Modifier
                .size(48.dp)
                .clip(CircleShape)
                .background(MaterialTheme.colorScheme.surface)
                .border(1.dp, MaterialTheme.colorScheme.outline, CircleShape)
                .clickable { onNavigateToAlerts() },
            contentAlignment = Alignment.Center
        ) {
            Icon(
                imageVector = Icons.Default.Notifications,
                contentDescription = "Alerts",
                tint = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.size(22.dp)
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
    val shape = RoundedCornerShape(radius.XLarge)

    if (activeSession != null) {
        // Live Active Protection — Deep Forest Emerald Sanctuary Surface
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = spacing.Space20)
                .clip(shape)
                .background(Brush.linearGradient(AppGradients.ActiveProtectionGradient))
                .border(1.dp, SafeGreen.copy(alpha = 0.45f), shape)
                .padding(spacing.Space20)
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(spacing.Space16)
            ) {
                Box(
                    modifier = Modifier
                        .size(44.dp)
                        .clip(RoundedCornerShape(radius.Medium))
                        .background(Color.White.copy(alpha = 0.14f)),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = Icons.Default.Shield,
                        contentDescription = null,
                        tint = Color.White,
                        modifier = Modifier.size(22.dp)
                    )
                }

                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "Journey monitoring active",
                        style = MaterialTheme.typography.titleMedium.copy(
                            fontWeight = FontWeight.Bold,
                            color = Color.White
                        )
                    )
                    Spacer(modifier = Modifier.height(spacing.Space4))
                    Text(
                        text = "Tracking path to ${activeSession.destAddress?.substringBefore(",") ?: "destination"}",
                        style = MaterialTheme.typography.bodyMedium.copy(
                            color = Color.White.copy(alpha = 0.84f)
                        ),
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                }

                Surface(
                    onClick = { onEndSession(activeSession.sessionId) },
                    shape = RoundedCornerShape(radius.Medium),
                    color = Color.White.copy(alpha = 0.16f),
                    border = BorderStroke(1.dp, Color.White.copy(alpha = 0.25f))
                ) {
                    Text(
                        text = "End",
                        style = MaterialTheme.typography.labelLarge.copy(
                            color = Color.White,
                            fontWeight = FontWeight.SemiBold
                        ),
                        modifier = Modifier.padding(horizontal = spacing.Space12, vertical = spacing.Space8)
                    )
                }
            }
        }
    } else {
        // Standby Sanctuary — Crisp Surface + Hairline Border + Emerald Shield
        AppCard(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = spacing.Space20),
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
        ) {
            Row(
                modifier = Modifier.padding(spacing.Space20),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(spacing.Space16)
            ) {
                Box(
                    modifier = Modifier
                        .size(44.dp)
                        .clip(RoundedCornerShape(radius.Medium))
                        .background(SafeGreen.copy(alpha = 0.12f)),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = Icons.Default.Shield,
                        contentDescription = null,
                        tint = SafeGreen,
                        modifier = Modifier.size(22.dp)
                    )
                }

                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "Protection ready",
                        style = MaterialTheme.typography.titleMedium.copy(
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.onSurface
                        )
                    )
                    Spacer(modifier = Modifier.height(spacing.Space4))
                    Text(
                        text = "Passive monitoring and trusted fallbacks active",
                        style = MaterialTheme.typography.bodyMedium.copy(
                            color = SafeGreen,
                            fontWeight = FontWeight.Medium
                        )
                    )
                }
            }
        }
    }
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
            QuickActionCard(
                title = "Start journey",
                subtitle = "Track route & ETA",
                icon = Icons.Default.Navigation,
                iconBg = MaterialTheme.colorScheme.surfaceVariant,
                iconColor = MaterialTheme.colorScheme.onSurface,
                borderColor = MaterialTheme.colorScheme.outline,
                onClick = onStartJourney,
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
            )

            QuickActionCard(
                title = "SOS trigger",
                subtitle = "Alert priority circle",
                icon = Icons.Default.Warning,
                iconBg = SafeRed.copy(alpha = 0.16f),
                iconColor = SafeRed,
                borderColor = SafeRed.copy(alpha = 0.35f),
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
            QuickActionCard(
                title = "Safety map",
                subtitle = "View safe zones",
                icon = Icons.Default.Map,
                iconBg = SafeBlue.copy(alpha = 0.10f),
                iconColor = SafeBlue,
                borderColor = MaterialTheme.colorScheme.outline,
                onClick = onShareLocation,
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
            )

            QuickActionCard(
                title = "Fake call",
                subtitle = "Simulate call",
                icon = Icons.Default.Phone,
                iconBg = SafeGreen.copy(alpha = 0.10f),
                iconColor = SafeGreen,
                borderColor = MaterialTheme.colorScheme.outline,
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
            QuickActionCard(
                title = "Evidence vault",
                subtitle = "Record securely",
                icon = Icons.Default.FolderShared,
                iconBg = MaterialTheme.colorScheme.surfaceVariant,
                iconColor = MaterialTheme.colorScheme.onSurface,
                borderColor = MaterialTheme.colorScheme.outline,
                onClick = onEvidenceVault,
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
            )

            QuickActionCard(
                title = "Safety check-in",
                subtitle = "Schedule check-in",
                icon = Icons.Default.CheckCircle,
                iconBg = SafeAmber.copy(alpha = 0.12f),
                iconColor = SafeAmber,
                borderColor = MaterialTheme.colorScheme.outline,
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
    iconBg: Color,
    iconColor: Color,
    borderColor: Color,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val spacing = LocalAppSpacing.current
    val radius = LocalAppRadius.current

    AppCard(
        modifier = modifier.heightIn(min = 116.dp),
        onClick = onClick,
        border = BorderStroke(1.dp, borderColor)
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(spacing.Space16),
            verticalArrangement = Arrangement.SpaceBetween
        ) {
            Box(
                modifier = Modifier
                    .size(40.dp)
                    .clip(RoundedCornerShape(radius.Medium))
                    .background(iconBg),
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = icon,
                    contentDescription = title,
                    tint = iconColor,
                    modifier = Modifier.size(20.dp)
                )
            }
            Spacer(modifier = Modifier.height(spacing.Space12))
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    text = title,
                    style = MaterialTheme.typography.titleMedium.copy(
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.onSurface
                    ),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    text = subtitle,
                    style = MaterialTheme.typography.bodySmall.copy(
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    ),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}

@Composable
private fun JourneySummarySection(
    activeSession: ActiveSessionSummary?,
    onStartJourney: () -> Unit
) {
    val spacing = LocalAppSpacing.current
    val radius = LocalAppRadius.current

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = spacing.Space20)
    ) {
        Text(
            text = "Journey status",
            style = MaterialTheme.typography.titleMedium.copy(
                color = MaterialTheme.colorScheme.onBackground,
                fontWeight = FontWeight.SemiBold
            ),
            modifier = Modifier.padding(bottom = spacing.Space12)
        )

        AppCard(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(spacing.Space20)) {
                if (activeSession != null) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "Active trip",
                            style = MaterialTheme.typography.titleMedium.copy(
                                fontWeight = FontWeight.Bold,
                                color = MaterialTheme.colorScheme.onSurface
                            )
                        )
                        Text(
                            text = activeSession.transportMode.replaceFirstChar { it.uppercase() },
                            color = SafeGreen,
                            style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold)
                        )
                    }

                    Spacer(modifier = Modifier.height(spacing.Space16))

                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(spacing.Space12)
                    ) {
                        Icon(
                            imageVector = Icons.Default.MyLocation,
                            contentDescription = null,
                            tint = SafeBlue,
                            modifier = Modifier.size(18.dp)
                        )
                        Text(
                            text = "Current location",
                            style = MaterialTheme.typography.bodyMedium.copy(
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        )
                    }

                    Spacer(modifier = Modifier.height(spacing.Space8))

                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(spacing.Space12)
                    ) {
                        Icon(
                            imageVector = Icons.Default.Place,
                            contentDescription = null,
                            tint = SafeRed,
                            modifier = Modifier.size(18.dp)
                        )
                        Text(
                            text = activeSession.destAddress?.substringBefore(",") ?: "Destination",
                            style = MaterialTheme.typography.bodyLarge.copy(
                                color = MaterialTheme.colorScheme.onSurface,
                                fontWeight = FontWeight.Medium
                            ),
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                } else {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = spacing.Space8),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center
                    ) {
                        Box(
                            modifier = Modifier
                                .size(56.dp)
                                .clip(RoundedCornerShape(radius.Large))
                                .background(MaterialTheme.colorScheme.surfaceVariant)
                                .border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(radius.Large)),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(
                                imageVector = Icons.Default.MyLocation,
                                contentDescription = null,
                                tint = SafeRed,
                                modifier = Modifier.size(26.dp)
                            )
                        }

                        Spacer(modifier = Modifier.height(spacing.Space16))

                        Text(
                            text = "No active journey",
                            style = MaterialTheme.typography.titleMedium.copy(
                                color = MaterialTheme.colorScheme.onSurface,
                                fontWeight = FontWeight.Bold
                            )
                        )

                        Spacer(modifier = Modifier.height(spacing.Space4))

                        Text(
                            text = "Start a monitored trip to share live route telemetry and ETA with your trusted circle.",
                            style = MaterialTheme.typography.bodyMedium.copy(
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            ),
                            textAlign = TextAlign.Center,
                            modifier = Modifier.padding(horizontal = spacing.Space12)
                        )

                        Spacer(modifier = Modifier.height(spacing.Space20))

                        AppButton(
                            text = "Start a journey",
                            onClick = onStartJourney,
                            type = AppButtonType.Primary,
                            modifier = Modifier.widthIn(min = 180.dp)
                        )
                    }
                }
            }
        }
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
                text = "Trusted circle",
                style = MaterialTheme.typography.titleMedium.copy(
                    color = MaterialTheme.colorScheme.onBackground,
                    fontWeight = FontWeight.SemiBold
                )
            )
            TextButton(
                onClick = onNavigateToContacts,
                modifier = Modifier.heightIn(min = 44.dp)
            ) {
                Text(
                    text = "Manage",
                    color = MaterialTheme.colorScheme.onBackground,
                    style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold)
                )
            }
        }

        Spacer(modifier = Modifier.height(spacing.Space12))

        AppCard(modifier = Modifier.fillMaxWidth()) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(spacing.Space16),
                horizontalArrangement = Arrangement.spacedBy(spacing.Space16),
                verticalAlignment = Alignment.CenterVertically
            ) {
                if (contacts.isEmpty()) {
                    Text(
                        text = "No trusted contacts added yet",
                        style = MaterialTheme.typography.bodyMedium.copy(
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        ),
                        modifier = Modifier.weight(1f)
                    )
                } else {
                    contacts.take(4).forEach { contact ->
                        val initial = contact.contactName.trim().take(1).uppercase().ifEmpty { "?" }
                        ContactAvatar(
                            name = contact.contactName.split(" ").firstOrNull() ?: contact.contactName,
                            initial = initial
                        )
                    }
                    Spacer(modifier = Modifier.weight(1f))
                }

                // Add / Manage action
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(spacing.Space4)
                ) {
                    Box(
                        modifier = Modifier
                            .size(44.dp)
                            .clip(CircleShape)
                            .background(MaterialTheme.colorScheme.surfaceVariant)
                            .border(1.dp, MaterialTheme.colorScheme.outline, CircleShape)
                            .clickable { onNavigateToContacts() },
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = Icons.Default.Add,
                            contentDescription = "Manage contacts",
                            tint = MaterialTheme.colorScheme.onSurface,
                            modifier = Modifier.size(20.dp)
                        )
                    }
                    Text(
                        text = "Add",
                        style = MaterialTheme.typography.labelSmall.copy(
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        ),
                        textAlign = TextAlign.Center
                    )
                }
            }
        }
    }
}

@Composable
private fun ContactAvatar(name: String, initial: String) {
    val spacing = LocalAppSpacing.current

    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(spacing.Space4),
        modifier = Modifier.widthIn(max = 56.dp)
    ) {
        Box(
            modifier = Modifier
                .size(44.dp)
                .clip(CircleShape)
                .background(SafeRed.copy(alpha = 0.12f))
                .border(1.dp, SafeRed.copy(alpha = 0.24f), CircleShape),
            contentAlignment = Alignment.Center
        ) {
            Text(
                text = initial,
                style = MaterialTheme.typography.titleMedium.copy(
                    color = SafeRed,
                    fontWeight = FontWeight.Bold
                )
            )
        }
        Text(
            text = name,
            style = MaterialTheme.typography.labelSmall.copy(
                color = MaterialTheme.colorScheme.onSurfaceVariant
            ),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            textAlign = TextAlign.Center
        )
    }
}
