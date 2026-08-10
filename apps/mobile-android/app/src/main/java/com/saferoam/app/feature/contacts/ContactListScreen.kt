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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.saferoam.app.core.ui.*
import com.saferoam.app.theme.*
import com.saferoam.app.data.remote.dto.ContactResponse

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
                    Toast.makeText(context, "SOS Test Alert triggered successfully to all contacts", Toast.LENGTH_LONG).show()
                },
                containerColor = MaterialTheme.colorScheme.primary,
                contentColor = MaterialTheme.colorScheme.onPrimary,
                modifier = Modifier
                    .padding(bottom = spacing.Space16, end = spacing.Space16)
                    .size(56.dp), // standard FAB size is 56dp (touch target compliant)
                shape = CircleShape
            ) {
                Icon(
                    imageVector = Icons.Default.RingVolume,
                    contentDescription = "Test SOS",
                    modifier = Modifier.size(24.dp)
                )
            }
        }
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = spacing.Space16)
        ) {
            // 1. Instruction Card
            AppCard(
                modifier = Modifier.fillMaxWidth(),
                content = {
                    Row(
                        modifier = Modifier.padding(spacing.Space16),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(spacing.Space12)
                    ) {
                        Icon(
                            imageVector = Icons.Default.Info,
                            contentDescription = null,
                            tint = SafeBlue,
                            modifier = Modifier.size(24.dp)
                        )
                        Text(
                            text = "These contacts will be alerted when an anomaly is detected or SOS is triggered.",
                            style = MaterialTheme.typography.bodyMedium.copy(
                                color = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.8f)
                            )
                        )
                    }
                }
            )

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
                                    title = "No Trusted Contacts",
                                    description = "Define your contact list and priority chain before starting a travel session.",
                                    icon = Icons.Default.Add,
                                    actionText = "ADD NEW CONTACT",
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

        // 2. Add Contact Button below list
        item {
            Spacer(modifier = Modifier.height(spacing.Space8))
            AppButton(
                text = "ADD NEW CONTACT",
                onClick = onNavigateToAddContact,
                type = AppButtonType.Outline,
                icon = Icons.Default.Add,
                modifier = Modifier.fillMaxWidth()
            )
        }

        // 3. Escalation Settings Link
        item {
            Spacer(modifier = Modifier.height(spacing.Space12))
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { onNavigateToEscalationPriority() }
                    .padding(vertical = spacing.Space8),
                contentAlignment = Alignment.Center
            ) {
                Text(
                    text = "Configure Escalation Priority Settings",
                    color = SafeRed,
                    style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Bold)
                )
            }
        }

        // Bottom padding spacer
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
    val radius = LocalAppRadius.current
    var showMenu by remember { mutableStateOf(false) }

    AppCard(
        modifier = Modifier.fillMaxWidth(),
        onClick = onClick,
        content = {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(spacing.Space16),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(spacing.Space8)
                    ) {
                        Text(
                            text = contact.contactName,
                            style = MaterialTheme.typography.titleMedium.copy(
                                fontWeight = FontWeight.Bold,
                                color = MaterialTheme.colorScheme.onBackground
                            ),
                            maxLines = 1,
                            overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f, fill = false)
                        )
                        Box(
                            modifier = Modifier
                                .background(
                                    when (contact.priorityLevel) {
                                        1 -> SafeRedGlow
                                        2 -> SafeAmberGlow
                                        else -> SafeBlueGlow
                                    },
                                    RoundedCornerShape(LocalAppRadius.current.Small)
                                )
                                .border(
                                    1.dp,
                                    when (contact.priorityLevel) {
                                        1 -> SafeRed
                                        2 -> SafeAmber
                                        else -> SafeBlue
                                    },
                                    RoundedCornerShape(LocalAppRadius.current.Small)
                                )
                                .padding(horizontal = spacing.Space8, vertical = spacing.Space4)
                        ) {
                            Text(
                                text = "L${contact.priorityLevel}",
                                style = MaterialTheme.typography.labelMedium.copy(
                                    color = when (contact.priorityLevel) {
                                        1 -> SafeRed
                                        2 -> SafeAmber
                                        else -> SafeBlue
                                    },
                                    fontWeight = FontWeight.Bold
                                )
                            )
                        }
                    }
                    Spacer(modifier = Modifier.height(spacing.Space8))
                    
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(spacing.Space12)
                    ) {
                        // Channel icons SMS, Email, Push
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(spacing.Space4),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(Icons.Default.Comment, contentDescription = "SMS", tint = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.5f), modifier = Modifier.size(14.dp))
                            Icon(Icons.Default.Mail, contentDescription = "Email", tint = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.5f), modifier = Modifier.size(14.dp))
                            Icon(Icons.Default.Notifications, contentDescription = "Push", tint = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.5f), modifier = Modifier.size(14.dp))
                        }
                        
                        Text(
                            text = "·",
                            style = MaterialTheme.typography.bodyMedium.copy(
                                color = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.5f)
                            )
                        )

                        // Active hours
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(spacing.Space4),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(Icons.Default.NightsStay, contentDescription = "Active Hours", tint = SafeAmber, modifier = Modifier.size(12.dp))
                            Text(
                                text = "24h Monitored",
                                style = MaterialTheme.typography.bodyMedium.copy(
                                    color = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.5f)
                                )
                            )
                        }
                    }
                }

                Box {
                    IconButton(onClick = { showMenu = true }) {
                        Icon(
                            imageVector = Icons.Default.MoreVert,
                            contentDescription = "Options menu",
                            tint = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.6f)
                        )
                    }
                    DropdownMenu(
                        expanded = showMenu,
                        onDismissRequest = { showMenu = false },
                        modifier = Modifier.background(MaterialTheme.colorScheme.surfaceVariant)
                    ) {
                        DropdownMenuItem(
                            text = { Text("Edit Details", color = MaterialTheme.colorScheme.onBackground) },
                            onClick = {
                                showMenu = false
                                onClick()
                            }
                        )
                        DropdownMenuItem(
                            text = { Text("Delete Contact", color = SafeRed) },
                            onClick = {
                                showMenu = false
                                onDelete()
                            }
                        )
                    }
                }
            }
        }
    )
}
