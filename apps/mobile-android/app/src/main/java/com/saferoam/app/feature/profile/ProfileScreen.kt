package com.saferoam.app.feature.profile

import android.widget.Toast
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
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.filled.Help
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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.core.ui.AppLayout
import com.saferoam.app.core.ui.AppToolbar
import com.saferoam.app.core.ui.LocalAppSpacing
import com.saferoam.app.core.ui.LocalAppRadius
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

    // Calculate dynamic initials for the monogram avatar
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
                .padding(horizontal = spacing.Space16),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            // Redesigned Premium Profile Hero Card
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .border(
                        androidx.compose.foundation.BorderStroke(
                            1.dp,
                            Brush.linearGradient(
                                colors = listOf(SafeRed.copy(alpha = 0.4f), SafePurple.copy(alpha = 0.4f))
                            )
                        ),
                        RoundedCornerShape(24.dp)
                    ),
                colors = CardDefaults.cardColors(containerColor = CardBg),
                shape = RoundedCornerShape(24.dp)
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(spacing.Space20),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(spacing.Space20)
                ) {
                    // Monogram Gradient Initials Avatar
                    Box(
                        modifier = Modifier
                            .size(72.dp)
                            .clip(CircleShape)
                            .background(
                                Brush.linearGradient(
                                    colors = listOf(SafeRed, SafePurple)
                                )
                            )
                            .border(1.5.dp, Color.White.copy(alpha = 0.2f), CircleShape),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = initials,
                            color = Color.White,
                            fontWeight = FontWeight.Bold,
                            fontSize = 24.sp
                        )
                    }

                    Column(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(spacing.Space4)
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(spacing.Space8)
                        ) {
                            Text(
                                text = userName,
                                style = MaterialTheme.typography.titleLarge.copy(
                                    fontWeight = FontWeight.Bold,
                                    color = Color.White
                                )
                            )
                            // Active Member Badge (Sleek PRO Tag)
                            Box(
                                modifier = Modifier
                                    .background(SafeGreen.copy(alpha = 0.15f), RoundedCornerShape(8.dp))
                                    .border(0.5.dp, SafeGreen.copy(alpha = 0.3f), RoundedCornerShape(8.dp))
                                    .padding(horizontal = spacing.Space8, vertical = spacing.Space4),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    text = "PRO",
                                    color = SafeGreen,
                                    fontWeight = FontWeight.Black,
                                    fontSize = 11.sp
                                )
                            }
                        }

                        Text(
                            text = userEmail,
                            style = MaterialTheme.typography.bodyMedium.copy(
                                color = TextMuted
                            )
                        )

                        Text(
                            text = userPhone,
                            style = MaterialTheme.typography.bodySmall.copy(
                                color = TextMuted.copy(alpha = 0.7f),
                                fontWeight = FontWeight.Medium
                            )
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(spacing.Space16))

            // Safety Status Card
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, SafeGreen.copy(alpha = 0.25f), RoundedCornerShape(16.dp)),
                colors = CardDefaults.cardColors(containerColor = SafeGreenGlow),
                shape = RoundedCornerShape(16.dp)
            ) {
                Row(
                    modifier = Modifier.padding(spacing.Space16),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(spacing.Space16)
                ) {
                    Box(
                        modifier = Modifier
                            .size(36.dp)
                            .clip(CircleShape)
                            .background(SafeGreen.copy(alpha = 0.2f)),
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
                            text = "Safety Status",
                            style = MaterialTheme.typography.titleMedium.copy(
                                fontWeight = FontWeight.Bold,
                                color = Color.White,
                                fontSize = 15.sp
                            )
                        )
                        Text(
                            text = "All systems active. No active alerts.",
                            style = MaterialTheme.typography.bodyMedium.copy(
                                color = SafeGreen,
                                fontSize = 12.sp
                            )
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(spacing.Space24))

            // Menu rows
            Column(
                modifier = Modifier
                    .fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(spacing.Space8)
            ) {
                ProfileMenuRow(
                    icon = Icons.Default.Person,
                    title = "Edit Profile",
                    onClick = onNavigateToPersonalInfo
                )
                ProfileMenuRow(
                    icon = Icons.Default.Security,
                    title = "Security Access",
                    onClick = onNavigateToSecurity
                )
                ProfileMenuRow(
                    icon = Icons.Default.Gavel,
                    title = "App Permissions",
                    onClick = onNavigateToAppPermissions
                )
                ProfileMenuRow(
                    icon = Icons.Default.PrivacyTip,
                    title = "Privacy Settings",
                    onClick = onNavigateToPrivacySettings
                )
                ProfileMenuRow(
                    icon = Icons.Default.Notifications,
                    title = "Notifications",
                    onClick = onNavigateToNotifications
                )
                ProfileMenuRow(
                    icon = Icons.AutoMirrored.Filled.Help,
                    title = "Help & Support",
                    onClick = onNavigateToHelpSupport
                )
                ProfileMenuRow(
                    icon = Icons.Default.Info,
                    title = "About SafeRoam",
                    onClick = onNavigateToAbout
                )
                ProfileMenuRow(
                    icon = Icons.Default.PrivacyTip,
                    title = "Privacy Policy",
                    onClick = onNavigateToPrivacyPolicy
                )
                ProfileMenuRow(
                    icon = Icons.Default.Description,
                    title = "Terms",
                    onClick = onNavigateToTermsOfService
                )
            }

            Spacer(modifier = Modifier.height(spacing.Space32))

            HorizontalDivider(
                color = Border
            )

            Spacer(modifier = Modifier.height(spacing.Space24))

            // Log Out Button
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp)
                    .border(1.dp, Border, RoundedCornerShape(26.dp))
                    .clip(RoundedCornerShape(26.dp))
                    .clickable { viewModel.logout(onLogout) },
                contentAlignment = Alignment.Center
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(spacing.Space8)
                ) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Filled.ExitToApp,
                        contentDescription = null,
                        tint = TextPrimary.copy(alpha = 0.8f),
                        modifier = Modifier.size(20.dp)
                    )
                    Text(
                        text = "Log Out",
                        color = Color.White,
                        fontWeight = FontWeight.Bold,
                        fontSize = 14.5.sp
                    )
                }
            }

            Spacer(modifier = Modifier.height(spacing.Space12))

            // Delete Account Button (destructive)
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp)
                    .border(1.dp, SafeRed.copy(alpha = 0.4f), RoundedCornerShape(26.dp))
                    .clip(RoundedCornerShape(26.dp))
                    .background(SafeRedGlow)
                    .clickable { showDeleteDialog = true },
                contentAlignment = Alignment.Center
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(spacing.Space8)
                ) {
                    Icon(
                        imageVector = Icons.Default.DeleteForever,
                        contentDescription = null,
                        tint = SafeRed.copy(alpha = 0.8f),
                        modifier = Modifier.size(20.dp)
                    )
                    Text(
                        text = "Delete Account",
                        color = SafeRed,
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 14.5.sp
                    )
                }
            }

            Spacer(modifier = Modifier.height(spacing.Space16))
        }
    }

    // Delete Account Confirmation Dialog
    if (showDeleteDialog) {
        AlertDialog(
            onDismissRequest = { if (!deleteLoading) showDeleteDialog = false },
            title = {
                Text(
                    text = "Delete Account?",
                    color = Color.White,
                    fontWeight = FontWeight.Bold
                )
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        text = "This action will permanently schedule your account for deletion.",
                        color = TextMuted,
                        fontSize = 13.sp
                    )
                    Text(
                        text = "• All your journey data will be deleted\n• Your trusted contacts will be removed\n• Your evidence vault will be cleared",
                        color = TextMuted,
                        fontSize = 12.sp,
                        lineHeight = 18.sp
                    )
                    Text(
                        text = "This cannot be undone.",
                        color = SafeRed,
                        fontWeight = FontWeight.Bold,
                        fontSize = 13.sp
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
                                Toast.makeText(context, "Account deletion scheduled. Goodbye!", Toast.LENGTH_LONG).show()
                                onDeleteAccount()
                            }.onFailure { err ->
                                Toast.makeText(context, "Failed: ${err.message}", Toast.LENGTH_LONG).show()
                            }
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = SafeRed),
                    shape = RoundedCornerShape(20.dp),
                    enabled = !deleteLoading
                ) {
                    if (deleteLoading) {
                        CircularProgressIndicator(
                            color = Color.White,
                            modifier = Modifier.size(16.dp),
                            strokeWidth = 2.dp
                        )
                    } else {
                        Text("DELETE ACCOUNT", color = TextPrimary, fontWeight = FontWeight.Bold)
                    }
                }
            },
            dismissButton = {
                TextButton(
                    onClick = { showDeleteDialog = false },
                    enabled = !deleteLoading
                ) {
                    Text("CANCEL", color = TextPrimary.copy(alpha = 0.6f))
                }
            },
            containerColor = CardBg
        )
    }
}

@Composable
fun ProfileMenuRow(
    icon: ImageVector,
    title: String,
    onClick: () -> Unit
) {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .background(CardBg, RoundedCornerShape(16.dp))
            .border(1.dp, Border, RoundedCornerShape(16.dp))
            .clickable { onClick() }
            .padding(16.dp)
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.fillMaxWidth()
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = SafeRed,
                modifier = Modifier.size(20.dp)
            )
            Spacer(modifier = Modifier.width(16.dp))
            Text(
                text = title,
                style = MaterialTheme.typography.titleMedium.copy(
                    fontWeight = FontWeight.Bold,
                    color = Color.White,
                    fontSize = 15.sp
                ),
                modifier = Modifier.weight(1f)
            )
            Icon(
                imageVector = Icons.AutoMirrored.Filled.KeyboardArrowRight,
                contentDescription = null,
                tint = TextPrimary.copy(alpha = 0.4f),
                modifier = Modifier.size(20.dp)
            )
        }
    }
}
