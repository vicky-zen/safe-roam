package com.saferoam.app.feature.profile

import android.widget.Toast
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
import androidx.compose.material.icons.automirrored.filled.ExitToApp
import androidx.compose.material.icons.automirrored.filled.Help
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.saferoam.app.core.ui.AppButton
import com.saferoam.app.core.ui.AppButtonType
import com.saferoam.app.core.ui.AppCard
import com.saferoam.app.core.ui.AppLayout
import com.saferoam.app.core.ui.AppToolbar
import com.saferoam.app.core.ui.LocalAppRadius
import com.saferoam.app.core.ui.LocalAppSpacing
import com.saferoam.app.theme.*

@Composable
fun ProfileScreen(
    viewModel: ProfileViewModel,
    onNavigateToPersonalInfo: () -> Unit,
    onNavigateToSecurity: () -> Unit,
    onNavigateToAppPermissions: () -> Unit,
    onNavigateToNotifications: () -> Unit,
    onNavigateToPrivacyPolicy: () -> Unit,
    onNavigateToTermsOfService: () -> Unit,
    onNavigateToPrivacySettings: () -> Unit,
    onNavigateToHelpSupport: () -> Unit,
    onNavigateToAbout: () -> Unit,
    onLogout: () -> Unit,
    onDeleteAccount: () -> Unit = {}
) {
    val context = LocalContext.current
    val userName by viewModel.userName.collectAsState()
    val userEmail by viewModel.userEmail.collectAsState()
    val userPhone by viewModel.userPhone.collectAsState()

    var showDeleteDialog by remember { mutableStateOf(false) }
    var deleteLoading by remember { mutableStateOf(false) }

    val initials = remember(userName) {
        if (userName.isBlank()) "SR"
        else {
            val parts = userName.trim().split("\\s+".toRegex())
            if (parts.size >= 2) {
                "${parts[0].firstOrNull() ?: ""}${parts[1].firstOrNull() ?: ""}".uppercase()
            } else {
                userName.take(2).uppercase()
            }
        }
    }

    LaunchedEffect(Unit) {
        viewModel.fetchProfile()
    }

    val spacing = LocalAppSpacing.current
    val radius = LocalAppRadius.current

    AppLayout(
        topBar = {
            AppToolbar(
                title = "Profile",
                onBackClick = null
            )
        }
    ) { _ ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(MaterialTheme.colorScheme.background)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = spacing.Space20),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Spacer(modifier = Modifier.height(spacing.Space8))

            // Profile Identity Card (single-elevation hairline surface, obsidian monogram)
            AppCard(modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(spacing.Space20),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(spacing.Space16)
                ) {
                    Box(
                        modifier = Modifier
                            .size(64.dp)
                            .clip(CircleShape)
                            .background(MaterialTheme.colorScheme.onBackground),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = initials,
                            style = MaterialTheme.typography.titleLarge.copy(
                                color = MaterialTheme.colorScheme.background,
                                fontWeight = FontWeight.Bold
                            )
                        )
                    }

                    Column(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(2.dp)
                    ) {
                        Text(
                            text = userName.ifBlank { "SafeRoam member" },
                            style = MaterialTheme.typography.titleLarge.copy(
                                fontWeight = FontWeight.Bold,
                                color = MaterialTheme.colorScheme.onSurface
                            ),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        if (userEmail.isNotBlank()) {
                            Text(
                                text = userEmail,
                                style = MaterialTheme.typography.bodyMedium.copy(
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                ),
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        if (userPhone.isNotBlank()) {
                            Text(
                                text = userPhone,
                                style = MaterialTheme.typography.bodySmall.copy(
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    fontFamily = SafeRoamMonoFamily
                                ),
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(spacing.Space16))

            // Protection Readiness Strip
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(radius.Large),
                color = SafeGreen.copy(alpha = 0.10f),
                border = BorderStroke(1.dp, SafeGreen.copy(alpha = 0.25f))
            ) {
                Row(
                    modifier = Modifier.padding(spacing.Space16),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(spacing.Space16)
                ) {
                    Box(
                        modifier = Modifier
                            .size(40.dp)
                            .clip(RoundedCornerShape(radius.Medium))
                            .background(SafeGreen.copy(alpha = 0.16f)),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = Icons.Default.Shield,
                            contentDescription = null,
                            tint = SafeGreen,
                            modifier = Modifier.size(20.dp)
                        )
                    }
                    Column {
                        Text(
                            text = "Protection readiness",
                            style = MaterialTheme.typography.titleSmall.copy(
                                fontWeight = FontWeight.Bold,
                                color = MaterialTheme.colorScheme.onSurface
                            )
                        )
                        Text(
                            text = "Passive telemetry and trusted alerts are active.",
                            style = MaterialTheme.typography.bodySmall.copy(
                                color = SafeGreen,
                                fontWeight = FontWeight.Medium
                            )
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(spacing.Space24))

            // Account & Safety Settings Group
            Text(
                text = "Account & safety",
                style = MaterialTheme.typography.titleMedium.copy(
                    color = MaterialTheme.colorScheme.onBackground,
                    fontWeight = FontWeight.SemiBold
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = spacing.Space8)
            )

            AppCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.fillMaxWidth()) {
                    GroupedProfileRow(
                        icon = Icons.Default.Person,
                        title = "Personal information",
                        onClick = onNavigateToPersonalInfo
                    )
                    HorizontalDivider(
                        modifier = Modifier.padding(start = 56.dp),
                        color = MaterialTheme.colorScheme.outlineVariant
                    )
                    GroupedProfileRow(
                        icon = Icons.Default.Security,
                        title = "Security & duress access",
                        onClick = onNavigateToSecurity
                    )
                    HorizontalDivider(
                        modifier = Modifier.padding(start = 56.dp),
                        color = MaterialTheme.colorScheme.outlineVariant
                    )
                    GroupedProfileRow(
                        icon = Icons.Default.Gavel,
                        title = "App permissions",
                        onClick = onNavigateToAppPermissions
                    )
                    HorizontalDivider(
                        modifier = Modifier.padding(start = 56.dp),
                        color = MaterialTheme.colorScheme.outlineVariant
                    )
                    GroupedProfileRow(
                        icon = Icons.Default.PrivacyTip,
                        title = "Privacy settings",
                        onClick = onNavigateToPrivacySettings
                    )
                    HorizontalDivider(
                        modifier = Modifier.padding(start = 56.dp),
                        color = MaterialTheme.colorScheme.outlineVariant
                    )
                    GroupedProfileRow(
                        icon = Icons.Default.Notifications,
                        title = "Notifications",
                        onClick = onNavigateToNotifications
                    )
                }
            }

            Spacer(modifier = Modifier.height(spacing.Space20))

            // Support & Legal Group
            Text(
                text = "Support & legal",
                style = MaterialTheme.typography.titleMedium.copy(
                    color = MaterialTheme.colorScheme.onBackground,
                    fontWeight = FontWeight.SemiBold
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = spacing.Space8)
            )

            AppCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.fillMaxWidth()) {
                    GroupedProfileRow(
                        icon = Icons.AutoMirrored.Filled.Help,
                        title = "Help & support",
                        onClick = onNavigateToHelpSupport
                    )
                    HorizontalDivider(
                        modifier = Modifier.padding(start = 56.dp),
                        color = MaterialTheme.colorScheme.outlineVariant
                    )
                    GroupedProfileRow(
                        icon = Icons.Default.Info,
                        title = "About SafeRoam",
                        onClick = onNavigateToAbout
                    )
                    HorizontalDivider(
                        modifier = Modifier.padding(start = 56.dp),
                        color = MaterialTheme.colorScheme.outlineVariant
                    )
                    GroupedProfileRow(
                        icon = Icons.Default.PrivacyTip,
                        title = "Privacy policy",
                        onClick = onNavigateToPrivacyPolicy
                    )
                    HorizontalDivider(
                        modifier = Modifier.padding(start = 56.dp),
                        color = MaterialTheme.colorScheme.outlineVariant
                    )
                    GroupedProfileRow(
                        icon = Icons.Default.Description,
                        title = "Terms of service",
                        onClick = onNavigateToTermsOfService
                    )
                }
            }

            Spacer(modifier = Modifier.height(spacing.Space24))

            // Sign Out Action
            AppButton(
                text = "Sign out",
                onClick = { viewModel.logout(onLogout) },
                type = AppButtonType.Outline,
                icon = Icons.AutoMirrored.Filled.ExitToApp,
                modifier = Modifier.fillMaxWidth()
            )

            Spacer(modifier = Modifier.height(spacing.Space12))

            // Delete Account Action (destructive)
            Surface(
                onClick = { showDeleteDialog = true },
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp),
                shape = RoundedCornerShape(radius.Medium),
                color = SafeRed.copy(alpha = 0.08f),
                border = BorderStroke(1.dp, SafeRed.copy(alpha = 0.28f))
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.Center
                ) {
                    Icon(
                        imageVector = Icons.Default.DeleteForever,
                        contentDescription = null,
                        tint = SafeRed,
                        modifier = Modifier.size(18.dp)
                    )
                    Spacer(modifier = Modifier.width(spacing.Space8))
                    Text(
                        text = "Delete account",
                        style = MaterialTheme.typography.titleMedium.copy(
                            color = SafeRed,
                            fontWeight = FontWeight.SemiBold
                        )
                    )
                }
            }

            Spacer(modifier = Modifier.height(spacing.Space24))
        }
    }

    // Delete Account Confirmation Dialog (Theme-Aware)
    if (showDeleteDialog) {
        AlertDialog(
            onDismissRequest = { if (!deleteLoading) showDeleteDialog = false },
            title = {
                Text(
                    text = "Delete account?",
                    style = MaterialTheme.typography.titleLarge.copy(
                        color = MaterialTheme.colorScheme.onSurface,
                        fontWeight = FontWeight.Bold
                    )
                )
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(spacing.Space8)) {
                    Text(
                        text = "This action permanently schedules your SafeRoam account for deletion.",
                        style = MaterialTheme.typography.bodyMedium.copy(
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    )
                    Text(
                        text = "• All journey history will be removed\n• Your trusted contacts list will be cleared\n• Your evidence vault will be erased",
                        style = MaterialTheme.typography.bodySmall.copy(
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    )
                    Text(
                        text = "This cannot be undone.",
                        style = MaterialTheme.typography.bodyMedium.copy(
                            color = SafeRed,
                            fontWeight = FontWeight.SemiBold
                        )
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        deleteLoading = true
                        viewModel.deleteAccount { result ->
                            deleteLoading = false
                            result.onSuccess {
                                showDeleteDialog = false
                                Toast.makeText(context, "Account deletion scheduled.", Toast.LENGTH_LONG).show()
                                onDeleteAccount()
                            }.onFailure { err ->
                                Toast.makeText(context, "Failed: ${err.message}", Toast.LENGTH_LONG).show()
                            }
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = SafeRed, contentColor = Color.White),
                    shape = RoundedCornerShape(radius.Medium),
                    enabled = !deleteLoading
                ) {
                    if (deleteLoading) {
                        CircularProgressIndicator(
                            color = Color.White,
                            modifier = Modifier.size(16.dp),
                            strokeWidth = 2.dp
                        )
                    } else {
                        Text("Delete account", fontWeight = FontWeight.SemiBold)
                    }
                }
            },
            dismissButton = {
                TextButton(
                    onClick = { showDeleteDialog = false },
                    enabled = !deleteLoading
                ) {
                    Text("Cancel", color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            },
            containerColor = MaterialTheme.colorScheme.surface,
            shape = RoundedCornerShape(radius.XLarge)
        )
    }
}

@Composable
private fun GroupedProfileRow(
    icon: ImageVector,
    title: String,
    onClick: () -> Unit
) {
    val spacing = LocalAppSpacing.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 56.dp)
            .clickable { onClick() }
            .padding(horizontal = spacing.Space16, vertical = spacing.Space12),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(20.dp)
        )
        Spacer(modifier = Modifier.width(spacing.Space16))
        Text(
            text = title,
            style = MaterialTheme.typography.titleMedium.copy(
                fontWeight = FontWeight.Medium,
                color = MaterialTheme.colorScheme.onSurface
            ),
            modifier = Modifier.weight(1f)
        )
        Icon(
            imageVector = Icons.AutoMirrored.Filled.KeyboardArrowRight,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.6f),
            modifier = Modifier.size(20.dp)
        )
    }
}

@Composable
fun ProfileMenuRow(
    icon: ImageVector,
    title: String,
    onClick: () -> Unit
) {
    AppCard(
        modifier = Modifier.fillMaxWidth(),
        onClick = onClick
    ) {
        GroupedProfileRow(icon = icon, title = title, onClick = onClick)
    }
}
