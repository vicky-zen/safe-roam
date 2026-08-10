package com.saferoam.app.di

import com.saferoam.app.data.repository.*
import com.saferoam.app.domain.repository.*
import dagger.Binds
import dagger.Module
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
abstract class RepositoryModule {

    @Binds
    @Singleton
    abstract fun bindAuthRepository(
        authRepositoryImpl: AuthRepositoryImpl
    ): AuthRepository

    @Binds
    @Singleton
    abstract fun bindSessionRepository(
        sessionRepositoryImpl: SessionRepositoryImpl
    ): SessionRepository

    @Binds
    @Singleton
    abstract fun bindContactRepository(
        contactRepositoryImpl: ContactRepositoryImpl
    ): ContactRepository

    @Binds
    @Singleton
    abstract fun bindCheckinRepository(
        checkinRepositoryImpl: CheckinRepositoryImpl
    ): CheckinRepository

    @Binds
    @Singleton
    abstract fun bindZoneRepository(
        zoneRepositoryImpl: ZoneRepositoryImpl
    ): ZoneRepository

    @Binds
    @Singleton
    abstract fun bindEvidenceRepository(
        evidenceRepositoryImpl: EvidenceRepositoryImpl
    ): EvidenceRepository

    @Binds
    @Singleton
    abstract fun bindAlertRepository(
        alertRepositoryImpl: AlertRepositoryImpl
    ): AlertRepository

    @Binds
    @Singleton
    abstract fun bindPermissionRepository(
        permissionRepositoryImpl: com.saferoam.app.core.permission.PermissionRepositoryImpl
    ): com.saferoam.app.core.permission.PermissionRepository
}
