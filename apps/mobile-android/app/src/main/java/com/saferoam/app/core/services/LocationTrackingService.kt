package com.saferoam.app.core.services

import android.app.*
import android.content.Context
import android.content.Intent
import android.location.Location
import android.os.Build
import android.os.BatteryManager
import android.content.IntentFilter
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import com.google.android.gms.location.*
import com.saferoam.app.MainActivity
import com.saferoam.app.domain.repository.SessionRepository
import com.saferoam.app.core.datastore.SessionManager
import dagger.hilt.android.AndroidEntryPoint
import kotlinx.coroutines.*
import timber.log.Timber
import javax.inject.Inject

@AndroidEntryPoint
class LocationTrackingService : Service() {

    @Inject
    lateinit var sessionRepository: SessionRepository

    @Inject
    lateinit var safeZoneDao: com.saferoam.app.data.local.dao.SafeZoneDao

    @Inject
    lateinit var sessionManager: SessionManager

    private lateinit var fusedLocationClient: FusedLocationProviderClient
    private lateinit var locationCallback: LocationCallback

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var activeSessionId: String? = null
    private val zoneStateMap = java.util.concurrent.ConcurrentHashMap<Long, Boolean>()
    private var lastBatteryWarningLevel = 0

    companion object {
        private const val CHANNEL_ID = "saferoam_tracking_channel"
        private const val NOTIFICATION_ID = 2026
        const val ACTION_START = "ACTION_START_TRACKING"
        const val ACTION_STOP = "ACTION_STOP_TRACKING"
        const val EXTRA_SESSION_ID = "EXTRA_SESSION_ID"
    }

    override fun onCreate() {
        super.onCreate()
        Timber.d("LocationTrackingService Created.")
        fusedLocationClient = LocationServices.getFusedLocationProviderClient(this)

        locationCallback = object : LocationCallback() {
            override fun onLocationResult(locationResult: LocationResult) {
                val location = locationResult.lastLocation ?: return
                checkBatteryLevel()
                // Perform local safe zone geofence checks
                serviceScope.launch {
                    try {
                        val zones = safeZoneDao.getAllSafeZones()
                        for (zone in zones) {
                            val results = FloatArray(1)
                            Location.distanceBetween(
                                location.latitude, location.longitude,
                                zone.latitude, zone.longitude,
                                results
                            )
                            val distance = results[0]
                            val isInsideNew = distance <= zone.radiusMeters
                            val isInsideOld = zoneStateMap[zone.id]

                            if (isInsideOld != null && isInsideOld != isInsideNew) {
                                // Boundary transition detected!
                                handleGeofenceTransition(zone, isInsideNew)
                            }
                            zoneStateMap[zone.id] = isInsideNew
                        }
                    } catch (e: Exception) {
                        Timber.e(e, "Error checking safe zone geofences")
                    }
                }

                // Ping API in background coroutine
                val sessionId = activeSessionId ?: return
                serviceScope.launch {
                    sessionRepository.pingLocation(
                        id = sessionId,
                        lat = location.latitude,
                        lng = location.longitude,
                        speed = location.speed.toDouble(),
                        accuracy = location.accuracy.toDouble(),
                        heading = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) location.bearing.toDouble() else null
                    )
                }
            }
        }
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_START -> {
                val sessionId = intent.getStringExtra(EXTRA_SESSION_ID)
                if (sessionId != null) {
                    activeSessionId = sessionId
                    startForegroundService(sessionId)
                    requestLocationUpdates()
                }
            }
            ACTION_STOP -> {
                activeSessionId = null
                stopSelf()
            }
            null -> sessionManager.activeTripId?.let { sessionId ->
                activeSessionId = sessionId
                startForegroundService(sessionId)
                requestLocationUpdates()
            }
        }
        return if (activeSessionId != null) START_STICKY else START_NOT_STICKY
    }

    private fun startForegroundService(sessionId: String) {
        val notificationIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val pendingIntent = PendingIntent.getActivity(
            this, 0, notificationIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("SafeRoam Active Protection")
            .setContentText("Journey monitoring is active. Keep location enabled.")
            .setSmallIcon(android.R.drawable.ic_menu_compass)
            .setContentIntent(pendingIntent)
            .setOngoing(true)
            .build()

        startForeground(NOTIFICATION_ID, notification)
    }

    private fun requestLocationUpdates() {
        val locationRequest = LocationRequest.Builder(
            Priority.PRIORITY_HIGH_ACCURACY,
            30000 // 30 seconds interval
        ).apply {
            setMinUpdateIntervalMillis(15000) // 15 seconds fastest interval
        }.build()

        try {
            fusedLocationClient.requestLocationUpdates(
                locationRequest,
                locationCallback,
                Looper.getMainLooper()
            )
            Timber.d("Location updates requested successfully.")
        } catch (unlikely: SecurityException) {
            Timber.e("Lost location permission. Could not request updates. $unlikely")
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "SafeRoam Tracking Service",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Background Passive Location Service for SafeRoam App"
            }
            val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            manager.createNotificationChannel(channel)
        }
    }

    private fun checkBatteryLevel() {
        val battery = registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED)) ?: return
        val level = battery.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
        val scale = battery.getIntExtra(BatteryManager.EXTRA_SCALE, -1)
        if (level < 0 || scale <= 0) return
        val percent = (level * 100) / scale
        val warningLevel = when {
            percent <= 8 -> 8
            percent <= 15 -> 15
            else -> 0
        }
        if (warningLevel == 0) { lastBatteryWarningLevel = 0; return }
        if (lastBatteryWarningLevel != 0 && warningLevel >= lastBatteryWarningLevel) return
        lastBatteryWarningLevel = warningLevel
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.notify(
            NOTIFICATION_ID + warningLevel,
            NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_dialog_alert)
                .setContentTitle(if (warningLevel == 8) "SafeRoam battery critical" else "SafeRoam battery low")
                .setContentText("Battery is $percent%. Connect power to keep journey monitoring reliable.")
                .setPriority(if (warningLevel == 8) NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_DEFAULT)
                .setAutoCancel(true)
                .build()
        )
    }

    override fun onBind(intent: Intent?): IBinder? {
        return null
    }

    override fun onDestroy() {
        super.onDestroy()
        Timber.d("LocationTrackingService Destroyed.")
        serviceScope.cancel()
        fusedLocationClient.removeLocationUpdates(locationCallback)
    }

    private fun handleGeofenceTransition(zone: com.saferoam.app.data.local.entity.SafeZone, isInside: Boolean) {
        val eventType = if (isInside) "Entered" else "Exited"
        val shouldNotify = if (isInside) zone.notifyOnEnter else zone.notifyOnExit
        if (!shouldNotify) return

        Timber.d("Geofence transition: User $eventType safe zone: ${zone.name}")

        val notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val builder = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle("Safe Zone Alert")
            .setContentText("You have $eventType your Safe Zone: ${zone.name}")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)

        notificationManager.notify(zone.id.toInt() + 10000, builder.build())
    }
}
