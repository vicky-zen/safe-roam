package com.saferoam.app.data.local.entity

import androidx.room.Entity
import androidx.room.PrimaryKey

@Entity(tableName = "offline_pings")
data class OfflinePing(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val sessionId: String,
    val lat: Double,
    val lng: Double,
    val speed: Double?,
    val accuracy: Double?,
    val heading: Double?,
    val pingedAt: Long
)
