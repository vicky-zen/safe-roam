package com.saferoam.app.di

import android.content.Context
import androidx.room.Room
import com.saferoam.app.data.local.SafeRoamDatabase
import com.saferoam.app.data.local.dao.OfflinePingDao
import com.scottyab.rootbeer.RootBeer
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
object DatabaseModule {

    @Provides
    @Singleton
    fun provideDatabase(@ApplicationContext context: Context): SafeRoamDatabase {
        return Room.databaseBuilder(
            context,
            SafeRoamDatabase::class.java,
            "saferoam_local_db"
        )
        .fallbackToDestructiveMigration()
        .build()
    }

    @Provides
    @Singleton
    fun provideOfflinePingDao(database: SafeRoamDatabase): OfflinePingDao {
        return database.offlinePingDao()
    }

    @Provides
    @Singleton
    fun provideSafeZoneDao(database: SafeRoamDatabase): com.saferoam.app.data.local.dao.SafeZoneDao {
        return database.safeZoneDao()
    }

    @Provides
    @Singleton
    fun provideRootBeer(@ApplicationContext context: Context): RootBeer {
        return RootBeer(context)
    }
}
