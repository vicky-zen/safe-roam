package com.saferoam.app.feature.profile

import android.widget.Toast
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.ExpandLess
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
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
fun HelpSupportScreen(
    onNavigateBack: () -> Unit
) {
    val context = LocalContext.current
    val faqs = listOf(
        "How does passive monitoring work?" to "Once you start a journey, SafeRoam runs in the background and sends secure location pings to our servers. If our Spring Boot anomaly detection engine detects a route deviation, unexpected stop, or silent loss of signal, we automatically initiate the escalation alert waterfall to your contacts.",
        "What is the Coercion Duress feature?" to "If you are forced by an attacker to unlock your phone and prove that the app is inactive, type your pre-configured duress password during login. SafeRoam will log in normally, looking completely quiet, while silently sending an FCM notification with your coordinates to all contacts.",
        "Will this drain my battery?" to "SafeRoam is designed for efficiency. If your battery level drops to low thresholds, we automatically throttle the background location ping frequency (e.g. from 30s to 90s) to conserve power while sending battery state warnings to your priority contacts.",
        "How are emergency contacts notified?" to "Alert notifications are pushed using a multi-channel pipeline including FCM Push, Twilio SMS fallback, and email alerts. If Level 1 contacts do not acknowledge the warning within 4 minutes, the system autonomously escalates up the prioritised ranks."
    )

    val spacing = LocalAppSpacing.current
    val radius = LocalAppRadius.current

    AppLayout(
        topBar = {
            AppToolbar(
                title = "Help & Support",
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

            // Direct support card
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, Border, RoundedCornerShape(radius.Medium)),
                colors = CardDefaults.cardColors(containerColor = CardBg),
                shape = RoundedCornerShape(radius.Medium)
            ) {
                Column(modifier = Modifier.padding(spacing.Space16)) {
                    Text(
                        text = "Emergency helpline support",
                        style = MaterialTheme.typography.titleMedium.copy(
                            fontWeight = FontWeight.Bold,
                            color = Color.White
                        )
                    )
                    Spacer(modifier = Modifier.height(spacing.Space8))
                    Text(
                        text = "Need help with SafeRoam or have technical feedback? Contact the support team directly. For an emergency, use the 112 dial action.",
                        style = MaterialTheme.typography.bodySmall.copy(color = TextMuted)
                    )
                    Spacer(modifier = Modifier.height(spacing.Space16))
                    Button(
                        onClick = { Toast.makeText(context, "Simulating Emergency Call Dispatch...", Toast.LENGTH_LONG).show() },
                        colors = ButtonDefaults.buttonColors(containerColor = SafeRed),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(imageVector = Icons.Default.Call, contentDescription = null, tint = TextPrimary)
                        Spacer(modifier = Modifier.width(spacing.Space8))
                        Text("SIMULATE EMERGENCY DISPATCH", color = TextPrimary, fontWeight = FontWeight.Bold)
                    }
                }
            }

            Spacer(modifier = Modifier.height(spacing.Space32))

            Text(
                text = "FREQUENTLY ASKED QUESTIONS",
                style = MaterialTheme.typography.labelLarge.copy(color = TextPrimary.copy(alpha = 0.5f)),
                modifier = Modifier.align(Alignment.Start).padding(bottom = spacing.Space12)
            )

            // Expandable FAQ list
            faqs.forEach { (question, answer) ->
                var expanded by remember { mutableStateOf(false) }
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(bottom = spacing.Space12)
                        .background(CardBg, RoundedCornerShape(radius.Medium))
                        .border(1.dp, Border, RoundedCornerShape(radius.Medium))
                        .clickable { expanded = !expanded }
                        .padding(spacing.Space16)
                ) {
                    Column {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = question,
                                style = MaterialTheme.typography.titleMedium.copy(
                                    fontWeight = FontWeight.Bold,
                                    color = Color.White
                                ),
                                modifier = Modifier.weight(1f)
                            )
                            Icon(
                                imageVector = if (expanded) Icons.Default.ExpandLess else Icons.Default.ExpandMore,
                                contentDescription = null,
                                tint = SafeRed
                            )
                        }
                        AnimatedVisibility(visible = expanded) {
                            Column {
                                Spacer(modifier = Modifier.height(spacing.Space12))
                                Text(
                                    text = answer,
                                    style = MaterialTheme.typography.bodyMedium.copy(color = TextMuted, lineHeight = 20.sp)
                                )
                            }
                        }
                    }
                }
            }

        }
    }
}
