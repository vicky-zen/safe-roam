package com.saferoam.app.feature.contacts

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Email
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.saferoam.app.core.ui.*
import com.saferoam.app.theme.*

@Composable
fun ContactDetailsScreen(
    viewModel: ContactsViewModel,
    contactId: String,
    onNavigateToEditContact: (String) -> Unit,
    onNavigateBack: () -> Unit
) {
    val contactState by viewModel.selectedContact.collectAsState()
    var showDeleteDialog by remember { mutableStateOf(false) }

    val spacing = LocalAppSpacing.current
    val radius = LocalAppRadius.current

    LaunchedEffect(contactId) {
        viewModel.fetchContactDetails(contactId)
    }

    AppLayout(
        topBar = {
            AppToolbar(
                title = "Contact Details",
                onBackClick = onNavigateBack
            )
        }
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(MaterialTheme.colorScheme.background)
                .padding(spacing.Space24)
                .verticalScroll(rememberScrollState()),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Spacer(modifier = Modifier.height(spacing.Space16))

            contactState?.let { contact ->
                // Avatar Placeholder
                Box(
                    modifier = Modifier
                        .size(96.dp)
                        .background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(radius.XL))
                        .border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(radius.XL)),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = Icons.Default.Person,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.size(48.dp)
                    )
                }

                Spacer(modifier = Modifier.height(spacing.Space16))

                Text(
                    text = contact.contactName,
                    style = MaterialTheme.typography.headlineMedium.copy(
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.onBackground
                    )
                )

                Spacer(modifier = Modifier.height(spacing.Space8))

                Text(
                    text = "Priority Level: L${contact.priorityLevel}",
                    style = MaterialTheme.typography.bodyMedium.copy(
                        color = SafeAmber,
                        fontWeight = FontWeight.SemiBold
                    )
                )

                Spacer(modifier = Modifier.height(spacing.Space32))

                // Contact Info Box
                AppCard(
                    modifier = Modifier.fillMaxWidth(),
                    content = {
                        Column(modifier = Modifier.padding(spacing.Space20)) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(spacing.Space16)
                            ) {
                                Icon(
                                    imageVector = Icons.Default.Phone,
                                    contentDescription = null,
                                    tint = MaterialTheme.colorScheme.primary
                                )
                                Column {
                                    Text(
                                        text = "PHONE NUMBER",
                                        style = MaterialTheme.typography.labelMedium.copy(
                                            color = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.5f)
                                        )
                                    )
                                    Text(
                                        text = contact.contactPhone ?: "N/A",
                                        style = MaterialTheme.typography.bodyLarge.copy(
                                            color = MaterialTheme.colorScheme.onBackground
                                        )
                                    )
                                }
                            }

                            Spacer(modifier = Modifier.height(spacing.Space16))

                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(spacing.Space16)
                            ) {
                                Icon(
                                    imageVector = Icons.Default.Email,
                                    contentDescription = null,
                                    tint = MaterialTheme.colorScheme.primary
                                )
                                Column {
                                    Text(
                                        text = "EMAIL ADDRESS",
                                        style = MaterialTheme.typography.labelMedium.copy(
                                            color = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.5f)
                                        )
                                    )
                                    Text(
                                        text = contact.contactEmail ?: "N/A",
                                        style = MaterialTheme.typography.bodyLarge.copy(
                                            color = MaterialTheme.colorScheme.onBackground
                                        )
                                    )
                                }
                            }
                        }
                    }
                )

                Spacer(modifier = Modifier.height(spacing.Space32))

                // Action Buttons
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(spacing.Space16)
                ) {
                    AppButton(
                        text = "EDIT",
                        onClick = { onNavigateToEditContact(contact.id) },
                        type = AppButtonType.Secondary,
                        icon = Icons.Default.Edit,
                        modifier = Modifier.weight(1f)
                    )

                    AppButton(
                        text = "DELETE",
                        onClick = { showDeleteDialog = true },
                        type = AppButtonType.Outline,
                        icon = Icons.Default.Delete,
                        modifier = Modifier.weight(1f)
                    )
                }

                if (showDeleteDialog) {
                    AppDialog(
                        onDismissRequest = { showDeleteDialog = false },
                        title = "Delete Contact",
                        message = "Are you sure you want to remove ${contact.contactName} from your trusted contacts?",
                        confirmButtonText = "DELETE",
                        onConfirm = {
                            val cId = contact.id
                            onNavigateBack()
                            viewModel.deleteContact(cId)
                            showDeleteDialog = false
                        },
                        dismissButtonText = "CANCEL",
                        onDismiss = { showDeleteDialog = false },
                        icon = Icons.Default.Delete
                    )
                }
            } ?: run {
                AppLoadingState(message = "Loading contact details...")
            }
        }
    }
}
