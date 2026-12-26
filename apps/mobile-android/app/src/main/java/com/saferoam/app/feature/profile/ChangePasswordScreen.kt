package com.saferoam.app.feature.profile

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.core.ui.CustomTextField
import com.saferoam.app.core.ui.AppLayout
import com.saferoam.app.core.ui.AppToolbar
import com.saferoam.app.core.ui.LocalAppSpacing
import com.saferoam.app.core.ui.LocalAppRadius
import com.saferoam.app.theme.*

@Composable
fun ChangePasswordScreen(
    viewModel: ProfileViewModel,
    onNavigateBack: () -> Unit
) {
    val context = LocalContext.current
    var currentPassword by remember { mutableStateOf("") }
    var newPassword by remember { mutableStateOf("") }
    var confirmPassword by remember { mutableStateOf("") }

    var currentPasswordVisibility by remember { mutableStateOf(false) }
    var newPasswordVisibility by remember { mutableStateOf(false) }
    var confirmPasswordVisibility by remember { mutableStateOf(false) }

    var loading by remember { mutableStateOf(false) }

    // Real-time Validation checks
    val isLengthValid = newPassword.length >= 6
    val isDifferent = newPassword.isNotEmpty() && currentPassword.isNotEmpty() && newPassword != currentPassword
    val isMatching = confirmPassword.isNotEmpty() && newPassword == confirmPassword

    // Password strength calculation
    val strengthScore = remember(newPassword) {
        var score = 0
        if (newPassword.length >= 8) score++
        if (newPassword.any { it.isDigit() }) score++
        if (newPassword.any { it.isUpperCase() }) score++
        if (newPassword.any { !it.isLetterOrDigit() }) score++
        score
    }

    val (strengthText, strengthColor) = remember(strengthScore, newPassword) {
        if (newPassword.isEmpty()) "" to Color.Transparent
        else when (strengthScore) {
            0, 1 -> "Weak" to SafeRed
            2, 3 -> "Medium" to SafeAmber
            else -> "Strong" to SafeGreen
        }
    }

    val spacing = LocalAppSpacing.current
    val radius = LocalAppRadius.current

    AppLayout(
        topBar = {
            AppToolbar(
                title = "Change Password",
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

            // Card container for fields
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, Border, RoundedCornerShape(radius.XL)),
                colors = CardDefaults.cardColors(containerColor = CardBg),
                shape = RoundedCornerShape(radius.XL)
            ) {
                Column(
                    modifier = Modifier.padding(spacing.Space24),
                    verticalArrangement = Arrangement.spacedBy(spacing.Space16)
                ) {
                    // 1. Current Password
                    CustomTextField(
                        value = currentPassword,
                        onValueChange = { currentPassword = it },
                        label = "CURRENT PASSWORD",
                        placeholder = "••••••••",
                        visualTransformation = if (currentPasswordVisibility) VisualTransformation.None else PasswordVisualTransformation(),
                        leadingIcon = {
                            Icon(imageVector = Icons.Default.Lock, contentDescription = null, tint = TextMuted, modifier = Modifier.size(20.dp))
                        },
                        trailingIcon = {
                            IconButton(onClick = { currentPasswordVisibility = !currentPasswordVisibility }) {
                                Icon(
                                    imageVector = if (currentPasswordVisibility) Icons.Default.VisibilityOff else Icons.Default.Visibility,
                                    contentDescription = "Toggle password visibility",
                                    tint = TextMuted,
                                    modifier = Modifier.size(20.dp)
                                )
                            }
                        },
                        keyboardOptions = KeyboardOptions(
                            keyboardType = KeyboardType.Password,
                            imeAction = ImeAction.Next
                        )
                    )

                    // 2. New Password
                    CustomTextField(
                        value = newPassword,
                        onValueChange = { newPassword = it },
                        label = "NEW PASSWORD",
                        placeholder = "••••••••",
                        visualTransformation = if (newPasswordVisibility) VisualTransformation.None else PasswordVisualTransformation(),
                        leadingIcon = {
                            Icon(imageVector = Icons.Default.LockOpen, contentDescription = null, tint = TextMuted, modifier = Modifier.size(20.dp))
                        },
                        trailingIcon = {
                            IconButton(onClick = { newPasswordVisibility = !newPasswordVisibility }) {
                                Icon(
                                    imageVector = if (newPasswordVisibility) Icons.Default.VisibilityOff else Icons.Default.Visibility,
                                    contentDescription = "Toggle password visibility",
                                    tint = TextMuted,
                                    modifier = Modifier.size(20.dp)
                                )
                            }
                        },
                        keyboardOptions = KeyboardOptions(
                            keyboardType = KeyboardType.Password,
                            imeAction = ImeAction.Next
                        )
                    )

                    // Password Strength Indicator UI
                    if (newPassword.isNotEmpty()) {
                        Column(modifier = Modifier.fillMaxWidth().padding(horizontal = spacing.Space4)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = "Password Strength:",
                                    color = TextMuted,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Medium
                                )
                                Text(
                                    text = strengthText,
                                    color = strengthColor,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                            Spacer(modifier = Modifier.height(spacing.Space4))
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(spacing.Space4)
                            ) {
                                for (i in 1..4) {
                                    val filled = i <= strengthScore
                                    val barColor = if (filled) strengthColor else Border
                                    Box(
                                        modifier = Modifier
                                            .weight(1f)
                                            .height(4.dp)
                                            .background(barColor, RoundedCornerShape(2.dp))
                                    )
                                }
                            }
                        }
                    }

                    // 3. Confirm New Password
                    CustomTextField(
                        value = confirmPassword,
                        onValueChange = { confirmPassword = it },
                        label = "CONFIRM NEW PASSWORD",
                        placeholder = "••••••••",
                        visualTransformation = if (confirmPasswordVisibility) VisualTransformation.None else PasswordVisualTransformation(),
                        leadingIcon = {
                            Icon(imageVector = Icons.Default.Lock, contentDescription = null, tint = TextMuted, modifier = Modifier.size(20.dp))
                        },
                        trailingIcon = {
                            IconButton(onClick = { confirmPasswordVisibility = !confirmPasswordVisibility }) {
                                Icon(
                                    imageVector = if (confirmPasswordVisibility) Icons.Default.VisibilityOff else Icons.Default.Visibility,
                                    contentDescription = "Toggle password visibility",
                                    tint = TextMuted,
                                    modifier = Modifier.size(20.dp)
                                )
                            }
                        },
                        keyboardOptions = KeyboardOptions(
                            keyboardType = KeyboardType.Password,
                            imeAction = ImeAction.Done
                        )
                    )

                    // Validation status feedback
                    if (newPassword.isNotEmpty() || confirmPassword.isNotEmpty()) {
                        Column(
                            modifier = Modifier.fillMaxWidth().padding(horizontal = spacing.Space4),
                            verticalArrangement = Arrangement.spacedBy(spacing.Space4)
                        ) {
                            ValidationRow(text = "At least 6 characters", isValid = isLengthValid)
                            ValidationRow(text = "Different from current password", isValid = isDifferent)
                            ValidationRow(text = "Confirm password matches new", isValid = isMatching)
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(spacing.Space32))

            // CTA Button / Loading
            if (loading) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(52.dp)
                        .background(CardBgSecondary, RoundedCornerShape(26.dp)),
                    contentAlignment = Alignment.Center
                ) {
                    CircularProgressIndicator(
                        color = Color.White,
                        modifier = Modifier.size(24.dp),
                        strokeWidth = 2.dp
                    )
                }
            } else {
                val isButtonEnabled = isLengthValid && isDifferent && isMatching
                Button(
                    onClick = {
                        loading = true
                        viewModel.changePassword(currentPassword, newPassword) { result ->
                            loading = false
                            result.onSuccess {
                                Toast.makeText(context, "Password updated successfully!", Toast.LENGTH_LONG).show()
                                onNavigateBack()
                            }.onFailure { err ->
                                Toast.makeText(context, "Failed to update password: ${err.message}", Toast.LENGTH_LONG).show()
                            }
                        }
                    },
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(52.dp),
                    shape = RoundedCornerShape(26.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = SafeRed,
                        disabledContainerColor = Border.copy(alpha = 0.5f)
                    ),
                    enabled = isButtonEnabled
                ) {
                    Text(
                        text = "Update Password",
                        color = if (isButtonEnabled) Color.White else TextMuted,
                        fontWeight = FontWeight.Bold,
                        fontSize = 15.sp
                    )
                }
            }

        }
    }
}

@Composable
private fun ValidationRow(text: String, isValid: Boolean) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        Icon(
            imageVector = if (isValid) Icons.Default.CheckCircle else Icons.Default.Cancel,
            contentDescription = null,
            tint = if (isValid) SafeGreen else SafeRed.copy(alpha = 0.6f),
            modifier = Modifier.size(14.dp)
        )
        Text(
            text = text,
            color = if (isValid) TextPrimary else TextMuted,
            fontSize = 12.sp,
            fontWeight = FontWeight.Medium
        )
    }
}
