package com.saferoam.app.core.work

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.core.content.ContextCompat
import com.saferoam.app.core.datastore.SessionManager
import com.saferoam.app.core.services.LocationTrackingService
import dagger.hilt.android.AndroidEntryPoint
import javax.inject.Inject

@AndroidEntryPoint
class BootRecoveryReceiver : BroadcastReceiver() {
    @Inject lateinit var sessionManager: SessionManager

    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action !in setOf(Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED)) return

        val replay = OneTimeWorkRequestBuilder<PingReplayWorker>()
            .setConstraints(
                Constraints.Builder()
                    .setRequiredNetworkType(NetworkType.CONNECTED)
                    .build()
            )
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork(
            PingReplayWorker.RECOVERY_WORK_NAME,
            ExistingWorkPolicy.REPLACE,
            replay
        )

        sessionManager.activeTripId?.let { sessionId ->
            val serviceIntent = Intent(context, LocationTrackingService::class.java).apply {
                action = LocationTrackingService.ACTION_START
                putExtra(LocationTrackingService.EXTRA_SESSION_ID, sessionId)
            }
            runCatching { ContextCompat.startForegroundService(context, serviceIntent) }
        }
    }
}
