package com.saferoam.app.core.services

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import com.saferoam.app.MainActivity
import com.saferoam.app.R
import dagger.hilt.android.AndroidEntryPoint
import timber.log.Timber

@AndroidEntryPoint
class SafeRoamMessagingService : FirebaseMessagingService() {

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        Timber.d("New FCM Token generated: $token")
        // TODO: Send the new token to the SafeRoam backend to keep push notifications working
        // This is typically handled by dispatching an action to a repository or ViewModel
    }

    override fun onMessageReceived(message: RemoteMessage) {
        super.onMessageReceived(message)
        Timber.d("Received FCM Message from: ${message.from}")

        // 1. Process data payload
        if (message.data.isNotEmpty()) {
            Timber.d("Message data payload: ${message.data}")
            handleDataPayload(message.data)
        }

        // 2. Process notification payload
        message.notification?.let {
            Timber.d("Message Notification Body: ${it.body}")
            showNotification(it.title ?: "SafeRoam Alert", it.body ?: "")
        }
    }

    private fun handleDataPayload(data: Map<String, String>) {
        val type = data["type"]
        when (type) {
            "sos_alert" -> {
                // Handle critical SOS alert
                val title = data["title"] ?: "Emergency SOS!"
                val body = data["body"] ?: "A contact has triggered an SOS alert."
                showNotification(title, body, true)
            }
            "journey_update" -> {
                // Handle journey updates
            }
            else -> {
                Timber.w("Unknown FCM data type: $type")
            }
        }
    }

    private fun showNotification(title: String, message: String, isCritical: Boolean = false) {
        val intent = Intent(this, MainActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }
        
        val pendingIntent = PendingIntent.getActivity(
            this, 0, intent,
            PendingIntent.FLAG_ONE_SHOT or PendingIntent.FLAG_IMMUTABLE
        )

        val channelId = if (isCritical) "saferoam_critical_alerts" else "saferoam_general"
        val channelName = if (isCritical) "Critical SOS Alerts" else "General Notifications"
        
        val notificationBuilder = NotificationCompat.Builder(this, channelId)
            .setSmallIcon(R.mipmap.ic_launcher) // Fallback to launcher if specific icon doesn't exist
            .setContentTitle(title)
            .setContentText(message)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)
            .setPriority(if (isCritical) NotificationCompat.PRIORITY_MAX else NotificationCompat.PRIORITY_DEFAULT)

        val notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

        // Create the NotificationChannel, but only on API 26+
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val importance = if (isCritical) NotificationManager.IMPORTANCE_HIGH else NotificationManager.IMPORTANCE_DEFAULT
            val channel = NotificationChannel(channelId, channelName, importance).apply {
                description = "SafeRoam Notifications"
            }
            notificationManager.createNotificationChannel(channel)
        }

        notificationManager.notify(System.currentTimeMillis().toInt(), notificationBuilder.build())
    }
}
