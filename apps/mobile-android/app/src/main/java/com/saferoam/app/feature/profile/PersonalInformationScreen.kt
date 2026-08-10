package com.saferoam.app.feature.profile

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.saferoam.app.core.ui.CustomTextField
import com.saferoam.app.core.ui.EmailInput
import com.saferoam.app.core.ui.PhoneInput
import com.saferoam.app.core.ui.PrimaryButton
import com.saferoam.app.core.ui.AppLayout
import com.saferoam.app.core.ui.AppToolbar
import com.saferoam.app.core.ui.LocalAppSpacing
import com.saferoam.app.core.ui.LocalAppRadius
import com.saferoam.app.theme.*

@Composable
fun PersonalInformationScreen(
    viewModel: ProfileViewModel,
    onNavigateBack: () -> Unit
) {
    val context = LocalContext.current

    val initialName by viewModel.userName.collectAsState()
    val initialEmail by viewModel.userEmail.collectAsState()
    val initialPhone by viewModel.userPhone.collectAsState()

    var name by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }

    var nameTouched by remember { mutableStateOf(false) }
    var phoneTouched by remember { mutableStateOf(false) }
    var emailTouched by remember { mutableStateOf(false) }
    var submitAttempted by remember { mutableStateOf(false) }

    val nameError = remember(name, nameTouched, submitAttempted) {
        if (submitAttempted || nameTouched) {
            if (name.isBlank()) "Name is required" else null
        } else null
    }

    val phoneError = remember(phone, phoneTouched, submitAttempted) {
        if (submitAttempted || phoneTouched) {
            if (phone.isBlank()) {
                "Phone number is required"
            } else if (phone.length < 8) {
                "Please enter a valid phone number (min 8 digits)"
            } else null
        } else null
    }

    val emailError = remember(email, emailTouched, submitAttempted) {
        if (submitAttempted || emailTouched) {
            if (email.isBlank()) {
                "Email address is required"
            } else if (!email.contains("@")) {
                "Please enter a valid email address"
            } else null
        } else null
    }

    LaunchedEffect(initialName, initialEmail, initialPhone) {
        name = initialName
        email = initialEmail
        phone = initialPhone
    }

    val spacing = LocalAppSpacing.current

    AppLayout(
        topBar = {
            AppToolbar(
                title = "Personal Information",
                onBackClick = onNavigateBack
            )
        }
    ) { _ ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(MaterialTheme.colorScheme.background)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = spacing.Space16),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Spacer(modifier = Modifier.height(spacing.Space24))

            CustomTextField(
                value = name,
                onValueChange = {
                    name = it
                    nameTouched = true
                },
                label = "Full Name",
                placeholder = "John Doe",
                error = nameError
            )

            Spacer(modifier = Modifier.height(spacing.Space16))

            EmailInput(
                value = email,
                onValueChange = {
                    email = it
                    emailTouched = true
                },
                error = emailError
            )

            Spacer(modifier = Modifier.height(spacing.Space16))

            PhoneInput(
                value = phone,
                onValueChange = {
                    phone = it
                    phoneTouched = true
                },
                error = phoneError
            )

            Spacer(modifier = Modifier.height(spacing.Space40))

            PrimaryButton(
                text = "SAVE PERSONAL INFO",
                onClick = {
                    submitAttempted = true
                    if (nameError == null && phoneError == null && emailError == null && name.isNotBlank() && email.isNotBlank() && phone.isNotBlank()) {
                        viewModel.updateProfile(
                            name = name.trim(),
                            email = email.trim(),
                            phone = phone.trim(),
                            onComplete = {
                                Toast.makeText(context, "Profile updated successfully", Toast.LENGTH_SHORT).show()
                                onNavigateBack()
                            }
                        )
                    } else {
                        Toast.makeText(context, "Please fix the errors in the form", Toast.LENGTH_SHORT).show()
                    }
                }
            )

            Spacer(modifier = Modifier.height(spacing.Space40))
        }
    }
}
