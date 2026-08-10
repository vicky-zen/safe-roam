package com.saferoam.app.domain.usecase

import com.saferoam.app.data.remote.dto.LoginResponseData
import com.saferoam.app.domain.repository.AuthRepository
import java.util.regex.Pattern
import javax.inject.Inject

class LoginUseCase @Inject constructor(
    private val authRepository: AuthRepository
) {
    companion object {
        private val EMAIL_PATTERN = Pattern.compile(
            "[a-zA-Z0-9\\+\\.\\_\\%\\-\\+]{1,256}" +
            "\\@" +
            "[a-zA-Z0-9][a-zA-Z0-9\\-]{0,64}" +
            "(" +
            "\\." +
            "[a-zA-Z0-9][a-zA-Z0-9\\-]{0,25}" +
            ")+"
        )
    }

    suspend operator fun invoke(email: String, password: String): Result<LoginResponseData> {
        if (email.isBlank()) {
            return Result.failure(Exception("Email cannot be empty"))
        }
        if (!EMAIL_PATTERN.matcher(email).matches()) {
            return Result.failure(Exception("Please enter a valid email address"))
        }
        if (password.isBlank()) {
            return Result.failure(Exception("Password cannot be empty"))
        }
        return authRepository.login(email, password)
    }
}
