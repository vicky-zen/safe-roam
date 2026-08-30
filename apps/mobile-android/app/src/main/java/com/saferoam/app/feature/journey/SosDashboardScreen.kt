package com.saferoam.app.feature.journey

import com.saferoam.app.core.ui.AppLayout

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.media.RingtoneManager
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import androidx.compose.animation.core.*
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.NotificationsActive
import androidx.compose.material.icons.filled.Shield
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.core.ui.PrimaryButton
import com.saferoam.app.theme.*
import androidx.core.content.ContextCompat
import com.google.android.gms.location.LocationServices
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.delay
import timber.log.Timber

@Composable
fun SosDashboardScreen(
    viewModel: JourneyViewModel,
    sessionId: String?,
    onNavigateBack: () -> Unit
) {
    var activeSessionId by remember { mutableStateOf(sessionId) }
    var isInitializingSession by remember { mutableStateOf(sessionId == null) }
    var initializationError by remember { mutableStateOf<String?>(null) }
    var countdown by remember { mutableStateOf(5) }
    var isSosActive by remember { mutableStateOf(false) }
    val currentSession by viewModel.currentSessionDetails.collectAsState()
    val context = LocalContext.current

    LaunchedEffect(Unit) {
        activeSessionId?.let { viewModel.loadJourneyDetails(it); isInitializingSession = false; return@LaunchedEffect }
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            initializationError = "Precise location permission is required to start an SOS outside an active journey."
            isInitializingSession = false
            return@LaunchedEffect
        }
        val location = runCatching { LocationServices.getFusedLocationProviderClient(context).lastLocation.await() }.getOrNull()
        if (location == null) {
            initializationError = "A current device location could not be obtained. Turn on GPS and retry, or dial 112."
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
    val coordinates = if (lat != null && lng != null) "Lat: $lat, Lng: $lng" else "awaiting first location ping"

    // Countdown Timer
    LaunchedEffect(key1 = isSosActive, key2 = activeSessionId) {
        val currentId = activeSessionId
        if (currentId != null && !isSosActive) {
            while (countdown > 0) {
                delay(1000)
                countdown--
            }
            isSosActive = true
            viewModel.triggerSos(currentId)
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

            val pattern = longArrayOf(0, 1000, 500) // Vibrate 1s, pause 0.5s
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

    // Pulse Animations
    val infiniteTransition = rememberInfiniteTransition(label = "sos_pulse")
    val pulseScale by infiniteTransition.animateFloat(
        initialValue = 1.0f,
        targetValue = 1.25f,
        animationSpec = infiniteRepeatable(
            animation = tween(1000, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Reverse
        ),
        label = "pulse_scale"
    )
    val pulseAlpha by infiniteTransition.animateFloat(
        initialValue = 0.3f,
        targetValue = 0.7f,
        animationSpec = infiniteRepeatable(
            animation = tween(1000, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Reverse
        ),
        label = "pulse_alpha"
    )

    val gradientBrush = if (isSosActive) {
        Brush.verticalGradient(
            colors = listOf(
                SafeRed.copy(alpha = pulseAlpha * 0.4f),
                BackgroundSecondary,
                Background
            )
        )
    } else {
        Brush.verticalGradient(
            colors = listOf(
                BackgroundSecondary,
                Background
            )
        )
    }

    if (initializationError != null) {
        Box(modifier = Modifier.fillMaxSize().background(Background), contentAlignment = Alignment.Center) {
            Column(modifier = Modifier.padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(16.dp)) {
                Text(initializationError!!, color = SafeRed, textAlign = TextAlign.Center)
                Button(onClick = { context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:112"))) }, colors = ButtonDefaults.buttonColors(containerColor = SafeRed)) {
                    Text("DIAL 112")
                }
                TextButton(onClick = onNavigateBack) { Text("Go back") }
            }
        }
    } else if (isInitializingSession || activeSessionId == null) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Background)
                ,
            contentAlignment = Alignment.Center
        ) {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(16.dp)
            ) {
                CircularProgressIndicator(color = SafeRed)
                Text(
                    text = "Initializing Emergency Session...",
                    style = MaterialTheme.typography.titleMedium.copy(color = Color.White)
                )
            }
        }
    } else {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(gradientBrush)
                ) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(24.dp)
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
                            text = "EMERGENCY SOS",
                            style = MaterialTheme.typography.titleMedium.copy(
                                fontWeight = FontWeight.Bold,
                                color = SafeRed,
                                letterSpacing = 2.sp
                            )
                        )
                        Spacer(modifier = Modifier.height(8.dp))
                        Text(
                            text = "Broadcasting to authorities & contacts in",
                            style = MaterialTheme.typography.bodyMedium.copy(color = TextPrimary),
                            textAlign = TextAlign.Center
                        )

                        Spacer(modifier = Modifier.height(48.dp))

                        // Pulse Ring containing countdown number
                        Box(
                            contentAlignment = Alignment.Center,
                            modifier = Modifier.size(200.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .background(SafeRedGlow.copy(alpha = pulseAlpha), CircleShape)
                                    .border(2.dp, SafeRed.copy(alpha = pulseAlpha), CircleShape)
                            )
                            Box(
                                modifier = Modifier
                                    .size(150.dp)
                                    .background(CardBg, CircleShape)
                                    .border(1.dp, Border, CircleShape),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    text = countdown.toString(),
                                    style = MaterialTheme.typography.displayLarge.copy(
                                        fontWeight = FontWeight.Black,
                                        color = Color.White
                                    )
                                )
                            }
                        }

                        Spacer(modifier = Modifier.height(48.dp))

                        Text(
                            text = "Don't worry, you can cancel this broadcast if it's a false alarm.",
                            style = MaterialTheme.typography.bodySmall.copy(color = TextMuted),
                            textAlign = TextAlign.Center,
                            modifier = Modifier.padding(horizontal = 16.dp)
                        )
                    }

                    PrimaryButton(
                        text = "CANCEL COUNTDOWN",
                        onClick = {
                            activeSessionId?.let { id ->
                                viewModel.endJourney(id) {
                                    onNavigateBack()
                                }
                            } ?: onNavigateBack()
                        },
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(bottom = 16.dp)
                    )
                } else {
                    // SOS Active Phase UI
                    Column(
                        modifier = Modifier.weight(1f),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center
                    ) {
                        Box(
                            contentAlignment = Alignment.Center,
                            modifier = Modifier.size(160.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .background(SafeRedGlow.copy(alpha = pulseAlpha), CircleShape)
                                    .border(2.dp, SafeRed.copy(alpha = pulseAlpha), CircleShape)
                            )
                            Box(
                                modifier = Modifier
                                    .size(110.dp)
                                    .background(SafeRed, CircleShape),
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(
                                    imageVector = Icons.Default.NotificationsActive,
                                    contentDescription = null,
                                    tint = Color.White,
                                    modifier = Modifier.size(56.dp)
                                )
                            }
                        }

                        Spacer(modifier = Modifier.height(32.dp))

                        Text(
                            text = "🚨 EMERGENCY SOS ACTIVE",
                            style = MaterialTheme.typography.headlineMedium.copy(
                                fontWeight = FontWeight.ExtraBold,
                                color = SafeRed
                            ),
                            textAlign = TextAlign.Center
                        )

                        Spacer(modifier = Modifier.height(16.dp))

                        Column(
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Text(
                                text = "📢 Alerting priority contacts...",
                                style = MaterialTheme.typography.bodyLarge.copy(
                                    color = Color.White,
                                    fontWeight = FontWeight.SemiBold
                                )
                            )
                            Text(
                                text = "📍 Broadcasting location: $coordinates",
                                style = MaterialTheme.typography.bodyMedium.copy(color = TextPrimary),
                                textAlign = TextAlign.Center
                            )
                        }

                        Spacer(modifier = Modifier.height(32.dp))

                        Card(
                            modifier = Modifier
                                .fillMaxWidth()
                                .border(1.dp, Border, RoundedCornerShape(16.dp)),
                            colors = CardDefaults.cardColors(containerColor = CardBg),
                            shape = RoundedCornerShape(16.dp)
                        ) {
                            Column(
                                modifier = Modifier.padding(20.dp),
                                verticalArrangement = Arrangement.spacedBy(12.dp)
                            ) {
                                Text(
                                    text = "DISPATCH TIMELINE",
                                    style = MaterialTheme.typography.labelSmall.copy(
                                        color = TextMuted,
                                        fontWeight = FontWeight.Bold,
                                        letterSpacing = 1.sp
                                    )
                                )
                                TimelineLog(time = "Now", log = "Encrypted journey location is available to the alert pipeline")
                                TimelineLog(time = "Now", log = "Contact deliveries are queued durably; status is recorded server-side")
                                TimelineLog(time = "Countdown Start", log = "SOS escalation requested")
                            }
                        }
                    }

                    Spacer(modifier = Modifier.height(24.dp))

                    PrimaryButton(
                        text = "DE-ESCALATE & CANCEL SOS",
                        onClick = {
                            activeSessionId?.let { id ->
                                viewModel.endJourney(id) {
                                    onNavigateBack()
                                }
                            }
                        },
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(bottom = 16.dp)
                    )
                }
            }
        }
    }
}

@Composable
fun TimelineLog(time: String, log: String) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(
            modifier = Modifier
                .size(8.dp)
                .background(SafeRed, RoundedCornerShape(4.dp))
        )
        Column {
            Text(text = log, style = MaterialTheme.typography.bodySmall.copy(color = Color.White))
            Text(text = time, style = MaterialTheme.typography.labelSmall.copy(color = TextMuted, fontSize = 9.sp))
        }
    }
}
