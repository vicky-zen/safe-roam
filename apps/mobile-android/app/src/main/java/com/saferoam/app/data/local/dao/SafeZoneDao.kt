package com.saferoam.app.data.local.dao

import androidx.room.*
import com.saferoam.app.data.local.entity.SafeZone
import kotlinx.coroutines.flow.Flow

@Dao
interface SafeZoneDao {
    @Query("SELECT * FROM safe_zones")
    fun getAllSafeZonesFlow(): Flow<List<SafeZone>>

    @Query("SELECT * FROM safe_zones")
    suspend fun getAllSafeZones(): List<SafeZone>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertSafeZone(safeZone: SafeZone)

    @Delete
    suspend fun deleteSafeZone(safeZone: SafeZone)
}
