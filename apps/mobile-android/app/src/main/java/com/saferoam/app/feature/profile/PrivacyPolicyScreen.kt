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
fun PrivacyPolicyScreen(
    onNavigateBack: () -> Unit
) {
    val spacing = LocalAppSpacing.current
    val radius = LocalAppRadius.current

    AppLayout(
        topBar = {
            AppToolbar(
                title = "Privacy Policy",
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
                text = "Last Updated: June 2026",
                color = SafeRed,
                fontWeight = FontWeight.Bold,
                fontSize = 12.sp,
                letterSpacing = 1.sp
            )

            Spacer(modifier = Modifier.height(spacing.Space16))

            Text(
                text = "1. Information We Collect",
                style = MaterialTheme.typography.titleMedium.copy(color = TextPrimary, fontWeight = FontWeight.Bold)
            )
            Spacer(modifier = Modifier.height(spacing.Space8))
            Text(
                text = "SafeRoam collects precise location data to enable real-time route monitoring, check-in tracking, and SOS signaling. This information is only collected when you explicitly start an active journey or trigger an emergency alert. We do not track your location in the background when no journey is running.",
                style = MaterialTheme.typography.bodyMedium.copy(color = TextMuted, lineHeight = 20.sp)
            )

            Spacer(modifier = Modifier.height(spacing.Space20))

            Text(
                text = "2. How We Use Your Data",
                style = MaterialTheme.typography.titleMedium.copy(color = TextPrimary, fontWeight = FontWeight.Bold)
            )
            Spacer(modifier = Modifier.height(spacing.Space8))
            Text(
                text = "Your location data and evidence recordings are used solely to notify your pre-selected trusted contacts during emergency situations. Anonymized reports of safe zones and safety hazards may be processed to update the community heatmap and provide safer navigation recommendations to other users.",
                style = MaterialTheme.typography.bodyMedium.copy(color = TextMuted, lineHeight = 20.sp)
            )

            Spacer(modifier = Modifier.height(spacing.Space20))

            Text(
                text = "3. Data Sharing and Protection",
                style = MaterialTheme.typography.titleMedium.copy(color = TextPrimary, fontWeight = FontWeight.Bold)
            )
            Spacer(modifier = Modifier.height(spacing.Space8))
            Text(
                text = "We do not sell, rent, or trade your personal data to third parties. Evidence logs, audio capture files, and location histories are encrypted in transit and at rest. You have complete control to purge your history logs from our servers at any time via the security and privacy settings screen.",
                style = MaterialTheme.typography.bodyMedium.copy(color = TextMuted, lineHeight = 20.sp)
            )

            Spacer(modifier = Modifier.height(spacing.Space20))

            Text(
                text = "4. Permissions and Controls",
                style = MaterialTheme.typography.titleMedium.copy(color = TextPrimary, fontWeight = FontWeight.Bold)
            )
            Spacer(modifier = Modifier.height(spacing.Space8))
            Text(
                text = "The application requires access to system features such as location, microphone, and contacts to perform its core functions. You can manage or revoke these permissions individually at any time through the App Permissions configuration screen.",
                style = MaterialTheme.typography.bodyMedium.copy(color = TextMuted, lineHeight = 20.sp)
            )

        }
    }
}
