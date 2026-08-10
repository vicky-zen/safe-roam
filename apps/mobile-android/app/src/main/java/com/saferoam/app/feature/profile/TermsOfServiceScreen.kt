package com.saferoam.app.feature.profile

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.core.ui.AppLayout
import com.saferoam.app.core.ui.AppToolbar
import com.saferoam.app.core.ui.LocalAppSpacing
import com.saferoam.app.core.ui.LocalAppRadius
import com.saferoam.app.theme.*

@Composable
fun TermsOfServiceScreen(
    onNavigateBack: () -> Unit
) {
    val spacing = LocalAppSpacing.current
    val radius = LocalAppRadius.current

    AppLayout(
        topBar = {
            AppToolbar(
                title = "Terms of Service",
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
                .verticalScroll(rememberScrollState())
        ) {
            Spacer(modifier = Modifier.height(spacing.Space24))

            Text(
                text = "Effective Date: June 2026",
                color = SafeRed,
                fontWeight = FontWeight.Bold,
                fontSize = 12.sp,
                letterSpacing = 1.sp
            )

            Spacer(modifier = Modifier.height(spacing.Space16))

            Text(
                text = "1. Acceptance of Terms",
                style = MaterialTheme.typography.titleMedium.copy(color = TextPrimary, fontWeight = FontWeight.Bold)
            )
            Spacer(modifier = Modifier.height(spacing.Space8))
            Text(
                text = "By accessing or using SafeRoam, you agree to comply with and be bound by these Terms of Service. If you do not agree, please do not use the application.",
                style = MaterialTheme.typography.bodyMedium.copy(color = TextMuted, lineHeight = 20.sp)
            )

            Spacer(modifier = Modifier.height(spacing.Space20))

            Text(
                text = "2. Safety Services and Limitations",
                style = MaterialTheme.typography.titleMedium.copy(color = TextPrimary, fontWeight = FontWeight.Bold)
            )
            Spacer(modifier = Modifier.height(spacing.Space8))
            Text(
                text = "SafeRoam is an assistive personal safety utility designed to facilitate passive monitoring and communication with your trusted contacts. While we aim to deliver real-time notifications and telemetry, SafeRoam does not guarantee emergency response services and is not a substitute for professional law enforcement or dispatch services.",
                style = MaterialTheme.typography.bodyMedium.copy(color = TextMuted, lineHeight = 20.sp)
            )

            Spacer(modifier = Modifier.height(spacing.Space20))

            Text(
                text = "3. User Conduct and Responsibilities",
                style = MaterialTheme.typography.titleMedium.copy(color = TextPrimary, fontWeight = FontWeight.Bold)
            )
            Spacer(modifier = Modifier.height(spacing.Space8))
            Text(
                text = "You represent and warrant that the information you provide, including phone numbers of trusted contacts, is accurate and that you have obtained authorization from your contacts to receive distress signals and location links. Abuse of emergency features, fake reporting, or unauthorized tracking is strictly prohibited.",
                style = MaterialTheme.typography.bodyMedium.copy(color = TextMuted, lineHeight = 20.sp)
            )

            Spacer(modifier = Modifier.height(spacing.Space20))

            Text(
                text = "4. Disclaimers and Liability Limits",
                style = MaterialTheme.typography.titleMedium.copy(color = TextPrimary, fontWeight = FontWeight.Bold)
            )
            Spacer(modifier = Modifier.height(spacing.Space8))
            Text(
                text = "The application and services are provided 'as is' without warranties of any kind. Under no circumstances shall SafeRoam or its contributors be liable for any damages, personal injuries, or losses arising from app interruptions, network offline periods, device compatibility issues, or Twilio SMS gateway failures.",
                style = MaterialTheme.typography.bodyMedium.copy(color = TextMuted, lineHeight = 20.sp)
            )

        }
    }
}
