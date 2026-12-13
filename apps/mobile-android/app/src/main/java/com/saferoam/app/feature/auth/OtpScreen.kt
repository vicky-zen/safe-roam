package com.saferoam.app.feature.auth

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.core.ui.*
import com.saferoam.app.theme.*
import kotlinx.coroutines.delay

import androidx.compose.foundation.Image
import androidx.compose.ui.res.painterResource
import com.saferoam.app.R

@Composable
fun OtpScreen(
    viewModel: AuthViewModel,
    phone: String,
    onNavigateToLogin: () -> Unit
) {
    var otpText by remember { mutableStateOf("") }
    var otpError by remember { mutableStateOf<String?>(null) }
    var countdownSeconds by remember { mutableStateOf(60) }
    var isTimerRunning by remember { mutableStateOf(true) }

    val uiState by viewModel.uiState.collectAsState()
    val context = LocalContext.current

    LaunchedEffect(uiState) {
        when (uiState) {
            is AuthUiState.Success -> {
                viewModel.resetState()
                Toast.makeText(context, "Verification complete! Please log in.", Toast.LENGTH_LONG).show()
                onNavigateToLogin()
            }
            is AuthUiState.Error -> {
                Toast.makeText(context, (uiState as AuthUiState.Error).error, Toast.LENGTH_LONG).show()
                viewModel.resetState()
            }
            else -> {}
        }
    }

    LaunchedEffect(isTimerRunning, countdownSeconds) {
        if (isTimerRunning && countdownSeconds > 0) {
            delay(1000)
            countdownSeconds -= 1
        } else if (countdownSeconds == 0) {
            isTimerRunning = false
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

        // Header Labels
        Text(
            text = "Verify Mobile",
            style = MaterialTheme.typography.headlineLarge.copy(
                fontWeight = FontWeight.Bold,
                color = Color.White,
                fontSize = 24.sp
            ),
            textAlign = TextAlign.Center
        )

        Spacer(modifier = Modifier.height(48.dp))

        // OTP inputs (6 digits)
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            OTPInput(
                otpText = otpText,
                onOtpTextChange = {
                    otpText = it
                    otpError = null
                },
                onCompleted = { code ->
                    otpError = null
                    viewModel.verifyOtp(phone, code, onNavigateToLogin)
                }
            )
            if (otpError != null) {
                Spacer(modifier = Modifier.height(8.dp))
                Text(
                    text = otpError!!,
                    style = MaterialTheme.typography.bodySmall.copy(color = SafeRed, fontWeight = FontWeight.Medium),
                    textAlign = TextAlign.Center
                )
            }
        }

        Spacer(modifier = Modifier.height(40.dp))

        // Pill CTA Button
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = spacing.Space24)
        ) {
            AppButton(
                text = "Verify Code",
                onClick = {
                    if (otpText.length == 6) {
                        otpError = null
                        viewModel.verifyOtp(phone, otpText, onNavigateToLogin)
                    } else {
                        otpError = "Please enter all 6 digits of your verification code"
                    }
                },
                loading = uiState is AuthUiState.Loading,
                modifier = Modifier.fillMaxWidth()
            )
        }

        Spacer(modifier = Modifier.height(32.dp))

        // Footer Resend timer
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center,
            modifier = Modifier.fillMaxWidth()
        ) {
            if (isTimerRunning) {
                Text(
                    text = "Resend code in ",
                    style = MaterialTheme.typography.bodyMedium.copy(color = TextMuted)
                )
                Text(
                    text = "00:${countdownSeconds.toString().padStart(2, '0')}",
                    style = MaterialTheme.typography.bodyMedium.copy(
                        color = SafeRed,
                        fontWeight = FontWeight.Bold
                    )
                )
            } else {
                Text(
                    text = "Didn't receive code?",
                    style = MaterialTheme.typography.bodyMedium.copy(color = TextMuted)
                )
                Spacer(modifier = Modifier.width(6.dp))
                Text(
                    text = "Resend OTP",
                    color = SafeRed,
                    fontWeight = FontWeight.Bold,
                    fontSize = 13.sp,
                    modifier = Modifier
                        .clickable {
                            viewModel.resendOtp(phone)
                            countdownSeconds = 60
                            isTimerRunning = true
                        }
                        .padding(vertical = 4.dp)
                )
            }
        }
        }
    }
}
