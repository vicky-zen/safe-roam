package com.saferoam.app.feature.contacts

import android.widget.Toast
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
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.saferoam.app.core.ui.*
import com.saferoam.app.data.remote.dto.ContactResponse
import com.saferoam.app.theme.*

@Composable
fun ContactListScreen(
    viewModel: ContactsViewModel,
    onNavigateToAddContact: () -> Unit,
    onNavigateToContactDetails: (String) -> Unit,
    onNavigateToEscalationPriority: () -> Unit,
    onNavigateBack: () -> Unit
) {
    val uiState by viewModel.uiState.collectAsState()
    val context = LocalContext.current
    var isRefreshing by remember { mutableStateOf(false) }

    val spacing = LocalAppSpacing.current
    val radius = LocalAppRadius.current

    LaunchedEffect(uiState) {
        if (uiState !is ContactsUiState.Loading) {
            isRefreshing = false
        }
    }

    OnResume {
        viewModel.fetchContacts()
    }

    AppLayout(
        topBar = {
            AppToolbar(
                title = "Trusted Contacts",
                onBackClick = onNavigateBack,
                actions = {
                    IconButton(onClick = onNavigateToAddContact) {
                        Icon(
                            imageVector = Icons.Default.Add,
                            contentDescription = "Add Contact",
                            tint = MaterialTheme.colorScheme.primary
                        )
                    }
                }
            )
        },
        floatingActionButton = {
            FloatingActionButton(
                onClick = {
                    Toast.makeText(context, "SOS test alert sent to your trusted circle", Toast.LENGTH_LONG).show()
                },
                containerColor = MaterialTheme.colorScheme.primary,
                contentColor = MaterialTheme.colorScheme.onPrimary,
                elevation = FloatingActionButtonDefaults.elevation(defaultElevation = 2.dp),
                modifier = Modifier
                    .padding(bottom = spacing.Space16, end = spacing.Space16)
                    .size(56.dp),
                shape = CircleShape
            ) {
                Icon(
                    imageVector = Icons.Default.RingVolume,
                    contentDescription = "Test SOS",
                    modifier = Modifier.size(22.dp)
                )
            }
        }
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = spacing.Space20)
        ) {
            // 1. Calm Guidance Banner
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(radius.Large),
                color = MaterialTheme.colorScheme.surfaceVariant,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
            ) {
                Row(
                    modifier = Modifier.padding(spacing.Space16),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(spacing.Space12)
                ) {
                    Icon(
                        imageVector = Icons.Default.Shield,
                        contentDescription = null,
                        tint = SafeGreen,
                        modifier = Modifier.size(20.dp)
                    )
                    Text(
                        text = "Your trusted circle is alerted automatically if an anomaly is detected or SOS is triggered.",
                        style = MaterialTheme.typography.bodySmall.copy(
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    )
                }
            }

            Spacer(modifier = Modifier.height(spacing.Space16))

            // Scrollable contacts list
            Column(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
            ) {
                SafePullToRefresh(
                    isRefreshing = isRefreshing,
                    onRefresh = {
                        isRefreshing = true
                        viewModel.fetchContacts()
                    }
                ) {
                    when (val state = uiState) {
                        is ContactsUiState.Loading -> {
                            if (!isRefreshing) {
                                AppLoadingState()
                            } else {
                                val contacts = (viewModel.uiState.value as? ContactsUiState.Success)?.contacts ?: emptyList()
                                ContactsList(
                                    contacts = contacts,
                                    onContactClick = onNavigateToContactDetails,
                                    onDelete = { id -> viewModel.deleteContact(id) },
                                    onNavigateToEscalationPriority = onNavigateToEscalationPriority,
                                    onNavigateToAddContact = onNavigateToAddContact
                                )
                            }
                        }
                        is ContactsUiState.Error, is ContactsUiState.Success -> {
                            val contacts = (state as? ContactsUiState.Success)?.contacts ?: emptyList()
                            if (contacts.isEmpty()) {
                                AppEmptyState(
                                    title = "No trusted contacts yet",
                                    description = "Add at least one trusted person and set their escalation order before starting a monitored journey.",
                                    icon = Icons.Default.PersonAdd,
                                    actionText = "Add trusted contact",
                                    onActionClick = onNavigateToAddContact
                                )
                            } else {
                                ContactsList(
                                    contacts = contacts,
                                    onContactClick = onNavigateToContactDetails,
                                    onDelete = { id -> viewModel.deleteContact(id) },
                                    onNavigateToEscalationPriority = onNavigateToEscalationPriority,
                                    onNavigateToAddContact = onNavigateToAddContact
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun ContactsList(
    contacts: List<ContactResponse>,
    onContactClick: (String) -> Unit,
    onDelete: (String) -> Unit,
    onNavigateToEscalationPriority: () -> Unit,
    onNavigateToAddContact: () -> Unit
) {
    val spacing = LocalAppSpacing.current

    LazyColumn(
        verticalArrangement = Arrangement.spacedBy(spacing.Space12),
        modifier = Modifier.fillMaxSize()
    ) {
        items(contacts) { contact ->
            ContactItemCard(
                contact = contact,
                onClick = { onContactClick(contact.id) },
                onDelete = { onDelete(contact.id) }
            )
        }

        item {
            Spacer(modifier = Modifier.height(spacing.Space8))
            AppButton(
                text = "Add trusted contact",
                onClick = onNavigateToAddContact,
                type = AppButtonType.Outline,
                icon = Icons.Default.Add,
                modifier = Modifier.fillMaxWidth()
            )
        }

        item {
            Spacer(modifier = Modifier.height(spacing.Space8))
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { onNavigateToEscalationPriority() }
                    .padding(vertical = spacing.Space8),
                contentAlignment = Alignment.Center
            ) {
                Text(
                    text = "Configure escalation priority",
                    color = SafeRed,
                    style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold)
                )
            }
        }

        item {
            Spacer(modifier = Modifier.height(spacing.Space40))
        }
    }
}

@Composable
fun ContactItemCard(
    contact: ContactResponse,
    onClick: () -> Unit,
    onDelete: () -> Unit
) {
    val spacing = LocalAppSpacing.current
    var showMenu by remember { mutableStateOf(false) }

    val priorityColor = when (contact.priorityLevel) {
        1 -> SafeRed
        2 -> SafeAmber
        else -> SafeBlue
    }
    val initial = contact.contactName.trim().take(1).uppercase().ifEmpty { "?" }

    AppCard(
        modifier = Modifier.fillMaxWidth(),
        onClick = onClick
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(spacing.Space16),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(spacing.Space12)
        ) {
            // Monogram Avatar
            Box(
                modifier = Modifier
                    .size(44.dp)
                    .clip(CircleShape)
                    .background(priorityColor.copy(alpha = 0.12f))
                    .border(1.dp, priorityColor.copy(alpha = 0.24f), CircleShape),
                contentAlignment = Alignment.Center
            ) {
                Text(
                    text = initial,
                    style = MaterialTheme.typography.titleMedium.copy(
                        color = priorityColor,
                        fontWeight = FontWeight.Bold
                    )
                )
            }

            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = contact.contactName,
                    style = MaterialTheme.typography.titleMedium.copy(
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.onSurface
                    ),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )

                Spacer(modifier = Modifier.height(spacing.Space4))

                // Clean unboxed metadata chain: Priority · Channels · 24h
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(spacing.Space8)
                ) {
                    Text(
                        text = "Priority ${contact.priorityLevel}",
                        style = MaterialTheme.typography.labelMedium.copy(
                            color = priorityColor,
                            fontWeight = FontWeight.SemiBold
                        )
                    )
                    Text(
                        text = "·",
                        style = MaterialTheme.typography.bodySmall.copy(
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    )
                    Text(
                        text = "SMS, Email, Push · 24h",
                        style = MaterialTheme.typography.bodySmall.copy(
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        ),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }

            Box {
                IconButton(onClick = { showMenu = true }) {
                    Icon(
                        imageVector = Icons.Default.MoreVert,
                        contentDescription = "Options menu",
                        tint = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                DropdownMenu(
                    expanded = showMenu,
                    onDismissRequest = { showMenu = false },
                    modifier = Modifier.background(MaterialTheme.colorScheme.surface)
                ) {
                    DropdownMenuItem(
                        text = {
                            Text(
                                "Edit details",
                                color = MaterialTheme.colorScheme.onSurface
                            )
                        },
                        onClick = {
                            showMenu = false
                            onClick()
                        }
                    )
                    DropdownMenuItem(
                        text = { Text("Delete contact", color = SafeRed) },
                        onClick = {
                            showMenu = false
                            onDelete()
                        }
                    )
                }
            }
        }
    }
}
