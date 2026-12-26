package com.saferoam.app.feature.journey

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import androidx.compose.animation.core.*
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.MyLocation
import androidx.compose.material.icons.filled.NotificationsActive
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material.icons.filled.Shield
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.google.android.gms.location.LocationServices
import com.saferoam.app.core.ui.EmergencyButton
import com.saferoam.app.core.ui.LocalAppRadius
import com.saferoam.app.core.ui.LocalAppSpacing
import com.saferoam.app.theme.*
import kotlinx.coroutines.delay
import kotlinx.coroutines.tasks.await
import timber.log.Timber
import java.util.Locale

@Composable
fun SosDashboardScreen(
    viewModel: JourneyViewModel,
    sessionId: String?,
    onNavigateBack: () -> Unit
) {
    var activeSessionId by remember { mutableStateOf(sessionId) }
    var isInitializingSession by remember { mutableStateOf(sessionId == null) }
    var initializationError by remember { mutableStateOf<String?>(null) }
    var countdown by remember { mutableStateOf(3) }
    var isSosActive by remember { mutableStateOf(false) }
    var sosDispatched by remember { mutableStateOf(false) }
    val sendSosNow: (String) -> Unit = { id ->
        if (!sosDispatched) {
            sosDispatched = true
            isSosActive = true
            viewModel.triggerSos(id)
        }
    }
    val currentSession by viewModel.currentSessionDetails.collectAsState()
    val context = LocalContext.current
    val spacing = LocalAppSpacing.current
    val radius = LocalAppRadius.current

    LaunchedEffect(Unit) {
        activeSessionId?.let {
            viewModel.loadJourneyDetails(it)
            isInitializingSession = false
            return@LaunchedEffect
        }
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            initializationError = "Precise location permission is required to start an SOS outside an active journey."
            isInitializingSession = false
            return@LaunchedEffect
        }
        val location = runCatching {
            LocationServices.getFusedLocationProviderClient(context).lastLocation.await()
        }.getOrNull()
        if (location == null) {
            initializationError = "Current device location could not be obtained. Turn on GPS and retry, or dial 112."
            isInitializingSession = false
            return@LaunchedEffect
        }
        viewModel.startJourney(
            originLat = location.latitude,
            originLng = location.longitude,
            originAddress = "Current SOS location",
            destLat = location.latitude,
            destLng = location.longitude,
            destAddress = "Current SOS location",
            transportMode = "walk",
            onStarted = { newId ->
                activeSessionId = newId
                viewModel.loadJourneyDetails(newId)
                isInitializingSession = false
            }
        )
    }

    val lat = currentSession?.route?.originLat
    val lng = currentSession?.route?.originLng
    val coordinates = if (lat != null && lng != null) {
        String.format(Locale.US, "%.5f, %.5f", lat, lng)
    } else {
        "Awaiting GPS fix"
    }

    // Deadline-based 3-second countdown timer (immune to throttled delays)
    LaunchedEffect(key1 = isSosActive, key2 = activeSessionId) {
        val currentId = activeSessionId
        if (currentId != null && !isSosActive && !sosDispatched) {
            val deadlineMs = System.currentTimeMillis() + 3_000L
            while (!isSosActive && !sosDispatched) {
                val remainingMs = deadlineMs - System.currentTimeMillis()
                if (remainingMs <= 0L) {
                    countdown = 0
                    sendSosNow(currentId)
                    break
                }
                countdown = kotlin.math.ceil(remainingMs / 1000.0).toInt().coerceAtLeast(1)
                delay(100L)
            }
        }
    }

    // Siren Sound & Haptics play when SOS goes active
    DisposableEffect(isSosActive) {
        if (isSosActive) {
            val ringtoneUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
                ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
            val ringtone = RingtoneManager.getRingtone(context, ringtoneUri)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                ringtone.isLooping = true
            }
            try {
                ringtone.play()
            } catch (e: Exception) {
                Timber.e(e, "Failed to play emergency ringtone")
            }

            val vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val vibratorManager = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager
                vibratorManager.defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                context.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
            }

            val pattern = longArrayOf(0, 1000, 500)
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0))
                } else {
                    @Suppress("DEPRECATION")
                    vibrator.vibrate(pattern, 0)
                }
            } catch (e: Exception) {
                Timber.e(e, "Failed to start vibration")
            }

            onDispose {
                try {
                    if (ringtone.isPlaying) {
                        ringtone.stop()
                    }
                } catch (e: Exception) {
                    Timber.w("Ringtone stop error: ${e.message}")
                }
                try {
                    vibrator.cancel()
                } catch (e: Exception) {
                    Timber.w("Vibrator cancel error: ${e.message}")
                }
            }
        } else {
            onDispose {}
        }
    }

    // Emergency Concentric Ring Pulse (respects Android reduced-motion setting)
    val animatorsEnabled = remember {
        runCatching { android.animation.ValueAnimator.areAnimatorsEnabled() }.getOrDefault(true)
    }
    val pulseAlpha = if (animatorsEnabled) {
        val infiniteTransition = rememberInfiniteTransition(label = "sos_pulse")
        val animated by infiniteTransition.animateFloat(
            initialValue = 0.22f,
            targetValue = 0.55f,
            animationSpec = infiniteRepeatable(
                animation = tween(900, easing = FastOutSlowInEasing),
                repeatMode = RepeatMode.Reverse
            ),
            label = "pulse_alpha"
        )
        animated
    } else {
        0.45f
    }

    // Shared neutral near-black (#0A0A0B) to crimson emergency canvas
    val emergencyBg = if (isSosActive) {
        Brush.verticalGradient(
            colors = listOf(
                SafeRed.copy(alpha = 0.24f),
                SafeRed.copy(alpha = 0.10f),
                Background
            )
        )
    } else {
        Brush.verticalGradient(
            colors = listOf(
                SafeRed.copy(alpha = 0.12f),
                Background
            )
        )
    }

    val emergencyCardBg = CardBg
    val emergencyBorder = SafeRed.copy(alpha = 0.28f)

    if (initializationError != null) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(emergencyBg)
                .systemBarsPadding(),
            contentAlignment = Alignment.Center
        ) {
            Column(
                modifier = Modifier.padding(spacing.Space24),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(spacing.Space16)
            ) {
                Box(
                    modifier = Modifier
                        .size(64.dp)
                        .clip(CircleShape)
                        .background(SafeRed.copy(alpha = 0.16f))
                        .border(1.dp, SafeRed.copy(alpha = 0.4f), CircleShape),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = Icons.Default.Shield,
                        contentDescription = null,
                        tint = SafeRed,
                        modifier = Modifier.size(30.dp)
                    )
                }

                Text(
                    text = "Unable to start SOS session",
                    style = MaterialTheme.typography.titleLarge.copy(
                        color = TextPrimary,
                        fontWeight = FontWeight.Bold
                    ),
                    textAlign = TextAlign.Center
                )

                Text(
                    text = initializationError!!,
                    style = MaterialTheme.typography.bodyMedium.copy(color = TextSecondary),
                    textAlign = TextAlign.Center
                )

                Spacer(modifier = Modifier.height(spacing.Space8))

                EmergencyButton(
                    text = "Call 112 emergency",
                    icon = Icons.Default.Phone,
                    onClick = { context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:112"))) },
                    modifier = Modifier.fillMaxWidth()
                )

                TextButton(onClick = onNavigateBack) {
                    Text("Go back", color = TextSecondary)
                }
            }
        }
    } else if (isInitializingSession || activeSessionId == null) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(emergencyBg)
                .systemBarsPadding(),
            contentAlignment = Alignment.Center
        ) {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(spacing.Space16)
            ) {
                CircularProgressIndicator(color = SafeRed, strokeWidth = 2.5.dp)
                Text(
                    text = "Initializing emergency session...",
                    style = MaterialTheme.typography.titleMedium.copy(color = TextPrimary)
                )
            }
        }
    } else {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(emergencyBg)
                .systemBarsPadding()
        ) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = spacing.Space24, vertical = spacing.Space20)
                    .verticalScroll(rememberScrollState()),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.SpaceBetween
            ) {
                if (!isSosActive) {
                    // Countdown Phase UI
                    Column(
                        modifier = Modifier.weight(1f),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center
                    ) {
                        Text(
                            text = "Emergency SOS",
                            style = MaterialTheme.typography.labelLarge.copy(
                                fontWeight = FontWeight.SemiBold,
                                color = SafeRed
                            )
                        )
                        Spacer(modifier = Modifier.height(spacing.Space8))
                        Text(
                            text = "Alerting trusted circle and emergency relay in",
                            style = MaterialTheme.typography.bodyLarge.copy(color = TextPrimary),
                            textAlign = TextAlign.Center
                        )

                        Spacer(modifier = Modifier.height(spacing.Space40))

                        // Concentric Countdown Ring with Tabular Display Numeral
                        Box(
                            contentAlignment = Alignment.Center,
                            modifier = Modifier.size(204.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .background(SafeRed.copy(alpha = pulseAlpha * 0.35f), CircleShape)
                                    .border(1.5.dp, SafeRed.copy(alpha = pulseAlpha), CircleShape)
                            )
                            Box(
                                modifier = Modifier
                                    .size(152.dp)
                                    .background(emergencyCardBg, CircleShape)
                                    .border(1.5.dp, SafeRed.copy(alpha = 0.6f), CircleShape),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    text = countdown.toString(),
                                    style = MaterialTheme.typography.displayLarge.copy(
                                        fontWeight = FontWeight.Bold,
                                        color = TextPrimary,
                                        fontSize = 56.sp
                                    ),
                                    modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }
                                )
                            }
                        }

                        Spacer(modifier = Modifier.height(spacing.Space32))

                        Text(
                            text = "Tap Send SOS now to alert immediately, or cancel if triggered accidentally.",
                            style = MaterialTheme.typography.bodyMedium.copy(color = TextSecondary),
                            textAlign = TextAlign.Center,
                            modifier = Modifier.padding(horizontal = spacing.Space16)
                        )
                    }

                    Column(
                        modifier = Modifier.fillMaxWidth(),
                        verticalArrangement = Arrangement.spacedBy(spacing.Space12)
                    ) {
                        EmergencyButton(
                            text = "Send SOS now",
                            icon = Icons.Default.NotificationsActive,
                            onClick = {
                                activeSessionId?.let { sendSosNow(it) }
                            },
                            modifier = Modifier.fillMaxWidth()
                        )

                        EmergencyButton(
                            text = "Call 112 immediately",
                            icon = Icons.Default.Phone,
                            onClick = { context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:112"))) },
                            modifier = Modifier.fillMaxWidth()
                        )

                        OutlinedButton(
                            onClick = {
                                activeSessionId?.let { id ->
                                    viewModel.endJourney(id) {
                                        onNavigateBack()
                                    }
                                } ?: onNavigateBack()
                            },
                            modifier = Modifier
                                .fillMaxWidth()
                                .heightIn(min = 52.dp),
                            shape = RoundedCornerShape(radius.Medium),
                            border = BorderStroke(1.dp, Border),
                            colors = ButtonDefaults.outlinedButtonColors(
                                containerColor = CardBg,
                                contentColor = TextPrimary
                            )
                        ) {
                            Text("Cancel countdown", style = MaterialTheme.typography.titleMedium)
                        }
                    }
                } else {
                    // SOS Active Phase UI
                    Column(
                        modifier = Modifier.weight(1f),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center
                    ) {
                        Box(
                            contentAlignment = Alignment.Center,
                            modifier = Modifier.size(148.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .background(SafeRed.copy(alpha = pulseAlpha * 0.4f), CircleShape)
                                    .border(1.5.dp, SafeRed.copy(alpha = pulseAlpha), CircleShape)
                            )
                            Box(
                                modifier = Modifier
                                    .size(100.dp)
                                    .background(SafeRed, CircleShape),
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(
                                    imageVector = Icons.Default.NotificationsActive,
                                    contentDescription = null,
                                    tint = MaterialTheme.colorScheme.onError,
                                    modifier = Modifier.size(46.dp)
                                )
                            }
                        }

                        Spacer(modifier = Modifier.height(spacing.Space24))

                        Text(
                            text = "Emergency SOS active",
                            style = MaterialTheme.typography.headlineMedium.copy(
                                fontWeight = FontWeight.Bold,
                                color = TextPrimary
                            ),
                            textAlign = TextAlign.Center
                        )

                        Spacer(modifier = Modifier.height(spacing.Space12))

                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(spacing.Space8)
                        ) {
                            Icon(
                                imageVector = Icons.Default.Shield,
                                contentDescription = null,
                                tint = SafeRed,
                                modifier = Modifier.size(18.dp)
                            )
                            Text(
                                text = "Alerting priority contacts & dispatch",
                                style = MaterialTheme.typography.bodyLarge.copy(
                                    color = TextPrimary,
                                    fontWeight = FontWeight.Medium
                                )
                            )
                        }

                        Spacer(modifier = Modifier.height(spacing.Space8))

                        // Structured Tabular Coordinate Pill
                        Row(
                            modifier = Modifier
                                .background(emergencyCardBg, RoundedCornerShape(radius.Medium))
                                .border(1.dp, emergencyBorder, RoundedCornerShape(radius.Medium))
                                .padding(horizontal = spacing.Space12, vertical = spacing.Space8),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(spacing.Space8)
                        ) {
                            Icon(
                                imageVector = Icons.Default.MyLocation,
                                contentDescription = null,
                                tint = SafeRed,
                                modifier = Modifier.size(16.dp)
                            )
                            Text(
                                text = coordinates,
                                style = MaterialTheme.typography.bodySmall.copy(
                                    color = TextPrimary,
                                    fontFamily = SafeRoamMonoFamily
                                )
                            )
                        }

                        Spacer(modifier = Modifier.height(spacing.Space24))

                        // Dispatch Timeline Card
                        Card(
                            modifier = Modifier
                                .fillMaxWidth()
                                .border(1.dp, emergencyBorder, RoundedCornerShape(radius.Large)),
                            colors = CardDefaults.cardColors(containerColor = emergencyCardBg),
                            shape = RoundedCornerShape(radius.Large)
                        ) {
                            Column(
                                modifier = Modifier.padding(spacing.Space20),
                                verticalArrangement = Arrangement.spacedBy(spacing.Space12)
                            ) {
                                Text(
                                    text = "Dispatch timeline",
                                    style = MaterialTheme.typography.titleSmall.copy(
                                        color = TextSecondary,
                                        fontWeight = FontWeight.SemiBold
                                    )
                                )
                                TimelineLog(time = "Now", log = "Journey location submitted to alert pipeline")
                                TimelineLog(time = "Now", log = "Trusted contact alert delivery queued")
                                TimelineLog(time = "T-3s", log = "SOS countdown started")
                            }
                        }
                    }

                    Spacer(modifier = Modifier.height(spacing.Space20))

                    Column(
                        modifier = Modifier.fillMaxWidth(),
                        verticalArrangement = Arrangement.spacedBy(spacing.Space12)
                    ) {
                        EmergencyButton(
                            text = "Call 112 emergency",
                            icon = Icons.Default.Phone,
                            onClick = { context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:112"))) },
                            modifier = Modifier.fillMaxWidth()
                        )

                        OutlinedButton(
                            onClick = {
                                activeSessionId?.let { id ->
                                    viewModel.endJourney(id) {
                                        onNavigateBack()
                                    }
                                }
                            },
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(52.dp),
                            shape = RoundedCornerShape(radius.Medium),
                            border = BorderStroke(1.dp, emergencyBorder),
                            colors = ButtonDefaults.outlinedButtonColors(
                                containerColor = emergencyCardBg,
                                contentColor = TextPrimary
                            )
                        ) {
                            Text(
                                text = "De-escalate & cancel SOS",
                                style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold)
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun TimelineLog(time: String, log: String) {
    val spacing = LocalAppSpacing.current
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(spacing.Space12),
        verticalAlignment = Alignment.Top
    ) {
        Box(
            modifier = Modifier
                .padding(top = 6.dp)
                .size(7.dp)
                .background(SafeRed, CircleShape)
        )
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                text = log,
                style = MaterialTheme.typography.bodySmall.copy(color = TextPrimary)
            )
            Text(
                text = time,
                style = MaterialTheme.typography.labelSmall.copy(
                    color = TextMuted,
                    fontFamily = SafeRoamMonoFamily
                )
            )
        }
    }
}
