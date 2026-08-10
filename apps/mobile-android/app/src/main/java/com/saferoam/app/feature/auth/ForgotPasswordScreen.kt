package com.saferoam.app.feature.auth

import android.widget.Toast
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
import androidx.compose.material.icons.filled.Email
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.core.ui.*
import com.saferoam.app.theme.*

import androidx.compose.foundation.Image
import androidx.compose.ui.res.painterResource
import com.saferoam.app.R

@Composable
fun ForgotPasswordScreen(
    viewModel: AuthViewModel,
    onNavigateToLogin: () -> Unit
) {
    var email by remember { mutableStateOf("") }
    var emailError by remember { mutableStateOf<String?>(null) }

    val uiState by viewModel.uiState.collectAsState()
    val context = LocalContext.current

    LaunchedEffect(uiState) {
        when (uiState) {
            is AuthUiState.Success -> {
                viewModel.resetState()
                Toast.makeText(context, "Instructions sent if account exists.", Toast.LENGTH_LONG).show()
                onNavigateToLogin()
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
        Spacer(modifier = Modifier.height(24.dp))

        // Premium Squircle Brand Logo
        Box(
            modifier = Modifier
                .size(72.dp)
                .background(CardBg, RoundedCornerShape(16.dp))
                .border(1.dp, Border, RoundedCornerShape(16.dp)),
            contentAlignment = Alignment.Center
        ) {
            Image(
                painter = painterResource(id = R.drawable.safe_roam_logo),
                contentDescription = "SafeRoam Logo",
                modifier = Modifier.size(44.dp)
            )
        }

        Spacer(modifier = Modifier.height(24.dp))

        // Heading Labels
        Text(
            text = "Recover Password",
            style = MaterialTheme.typography.headlineLarge.copy(
                fontWeight = FontWeight.Bold,
                color = Color.White,
                fontSize = 24.sp
            ),
            textAlign = TextAlign.Center
        )

        Spacer(modifier = Modifier.height(48.dp))

        // Input Form field
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = spacing.Space24)
        ) {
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
                    imeAction = ImeAction.Done
                )
            )
        }

        Spacer(modifier = Modifier.height(32.dp))

        // Pill CTA Button
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = spacing.Space24)
        ) {
            AppButton(
                text = "Send Instructions",
                onClick = {
                    if (email.isBlank() || !email.contains("@")) {
                        emailError = "Please enter a valid email address"
                    } else {
                        viewModel.forgotPassword(email.trim(), onNavigateToLogin)
                    }
                },
                loading = uiState is AuthUiState.Loading,
                modifier = Modifier.fillMaxWidth()
            )
        }

        Spacer(modifier = Modifier.height(32.dp))

        // Back to Login Footer
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.padding(bottom = 24.dp)
        ) {
            Text(
                text = "Remembered password?",
                style = MaterialTheme.typography.bodyMedium.copy(color = TextMuted)
            )
            Spacer(modifier = Modifier.width(6.dp))
            Text(
                text = "Login",
                color = SafeRed,
                fontWeight = FontWeight.Bold,
                fontSize = 13.sp,
                modifier = Modifier
                    .clickable { onNavigateToLogin() }
                    .padding(vertical = 4.dp)
            )
        }
        }
    }
}
