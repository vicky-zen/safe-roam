package com.saferoam.app.data.local.dao

import androidx.room.Dao
import androidx.room.Delete
import androidx.room.Insert
import androidx.room.Query
import com.saferoam.app.data.local.entity.OfflinePing

@Dao
interface OfflinePingDao {

    @Insert
    suspend fun insertPing(ping: OfflinePing)

    @Query("SELECT * FROM offline_pings ORDER BY pingedAt ASC")
    suspend fun getAllPings(): List<OfflinePing>

    @Query("SELECT * FROM offline_pings WHERE sessionId = :sessionId ORDER BY pingedAt ASC")
    suspend fun getPingsForSession(sessionId: String): List<OfflinePing>

    @Delete
    suspend fun deletePings(pings: List<OfflinePing>)

    @Query("DELETE FROM offline_pings WHERE id = :id")
    suspend fun deletePingById(id: Long)
}
