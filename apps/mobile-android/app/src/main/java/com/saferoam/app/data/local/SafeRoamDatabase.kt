package com.saferoam.app.data.local

import androidx.room.Database
import androidx.room.RoomDatabase
import com.saferoam.app.data.local.dao.OfflinePingDao
import com.saferoam.app.data.local.dao.SafeZoneDao
import com.saferoam.app.data.local.entity.OfflinePing
import com.saferoam.app.data.local.entity.SafeZone

@Database(entities = [OfflinePing::class, SafeZone::class], version = 2, exportSchema = false)
abstract class SafeRoamDatabase : RoomDatabase() {
    abstract fun offlinePingDao(): OfflinePingDao
    abstract fun safeZoneDao(): SafeZoneDao
}
