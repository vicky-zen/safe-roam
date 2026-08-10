package com.saferoam.app.domain.usecase

import com.saferoam.app.data.remote.dto.RegisterResponseData
import com.saferoam.app.domain.repository.AuthRepository
import java.util.regex.Pattern
import javax.inject.Inject

class RegisterUseCase @Inject constructor(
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

    suspend operator fun invoke(
        name: String,
        email: String,
        phone: String,
        password: String,
        duressPassword: String?,
        termsAccepted: Boolean,
        privacyAccepted: Boolean
    ): Result<RegisterResponseData> {
        if (name.isBlank()) return Result.failure(Exception("Name cannot be empty"))
        if (email.isBlank() || !EMAIL_PATTERN.matcher(email).matches()) {
            return Result.failure(Exception("Please enter a valid email address"))
        }
        if (phone.isBlank() || !phone.matches(Regex("^\\+?[1-9]\\d{6,14}$"))) {
            return Result.failure(Exception("Please enter a valid phone number"))
        }
        if (password.length < 8 || !password.any { it.isUpperCase() } || !password.any { it.isDigit() }) {
            return Result.failure(Exception("Password must be at least 8 characters, contain an uppercase letter and a number"))
        }
        if (!duressPassword.isNullOrEmpty()) {
            if (duressPassword.length < 8 || !duressPassword.any { it.isUpperCase() } || !duressPassword.any { it.isDigit() }) {
                return Result.failure(Exception("Duress password must be at least 8 characters, contain an uppercase letter and a number"))
            }
            if (duressPassword == password) {
                return Result.failure(Exception("Duress password must be different from normal password"))
            }
        }
        if (!termsAccepted || !privacyAccepted) {
            return Result.failure(Exception("You must accept the Terms and Privacy Policy"))
        }

        return authRepository.register(name, email, phone, password, duressPassword, termsAccepted, privacyAccepted)
    }
}
