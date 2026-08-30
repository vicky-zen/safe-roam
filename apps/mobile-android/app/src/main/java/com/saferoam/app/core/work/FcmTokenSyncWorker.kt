package com.saferoam.app.core.work

import android.content.Context
import androidx.hilt.work.HiltWorker
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import com.google.firebase.messaging.FirebaseMessaging
import com.saferoam.app.core.datastore.SessionManager
import com.saferoam.app.data.remote.SafeRoamApi
import dagger.assisted.Assisted
import dagger.assisted.AssistedInject
import kotlinx.coroutines.tasks.await

/** Fetches the current FCM token at execution time so the token is never persisted in WorkManager input. */
@HiltWorker
class FcmTokenSyncWorker @AssistedInject constructor(
    @Assisted appContext: Context,
    @Assisted workerParameters: WorkerParameters,
    private val api: SafeRoamApi,
    private val sessionManager: SessionManager
) : CoroutineWorker(appContext, workerParameters) {
    override suspend fun doWork(): Result {
        if (sessionManager.userId == null) return Result.success()
        return runCatching {
            val token = FirebaseMessaging.getInstance().token.await()
            api.updateFcmToken(mapOf("fcmToken" to token))
        }.fold(onSuccess = { Result.success() }, onFailure = { Result.retry() })
    }

    companion object {
        const val WORK_NAME = "saferoam-fcm-token-sync"
    }
}
