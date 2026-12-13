package com.saferoam.app.feature.auth

import android.widget.Toast
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.saferoam.app.R
import com.saferoam.app.core.ui.*
import com.saferoam.app.theme.*

@Composable
fun RegisterScreen(
    viewModel: AuthViewModel,
    onNavigateToOtp: (phone: String) -> Unit,
    onNavigateToLogin: () -> Unit
) {
    var name by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var confirmPassword by remember { mutableStateOf("") }
    var duressPassword by remember { mutableStateOf("") }

    var nameError by remember { mutableStateOf<String?>(null) }
    var emailError by remember { mutableStateOf<String?>(null) }
    var phoneError by remember { mutableStateOf<String?>(null) }
    var passwordError by remember { mutableStateOf<String?>(null) }
    var confirmPasswordError by remember { mutableStateOf<String?>(null) }
    var duressPasswordError by remember { mutableStateOf<String?>(null) }

    var passwordVisibility by remember { mutableStateOf(false) }
    var confirmPasswordVisibility by remember { mutableStateOf(false) }
    var duressPasswordVisibility by remember { mutableStateOf(false) }

    var termsAccepted by remember { mutableStateOf(false) }
    var privacyAccepted by remember { mutableStateOf(false) }
    var termsError by remember { mutableStateOf<String?>(null) }

    val uiState by viewModel.uiState.collectAsState()
    val context = LocalContext.current

    LaunchedEffect(uiState) {
        when (uiState) {
            is AuthUiState.Success -> {
                viewModel.resetState()
                Toast.makeText(context, "Registration successful!", Toast.LENGTH_SHORT).show()
                viewModel.sendOtp(phone) {
                    onNavigateToOtp(phone)
                }
            }
            is AuthUiState.Error -> {
                Toast.makeText(context, (uiState as AuthUiState.Error).error, Toast.LENGTH_LONG).show()
                viewModel.resetState()
            }
            else -> {}
        }
    }

    val spacing = LocalAppSpacing.current
    val radius = LocalAppRadius.current

    AppLayout { _ ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = spacing.Space24),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Spacer(modifier = Modifier.height(spacing.Space24))

            // Brand Squircle
            Box(
                modifier = Modifier
                    .size(64.dp)
                    .background(MaterialTheme.colorScheme.surface, RoundedCornerShape(radius.Large))
                    .border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(radius.Large)),
                contentAlignment = Alignment.Center
            ) {
                Image(
                    painter = painterResource(id = R.drawable.safe_roam_logo),
                    contentDescription = "SafeRoam Logo",
                    modifier = Modifier.size(38.dp)
                )
            }

            Spacer(modifier = Modifier.height(spacing.Space20))

            // Heading Titles
            Text(
                text = "Create account",
                style = MaterialTheme.typography.headlineLarge.copy(
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.onBackground
                ),
                textAlign = TextAlign.Center
            )

            Spacer(modifier = Modifier.height(spacing.Space8))

            Text(
                text = "Set up your personal safety profile and trusted circle.",
                style = MaterialTheme.typography.bodyMedium.copy(
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                ),
                textAlign = TextAlign.Center
            )

            Spacer(modifier = Modifier.height(spacing.Space24))

            // Input Fields Form
            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(spacing.Space16)
            ) {
                AppTextField(
                    value = name,
                    onValueChange = {
                        name = it
                        nameError = null
                    },
                    label = "Full name",
                    placeholder = "Asha Sharma",
                    error = nameError,
                    leadingIcon = {
                        Icon(
                            imageVector = Icons.Default.Person,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(20.dp)
                        )
                    },
                    keyboardOptions = KeyboardOptions(
                        keyboardType = KeyboardType.Text,
                        imeAction = ImeAction.Next
                    )
                )

                AppTextField(
                    value = email,
                    onValueChange = {
                        email = it
                        emailError = null
                    },
                    label = "Email address",
                    placeholder = "name@example.com",
                    error = emailError,
                    leadingIcon = {
                        Icon(
                            imageVector = Icons.Default.Email,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(20.dp)
                        )
                    },
                    keyboardOptions = KeyboardOptions(
                        keyboardType = KeyboardType.Email,
                        imeAction = ImeAction.Next
                    )
                )

                AppTextField(
                    value = phone,
                    onValueChange = {
                        phone = it
                        phoneError = null
                    },
                    label = "Mobile number",
                    placeholder = "+91 98765 43210",
                    error = phoneError,
                    leadingIcon = {
                        Icon(
                            imageVector = Icons.Default.Phone,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(20.dp)
                        )
                    },
                    keyboardOptions = KeyboardOptions(
                        keyboardType = KeyboardType.Phone,
                        imeAction = ImeAction.Next
                    )
                )

                AppTextField(
                    value = password,
                    onValueChange = {
                        password = it
                        passwordError = null
                    },
                    label = "Password",
                    placeholder = "At least 8 characters",
                    error = passwordError,
                    visualTransformation = if (passwordVisibility) VisualTransformation.None else PasswordVisualTransformation(),
                    leadingIcon = {
                        Icon(
                            imageVector = Icons.Default.Lock,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(20.dp)
                        )
                    },
                    trailingIcon = {
                        IconButton(onClick = { passwordVisibility = !passwordVisibility }) {
                            Icon(
                                imageVector = if (passwordVisibility) Icons.Default.VisibilityOff else Icons.Default.Visibility,
                                contentDescription = "Toggle password visibility",
                                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.size(20.dp)
                            )
                        }
                    },
                    keyboardOptions = KeyboardOptions(
                        keyboardType = KeyboardType.Password,
                        imeAction = ImeAction.Next
                    )
                )

                AppTextField(
                    value = confirmPassword,
                    onValueChange = {
                        confirmPassword = it
                        confirmPasswordError = null
                    },
                    label = "Confirm password",
                    placeholder = "Re-enter password",
                    error = confirmPasswordError,
                    visualTransformation = if (confirmPasswordVisibility) VisualTransformation.None else PasswordVisualTransformation(),
                    leadingIcon = {
                        Icon(
                            imageVector = Icons.Default.Lock,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(20.dp)
                        )
                    },
                    trailingIcon = {
                        IconButton(onClick = { confirmPasswordVisibility = !confirmPasswordVisibility }) {
                            Icon(
                                imageVector = if (confirmPasswordVisibility) Icons.Default.VisibilityOff else Icons.Default.Visibility,
                                contentDescription = "Toggle password visibility",
                                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.size(20.dp)
                            )
                        }
                    },
                    keyboardOptions = KeyboardOptions(
                        keyboardType = KeyboardType.Password,
                        imeAction = ImeAction.Next
                    )
                )

                Column(modifier = Modifier.fillMaxWidth()) {
                    AppTextField(
                        value = duressPassword,
                        onValueChange = {
                            duressPassword = it
                            duressPasswordError = null
                        },
                        label = "Duress password (optional)",
                        placeholder = "Different from primary password",
                        error = duressPasswordError,
                        visualTransformation = if (duressPasswordVisibility) VisualTransformation.None else PasswordVisualTransformation(),
                        leadingIcon = {
                            Icon(
                                imageVector = Icons.Default.Shield,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.size(20.dp)
                            )
                        },
                        trailingIcon = {
                            IconButton(onClick = { duressPasswordVisibility = !duressPasswordVisibility }) {
                                Icon(
                                    imageVector = if (duressPasswordVisibility) Icons.Default.VisibilityOff else Icons.Default.Visibility,
                                    contentDescription = "Toggle password visibility",
                                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.size(20.dp)
                                )
                            }
                        },
                        keyboardOptions = KeyboardOptions(
                            keyboardType = KeyboardType.Password,
                            imeAction = ImeAction.Done
                        )
                    )
                    Spacer(modifier = Modifier.height(spacing.Space12))
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(radius.Medium))
                            .border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(radius.Medium))
                            .padding(spacing.Space12),
                        verticalAlignment = Alignment.Top,
                        horizontalArrangement = Arrangement.spacedBy(spacing.Space8)
                    ) {
                        Icon(
                            imageVector = Icons.Default.Info,
                            contentDescription = "Info",
                            tint = SafeBlue,
                            modifier = Modifier
                                .padding(top = 2.dp)
                                .size(18.dp)
                        )
                        Text(
                            text = "Used when forced to unlock the app. SafeRoam opens normally while sending silent SOS alerts to your trusted contacts.",
                            style = MaterialTheme.typography.bodySmall.copy(
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        )
                    }
                }

                // Terms and Privacy Checkboxes
                Column(modifier = Modifier.fillMaxWidth()) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable {
                                termsAccepted = !termsAccepted
                                termsError = null
                            }
                    ) {
                        Checkbox(
                            checked = termsAccepted,
                            onCheckedChange = {
                                termsAccepted = it
                                termsError = null
                            },
                            colors = CheckboxDefaults.colors(checkedColor = SafeRed)
                        )
                        Text(
                            text = "I accept the Terms and Conditions",
                            style = MaterialTheme.typography.bodyMedium.copy(
                                color = MaterialTheme.colorScheme.onBackground
                            )
                        )
                    }
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable {
                                privacyAccepted = !privacyAccepted
                                termsError = null
                            }
                    ) {
                        Checkbox(
                            checked = privacyAccepted,
                            onCheckedChange = {
                                privacyAccepted = it
                                termsError = null
                            },
                            colors = CheckboxDefaults.colors(checkedColor = SafeRed)
                        )
                        Text(
                            text = "I accept the Privacy Policy",
                            style = MaterialTheme.typography.bodyMedium.copy(
                                color = MaterialTheme.colorScheme.onBackground
                            )
                        )
                    }
                    if (termsError != null) {
                        Text(
                            text = termsError ?: "",
                            color = MaterialTheme.colorScheme.error,
                            style = MaterialTheme.typography.bodySmall,
                            modifier = Modifier.padding(start = spacing.Space12, top = spacing.Space4)
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(spacing.Space24))

            // Primary Register CTA
            AppButton(
                text = "Register & verify",
                onClick = {
                    var hasError = false
                    if (name.isBlank()) {
                        nameError = "Name cannot be empty"
                        hasError = true
                    }
                    if (email.isBlank() || !email.contains("@")) {
                        emailError = "Please enter a valid email address"
                        hasError = true
                    }
                    if (phone.isBlank() || !phone.matches(Regex("^\\+?[1-9]\\d{6,14}$"))) {
                        phoneError = "Please enter a valid phone number (e.g. +919876543210)"
                        hasError = true
                    }
                    if (password.length < 8) {
                        passwordError = "Password must be at least 8 characters"
                        hasError = true
                    } else if (!password.any { it.isUpperCase() }) {
                        passwordError = "Password must contain an uppercase letter"
                        hasError = true
                    } else if (!password.any { it.isDigit() }) {
                        passwordError = "Password must contain a number"
                        hasError = true
                    }
                    if (password != confirmPassword) {
                        confirmPasswordError = "Passwords do not match"
                        hasError = true
                    }
                    if (duressPassword.isNotEmpty()) {
                        if (duressPassword.length < 8) {
                            duressPasswordError = "Duress password must be at least 8 characters"
                            hasError = true
                        } else if (!duressPassword.any { it.isUpperCase() } || !duressPassword.any { it.isDigit() }) {
                            duressPasswordError = "Must include an uppercase letter and a number"
                            hasError = true
                        } else if (duressPassword == password) {
                            duressPasswordError = "Must be different from your primary password"
                            hasError = true
                        }
                    }
                    if (!termsAccepted || !privacyAccepted) {
                        termsError = "You must accept the Terms and Privacy Policy"
                        hasError = true
                    }

                    if (!hasError) {
                        viewModel.register(
                            name = name.trim(),
                            email = email.trim(),
                            phone = phone.trim(),
                            password = password,
                            duressPassword = duressPassword,
                            termsAccepted = termsAccepted,
                            privacyAccepted = privacyAccepted,
                            onSuccess = {}
                        )
                    }
                },
                loading = uiState is AuthUiState.Loading,
                modifier = Modifier.fillMaxWidth()
            )

            Spacer(modifier = Modifier.height(spacing.Space24))

            // Login Footer
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.padding(bottom = spacing.Space24)
            ) {
                Text(
                    text = "Already have an account?",
                    style = MaterialTheme.typography.bodyMedium.copy(
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                )
                Spacer(modifier = Modifier.width(spacing.Space8))
                Text(
                    text = "Sign in",
                    color = SafeRed,
                    style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold),
                    modifier = Modifier
                        .clickable { onNavigateToLogin() }
                        .padding(vertical = spacing.Space4)
                )
            }
        }
    }
}
