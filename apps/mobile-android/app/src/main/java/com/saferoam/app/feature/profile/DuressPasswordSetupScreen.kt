package com.saferoam.app.feature.profile

import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.core.ui.CustomTextField
import com.saferoam.app.core.ui.PrimaryButton
import com.saferoam.app.core.ui.AppLayout
import com.saferoam.app.core.ui.AppToolbar
import com.saferoam.app.core.ui.LocalAppSpacing
import com.saferoam.app.core.ui.LocalAppRadius
import com.saferoam.app.theme.*

@Composable
fun DuressPasswordSetupScreen(
    viewModel: ProfileViewModel,
    onNavigateBack: () -> Unit
) {
    val context = LocalContext.current
    val duressConfigured by viewModel.duressConfigured.collectAsState()

    var currentPassword by remember { mutableStateOf("") }
    var duressPass by remember { mutableStateOf("") }
    var confirmDuressPass by remember { mutableStateOf("") }
    var actionLoading by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        viewModel.fetchSettings()
    }

    val spacing = LocalAppSpacing.current
    val radius = LocalAppRadius.current

    AppLayout(
        topBar = {
            AppToolbar(
                title = "Duress Password Setup",
                onBackClick = onNavigateBack
            )
        }
    ) { paddingValues ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(paddingValues)
                .background(MaterialTheme.colorScheme.background)
                .padding(horizontal = spacing.Space16)
                .verticalScroll(rememberScrollState()),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Spacer(modifier = Modifier.height(spacing.Space24))

            Icon(
                imageVector = Icons.Default.Lock,
                contentDescription = null,
                tint = SafeRed,
                modifier = Modifier.size(72.dp)
            )

            Spacer(modifier = Modifier.height(spacing.Space24))

            Text(
                text = "Coercion Duress Protection",
                style = MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.Bold, color = Color.White),
                textAlign = TextAlign.Center
            )

            Text(
                text = "A secondary password that looks normal but silently alerts your contacts when used. If forced to unlock your phone, enter your duress password instead of your real one.",
                style = MaterialTheme.typography.bodyMedium.copy(color = TextMuted),
                textAlign = TextAlign.Center,
                modifier = Modifier.padding(horizontal = spacing.Space16, vertical = spacing.Space8)
            )

            Spacer(modifier = Modifier.height(spacing.Space16))

            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(spacing.Space8),
                modifier = Modifier.padding(bottom = spacing.Space24)
            ) {
                Text("Status:", color = TextMuted, fontSize = 14.sp)
                Text(
                    text = if (duressConfigured) "DURESS PASSWORD ACTIVE" else "NOT CONFIGURING",
                    color = if (duressConfigured) SafeGreen else SafeAmber,
                    fontWeight = FontWeight.Bold,
                    fontSize = 14.sp
                )
            }

            CustomTextField(
                value = currentPassword,
                onValueChange = { currentPassword = it },
                label = "Current Account Password",
                placeholder = "••••••••",
                visualTransformation = PasswordVisualTransformation()
            )

            Spacer(modifier = Modifier.height(spacing.Space16))

            CustomTextField(
                value = duressPass,
                onValueChange = { duressPass = it },
                label = "Enter New Duress Password",
                placeholder = "••••••••",
                visualTransformation = PasswordVisualTransformation()
            )

            Spacer(modifier = Modifier.height(spacing.Space16))

            CustomTextField(
                value = confirmDuressPass,
                onValueChange = { confirmDuressPass = it },
                label = "Confirm New Duress Password",
                placeholder = "••••••••",
                visualTransformation = PasswordVisualTransformation()
            )

            Spacer(modifier = Modifier.height(spacing.Space40))

            PrimaryButton(
                text = "ACTIVATE DURESS PASSWORD",
                onClick = {
                    if (currentPassword.isBlank()) {
                        Toast.makeText(context, "Current login password is required", Toast.LENGTH_SHORT).show()
                    } else if (duressPass.isBlank()) {
                        Toast.makeText(context, "New duress password cannot be empty", Toast.LENGTH_SHORT).show()
                    } else if (duressPass != confirmDuressPass) {
                        Toast.makeText(context, "New passwords do not match", Toast.LENGTH_SHORT).show()
                    } else {
                        actionLoading = true
                        viewModel.updateDuressPassword(currentPassword, duressPass) { res ->
                            actionLoading = false
                            res.onSuccess {
                                Toast.makeText(context, "Coercion Duress Password configured successfully", Toast.LENGTH_LONG).show()
                                onNavigateBack()
                            }.onFailure { err ->
                                Toast.makeText(context, "Error: ${err.message}", Toast.LENGTH_LONG).show()
                            }
                        }
                    }
                },
                loading = actionLoading
            )

            if (duressConfigured) {
                Spacer(modifier = Modifier.height(spacing.Space16))
                Button(
                    onClick = {
                        if (currentPassword.isBlank()) {
                            Toast.makeText(context, "Current login password is required to remove duress password", Toast.LENGTH_SHORT).show()
                        } else {
                            actionLoading = true
                            viewModel.removeDuressPassword(currentPassword) { res ->
                                actionLoading = false
                                res.onSuccess {
                                    Toast.makeText(context, "Duress password removed successfully", Toast.LENGTH_LONG).show()
                                    onNavigateBack()
                                }.onFailure { err ->
                                    Toast.makeText(context, "Error: ${err.message}", Toast.LENGTH_LONG).show()
                                }
                            }
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = SafeRedGlow),
                    border = BorderStroke(1.dp, SafeRed.copy(alpha = 0.3f)),
                    modifier = Modifier.fillMaxWidth().height(50.dp),
                    enabled = !actionLoading
                ) {
                    Text("REMOVE DURESS PASSWORD", color = SafeRed, fontWeight = FontWeight.Bold)
                }
            }

        }
    }
}
