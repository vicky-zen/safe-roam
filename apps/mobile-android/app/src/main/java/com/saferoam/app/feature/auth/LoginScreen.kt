package com.saferoam.app.feature.auth

import android.widget.Toast
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.core.ui.*
import com.saferoam.app.theme.*
import androidx.compose.foundation.Image
import androidx.compose.ui.res.painterResource
import com.saferoam.app.R

@Composable
fun LoginScreen(
    viewModel: AuthViewModel,
    onNavigateToHome: () -> Unit,
    onNavigateToRegister: () -> Unit,
    onNavigateToForgotPassword: () -> Unit
) {
    var isEmailLogin by remember { mutableStateOf(true) }
    var email by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var emailError by remember { mutableStateOf<String?>(null) }
    var phoneError by remember { mutableStateOf<String?>(null) }
    var passwordError by remember { mutableStateOf<String?>(null) }
    var passwordVisibility by remember { mutableStateOf(false) }

    val uiState by viewModel.uiState.collectAsState()
    val context = LocalContext.current

    LaunchedEffect(uiState) {
        when (uiState) {
            is AuthUiState.Success -> {
                viewModel.resetState()
                onNavigateToHome()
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
                .verticalScroll(rememberScrollState()),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
        Spacer(modifier = Modifier.height(spacing.Space24))

        Spacer(modifier = Modifier.height(spacing.Space32))

        // Premium Squircle Brand Logo
        Box(
            modifier = Modifier
                .size(72.dp)
                .background(MaterialTheme.colorScheme.surface, RoundedCornerShape(radius.Large))
                .border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(radius.Large)),
            contentAlignment = Alignment.Center
        ) {
            Image(
                painter = painterResource(id = R.drawable.safe_roam_logo),
                contentDescription = "SafeRoam Logo",
                modifier = Modifier.size(44.dp)
            )
        }

        Spacer(modifier = Modifier.height(spacing.Space24))

        // Welcome Typography
        Text(
            text = "Welcome back",
            style = MaterialTheme.typography.headlineLarge.copy(
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onBackground
            ),
            textAlign = TextAlign.Center
        )

        Spacer(modifier = Modifier.height(spacing.Space32))

        // Segmented Control (Email/Phone)
        SegmentedControl(
            items = listOf("Email", "Phone"),
            selectedIndex = if (isEmailLogin) 0 else 1,
            onItemSelected = { isEmailLogin = it == 0 },
            modifier = Modifier.padding(horizontal = spacing.Space24)
        )

        Spacer(modifier = Modifier.height(spacing.Space24))

        // Form inputs
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = spacing.Space24),
            verticalArrangement = Arrangement.spacedBy(spacing.Space16)
        ) {
            if (isEmailLogin) {
                AppTextField(
                    value = email,
                    onValueChange = {
                        email = it
                        emailError = null
                    },
                    label = "EMAIL ADDRESS",
                    placeholder = "name@example.com",
                    error = emailError,
                    leadingIcon = {
                        Icon(
                            imageVector = Icons.Default.Email,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.5f),
                            modifier = Modifier.size(20.dp)
                        )
                    },
                    keyboardOptions = KeyboardOptions(
                        keyboardType = KeyboardType.Email,
                        imeAction = ImeAction.Next
                    )
                )
            } else {
                AppTextField(
                    value = phone,
                    onValueChange = {
                        phone = it
                        phoneError = null
                    },
                    label = "MOBILE NUMBER",
                    placeholder = "+1 (555) 000-0000",
                    error = phoneError,
                    leadingIcon = {
                        Icon(
                            imageVector = Icons.Default.Phone,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.5f),
                            modifier = Modifier.size(20.dp)
                        )
                    },
                    keyboardOptions = KeyboardOptions(
                        keyboardType = KeyboardType.Phone,
                        imeAction = ImeAction.Next
                    )
                )
            }

            AppTextField(
                value = password,
                onValueChange = {
                    password = it
                    passwordError = null
                },
                label = "PASSWORD",
                placeholder = "••••••••",
                error = passwordError,
                visualTransformation = if (passwordVisibility) VisualTransformation.None else PasswordVisualTransformation(),
                leadingIcon = {
                    Icon(
                        imageVector = Icons.Default.Lock,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.5f),
                        modifier = Modifier.size(20.dp)
                    )
                },
                trailingIcon = {
                    IconButton(onClick = { passwordVisibility = !passwordVisibility }) {
                        Icon(
                            imageVector = if (passwordVisibility) Icons.Default.VisibilityOff else Icons.Default.Visibility,
                            contentDescription = "Toggle password visibility",
                            tint = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.5f),
                            modifier = Modifier.size(20.dp)
                        )
                    }
                },
                keyboardOptions = KeyboardOptions(
                    keyboardType = KeyboardType.Password,
                    imeAction = ImeAction.Done
                )
            )
        }

        // Forgot Password link
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = spacing.Space24, vertical = spacing.Space8),
            horizontalArrangement = Arrangement.End
        ) {
            Text(
                text = "Forgot Password?",
                style = MaterialTheme.typography.bodyMedium.copy(
                    color = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.6f),
                    fontWeight = FontWeight.Medium
                ),
                modifier = Modifier
                    .clickable { onNavigateToForgotPassword() }
                    .padding(vertical = spacing.Space4)
            )
        }

        Spacer(modifier = Modifier.height(spacing.Space40))

        // CTA Primary Button
        AppButton(
            text = "Login",
            onClick = {
                var hasError = false
                val identifier = if (isEmailLogin) email.trim() else phone.trim()
                if (isEmailLogin) {
                    if (email.isBlank() || !email.contains("@")) {
                        emailError = "Please enter a valid email address"
                        hasError = true
                    }
                } else {
                    if (phone.isBlank() || phone.length < 8) {
                        phoneError = "Please enter a valid phone number"
                        hasError = true
                    }
                }
                if (password.length < 6) {
                    passwordError = "Password must be at least 6 characters"
                    hasError = true
                }

                if (!hasError) {
                    viewModel.login(identifier, password, onNavigateToHome)
                }
            },
            loading = uiState is AuthUiState.Loading,
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = spacing.Space24)
        )

        Spacer(modifier = Modifier.height(spacing.Space32))

        // OR Divider Row
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = spacing.Space24),
            verticalAlignment = Alignment.CenterVertically
        ) {
            HorizontalDivider(
                color = MaterialTheme.colorScheme.outline,
                modifier = Modifier.weight(1f)
            )
            Box(
                modifier = Modifier
                    .padding(horizontal = spacing.Space12)
                    .background(MaterialTheme.colorScheme.surface, RoundedCornerShape(radius.Medium))
                    .border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(radius.Medium))
                    .padding(horizontal = spacing.Space8, vertical = spacing.Space4),
                contentAlignment = Alignment.Center
            ) {
                Text(
                    text = "OR",
                    style = MaterialTheme.typography.labelMedium.copy(
                        color = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.5f),
                        fontWeight = FontWeight.Bold
                    )
                )
            }
            HorizontalDivider(
                color = MaterialTheme.colorScheme.outline,
                modifier = Modifier.weight(1f)
            )
        }

        Spacer(modifier = Modifier.height(spacing.Space32))

        // Register Footer
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.padding(bottom = spacing.Space24)
        ) {
            Text(
                text = "Don't have an account?",
                style = MaterialTheme.typography.bodyMedium.copy(
                    color = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.6f)
                )
            )
            Spacer(modifier = Modifier.width(spacing.Space8))
            Text(
                text = "Register",
                color = SafeRed,
                style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Bold),
                modifier = Modifier
                    .clickable { onNavigateToRegister() }
                    .padding(vertical = spacing.Space4)
            )
        }
    }
}
}

@Composable
private fun SegmentedControl(
    items: List<String>,
    selectedIndex: Int,
    onItemSelected: (Int) -> Unit,
    modifier: Modifier = Modifier
) {
    val spacing = LocalAppSpacing.current
    val radius = LocalAppRadius.current
    
    Row(
        modifier = modifier
            .fillMaxWidth()
            .height(48.dp)
            .background(MaterialTheme.colorScheme.surface, RoundedCornerShape(radius.XL))
            .border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(radius.XL))
            .padding(spacing.Space4),
        verticalAlignment = Alignment.CenterVertically
    ) {
        items.forEachIndexed { index, title ->
            val isSelected = selectedIndex == index
            val backgroundColor by animateColorAsState(
                targetValue = if (isSelected) MaterialTheme.colorScheme.surfaceVariant else Color.Transparent,
                label = "bg"
            )
            val textColor by animateColorAsState(
                targetValue = if (isSelected) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface.copy(alpha = 0.6f),
                label = "text"
            )

            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .clip(RoundedCornerShape(radius.Large))
                    .background(backgroundColor)
                    .clickable { onItemSelected(index) },
                contentAlignment = Alignment.Center
            ) {
                Text(
                    text = title,
                    color = textColor,
                    style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold)
                )
            }
        }
    }
}

