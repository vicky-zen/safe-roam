package com.saferoam.app.feature.profile

import android.content.Intent
import androidx.compose.foundation.Image
import android.net.Uri
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Code
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.theme.*
import androidx.compose.ui.res.painterResource
import com.saferoam.app.R
import com.saferoam.app.core.ui.AppLayout
import com.saferoam.app.core.ui.AppToolbar
import com.saferoam.app.core.ui.LocalAppSpacing
import com.saferoam.app.core.ui.LocalAppRadius

@Composable
fun AboutScreen(
    viewModel: ProfileViewModel,
    onNavigateToPrivacyPolicy: () -> Unit,
    onNavigateToTermsOfService: () -> Unit,
    onNavigateBack: () -> Unit
) {
    val context = LocalContext.current
    val appVersion by viewModel.appVersion.collectAsState()

    LaunchedEffect(Unit) {
        viewModel.loadAppVersion()
    }

    val spacing = LocalAppSpacing.current
    val radius = LocalAppRadius.current

    AppLayout(
        topBar = {
            AppToolbar(
                title = "About",
                onBackClick = onNavigateBack
            )
        }
    ) { paddingValues ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(paddingValues)
                .background(MaterialTheme.colorScheme.background)
                .verticalScroll(rememberScrollState()),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Spacer(modifier = Modifier.height(spacing.Space32))

            // Premium Squircle Brand Logo (100.dp)
            Box(
                modifier = Modifier
                    .size(100.dp)
                    .background(CardBg, RoundedCornerShape(radius.XL))
                    .border(1.dp, Border, RoundedCornerShape(radius.XL)),
                contentAlignment = Alignment.Center
            ) {
                Image(
                    painter = painterResource(id = R.drawable.safe_roam_logo),
                    contentDescription = "SafeRoam Logo",
                    modifier = Modifier.size(60.dp)
                )
            }

            Spacer(modifier = Modifier.height(spacing.Space20))

            // App details
            Text(
                text = "SafeRoam",
                style = MaterialTheme.typography.headlineLarge.copy(
                    fontWeight = FontWeight.Bold,
                    color = Color.White,
                    fontSize = 26.sp,
                    letterSpacing = 0.5.sp
                ),
                textAlign = TextAlign.Center
            )
            Spacer(modifier = Modifier.height(spacing.Space4))
            Text(
                text = "Your Quiet Luxury Guardian",
                style = MaterialTheme.typography.bodyLarge.copy(
                    color = TextMuted,
                    fontSize = 14.sp
                ),
                textAlign = TextAlign.Center
            )
            Spacer(modifier = Modifier.height(spacing.Space8))
            Text(
                text = if (appVersion != null) "VERSION $appVersion" else "VERSION —",
                style = MaterialTheme.typography.labelLarge.copy(
                    color = SafeRed,
                    letterSpacing = 1.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontSize = 11.sp
                ),
                textAlign = TextAlign.Center
            )

            Spacer(modifier = Modifier.height(spacing.Space40))

            // Highly rounded Quote Card
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = spacing.Space24)
                    .border(1.dp, Border, RoundedCornerShape(radius.XL)),
                colors = CardDefaults.cardColors(containerColor = CardBg),
                shape = RoundedCornerShape(radius.XL)
            ) {
                Column(
                    modifier = Modifier.padding(spacing.Space24),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Text(
                        text = "“",
                        style = MaterialTheme.typography.displayLarge.copy(
                            fontWeight = FontWeight.ExtraBold,
                            color = SafeRed.copy(alpha = 0.6f),
                            fontSize = 48.sp,
                            lineHeight = 24.sp
                        ),
                        textAlign = TextAlign.Center
                    )
                    Spacer(modifier = Modifier.height(spacing.Space8))
                    Text(
                        text = "To provide a calming, unobtrusive layer of security that empowers your journey without demanding your attention.",
                        style = MaterialTheme.typography.bodyLarge.copy(
                            color = Color.White.copy(alpha = 0.9f),
                            lineHeight = 22.sp,
                            fontSize = 14.5.sp
                        ),
                        textAlign = TextAlign.Center
                    )
                }
            }

            Spacer(modifier = Modifier.height(spacing.Space20))

            // Open Source Card
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = spacing.Space24)
                    .border(1.dp, Border, RoundedCornerShape(radius.XL)),
                colors = CardDefaults.cardColors(containerColor = CardBg),
                shape = RoundedCornerShape(radius.XL)
            ) {
                Column(
                    modifier = Modifier.padding(spacing.Space24),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(spacing.Space8),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(
                            imageVector = Icons.Default.Code,
                            contentDescription = null,
                            tint = SafeRed,
                            modifier = Modifier.size(20.dp)
                        )
                        Text(
                            text = "Open Source",
                            style = MaterialTheme.typography.titleMedium.copy(
                                fontWeight = FontWeight.Bold,
                                color = Color.White
                            )
                        )
                    }
                    Spacer(modifier = Modifier.height(spacing.Space12))
                    Text(
                        text = "SafeRoam is built transparently for the community.",
                        style = MaterialTheme.typography.bodyMedium.copy(color = TextMuted),
                        modifier = Modifier.align(Alignment.Start)
                    )
                    Spacer(modifier = Modifier.height(spacing.Space20))

                    // Star Button
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(44.dp)
                            .border(1.dp, Color.White.copy(alpha = 0.3f), RoundedCornerShape(22.dp))
                            .clip(RoundedCornerShape(22.dp))
                            .clickable {
                                try {
                                    val intent = Intent(Intent.ACTION_VIEW, Uri.parse("https://github.com/vicky-zen/safe-roam"))
                                    context.startActivity(intent)
                                } catch (e: Exception) {
                                    Toast.makeText(context, "Could not open GitHub link", Toast.LENGTH_SHORT).show()
                                }
                            },
                        contentAlignment = Alignment.Center
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(spacing.Space8)
                        ) {
                            Icon(
                                imageVector = Icons.Default.Star,
                                contentDescription = null,
                                tint = Color.White,
                                modifier = Modifier.size(16.dp)
                            )
                            Text(
                                text = "Star on GitHub",
                                color = Color.White,
                                fontWeight = FontWeight.Bold,
                                fontSize = 13.sp
                            )
                        }
                    }

                    Spacer(modifier = Modifier.height(spacing.Space16))
                    Text(
                        text = "Report a security issue",
                        style = MaterialTheme.typography.bodySmall.copy(
                            color = TextMuted,
                            fontWeight = FontWeight.Medium
                        ),
                        modifier = Modifier
                            .clickable {
                                Toast.makeText(context, "Please contact support@saferoam.app to report vulnerabilities.", Toast.LENGTH_LONG).show()
                            }
                            .padding(vertical = spacing.Space4)
                    )
                }
            }

            Spacer(modifier = Modifier.height(spacing.Space32))

            // Legal Section
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = spacing.Space24)
            ) {
                Text(
                    text = "LEGAL",
                    style = MaterialTheme.typography.labelLarge.copy(
                        color = TextPrimary.copy(alpha = 0.5f),
                        fontSize = 11.sp,
                        letterSpacing = 1.sp
                    ),
                    modifier = Modifier.padding(bottom = spacing.Space8)
                )

                LegalRow(title = "Privacy Policy", onClick = onNavigateToPrivacyPolicy)
                HorizontalDivider(color = Border)
                LegalRow(title = "Terms of Service", onClick = onNavigateToTermsOfService)
                HorizontalDivider(color = Border)
                LegalRow(title = "Open Source Licenses") {
                    Toast.makeText(context, "Libraries: Jetpack Compose, Retrofit, Hilt, Room, Google Maps.", Toast.LENGTH_LONG).show()
                }
            }

            Spacer(modifier = Modifier.height(spacing.Space24))

            // Footer lines
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = spacing.Space32),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(spacing.Space4)
            ) {
                Text(
                    text = "Map data © OpenStreetMap contributors.",
                    style = MaterialTheme.typography.bodySmall.copy(color = TextMuted, fontSize = 11.sp),
                    textAlign = TextAlign.Center
                )
                Text(
                    text = "Icons provided by Material Symbols.",
                    style = MaterialTheme.typography.bodySmall.copy(color = TextMuted, fontSize = 11.sp),
                    textAlign = TextAlign.Center
                )
                Text(
                    text = "Designed with care.",
                    style = MaterialTheme.typography.bodySmall.copy(color = TextMuted, fontSize = 11.sp),
                    textAlign = TextAlign.Center
                )
            }

        }
    }
}

@Composable
private fun LegalRow(
    title: String,
    onClick: () -> Unit
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable { onClick() }
            .padding(vertical = 16.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(
            text = title,
            color = Color.White,
            fontWeight = FontWeight.Medium,
            fontSize = 14.5.sp
        )
        Icon(
            imageVector = Icons.AutoMirrored.Filled.KeyboardArrowRight,
            contentDescription = null,
            tint = TextPrimary.copy(alpha = 0.4f),
            modifier = Modifier.size(20.dp)
        )
    }
}
