package com.saferoam.app.core.work

import android.content.Context
import androidx.hilt.work.HiltWorker
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import com.saferoam.app.domain.repository.SessionRepository
import dagger.assisted.Assisted
import dagger.assisted.AssistedInject

@HiltWorker
class PingReplayWorker @AssistedInject constructor(
    @Assisted appContext: Context,
    @Assisted workerParameters: WorkerParameters,
    private val sessionRepository: SessionRepository
) : CoroutineWorker(appContext, workerParameters) {

    override suspend fun doWork(): Result {
        return sessionRepository.syncOfflinePings().fold(
            onSuccess = { Result.success() },
            onFailure = { Result.retry() }
        )
    }

    companion object {
        const val PERIODIC_WORK_NAME = "saferoam-ping-replay-periodic"
        const val RECOVERY_WORK_NAME = "saferoam-ping-replay-recovery"
    }
}
