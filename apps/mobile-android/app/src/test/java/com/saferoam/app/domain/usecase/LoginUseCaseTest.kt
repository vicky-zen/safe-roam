package com.saferoam.app.domain.usecase

import com.saferoam.app.data.remote.dto.LoginResponseData
import com.saferoam.app.data.remote.dto.UserProfile
import com.saferoam.app.domain.repository.AuthRepository
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.mockito.Mockito.mock
import org.mockito.Mockito.`when`

class LoginUseCaseTest {

    private lateinit var authRepository: AuthRepository
    private lateinit var loginUseCase: LoginUseCase

    @Before
    fun setup() {
        authRepository = mock(AuthRepository::class.java)
        loginUseCase = LoginUseCase(authRepository)
    }

    @Test
    fun `when email is blank, return failure`() = runBlocking {
        val result = loginUseCase("", "password123")
        assertTrue(result.isFailure)
        assertEquals("Email cannot be empty", result.exceptionOrNull()?.message)
    }

    @Test
    fun `when password is blank, return failure`() = runBlocking {
        val result = loginUseCase("test@example.com", "")
        assertTrue(result.isFailure)
        assertEquals("Password cannot be empty", result.exceptionOrNull()?.message)
    }

    @Test
    fun `when valid credentials, return success`() = runBlocking {
        val email = "test@example.com"
        val password = "Password123"
        val mockData = LoginResponseData("token", 3600, UserProfile("1", email, "Test User"))
        
        `when`(authRepository.login(email, password)).thenReturn(Result.success(mockData))
        
        val result = loginUseCase(email, password)
        assertTrue(result.isSuccess)
        assertEquals(mockData, result.getOrNull())
    }
}
