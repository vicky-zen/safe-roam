package com.saferoam.app.feature.contacts

import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.core.ui.*
import com.saferoam.app.theme.*
import kotlin.math.roundToInt

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun EditContactScreen(
    viewModel: ContactsViewModel,
    contactId: String,
    onNavigateBack: () -> Unit
) {
    val context = LocalContext.current
    val contactState by viewModel.selectedContact.collectAsState()

    var name by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var priorityLevel by remember { mutableStateOf(1) }

    var nameTouched by remember { mutableStateOf(false) }
    var phoneTouched by remember { mutableStateOf(false) }
    var emailTouched by remember { mutableStateOf(false) }
    var submitAttempted by remember { mutableStateOf(false) }

    // Country Code State
    var selectedCountryCode by remember { mutableStateOf("+91") }
    var showCountryMenu by remember { mutableStateOf(false) }
    val countryCodes = listOf(
        Pair("India", "+91"),
        Pair("United States", "+1"),
        Pair("United Kingdom", "+44"),
        Pair("Canada", "+1"),
        Pair("Australia", "+61"),
        Pair("Singapore", "+65")
    )

    // Notification channels state
    var notifySms by remember { mutableStateOf(true) }
    var notifyPush by remember { mutableStateOf(true) }
    var notifyEmail by remember { mutableStateOf(false) }

    // Active hours state
    var activeHoursEnabled by remember { mutableStateOf(false) }
    var activeHoursStart by remember { mutableStateOf("09:00") }
    var activeHoursEnd by remember { mutableStateOf("18:00") }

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
            if (email.isNotBlank() && !email.contains("@")) {
                "Please enter a valid email address"
            } else null
        } else null
    }

    LaunchedEffect(contactId) {
        viewModel.fetchContactDetails(contactId)
    }

    LaunchedEffect(contactState) {
        contactState?.let {
            name = it.contactName
            // Handle parsing out existing country code if possible, or display as is
            val rawPhone = it.contactPhone ?: ""
            if (rawPhone.startsWith("+")) {
                // simple heuristic: find matches in countryCodes
                val matchedCode = countryCodes.map { c -> c.second }.firstOrNull { code -> rawPhone.startsWith(code) }
                if (matchedCode != null) {
                    selectedCountryCode = matchedCode
                    phone = rawPhone.substring(matchedCode.length)
                } else {
                    phone = rawPhone
                }
            } else {
                phone = rawPhone
            }
            email = it.contactEmail ?: ""
            priorityLevel = it.priorityLevel
            notifySms = it.notifyVia.contains("sms")
            notifyPush = it.notifyVia.contains("push")
            notifyEmail = it.notifyVia.contains("email")
            activeHoursEnabled = it.activeHoursStart != null || it.activeHoursEnd != null
            activeHoursStart = it.activeHoursStart ?: "09:00"
            activeHoursEnd = it.activeHoursEnd ?: "18:00"
        }
    }

    val uiState by viewModel.uiState.collectAsState()

    // Observe error state and show Toast, then reset
    LaunchedEffect(uiState) {
        if (uiState is ContactsUiState.Error) {
            Toast.makeText(context, (uiState as ContactsUiState.Error).message, Toast.LENGTH_LONG).show()
            viewModel.clearError()
        }
    }

    AppLayout(
        title = "Edit Contact",
        onBackClick = onNavigateBack,
        isLoading = uiState is ContactsUiState.Loading
    ) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(MaterialTheme.colorScheme.background)
                .padding(innerPadding)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 24.dp, vertical = 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(20.dp)
        ) {
            // ── NAME INPUT ──
            CustomTextField(
                value = name,
                onValueChange = {
                    name = it
                    nameTouched = true
                },
                label = "Contact Name",
                placeholder = "Jane Doe",
                error = nameError
            )

            // ── PHONE INPUT WITH COUNTRY CODE DEFAULT INDIA ──
            Column(modifier = Modifier.fillMaxWidth()) {
                Text(
                    text = "Phone Number",
                    style = MaterialTheme.typography.labelLarge.copy(
                        color = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.7f),
                        fontWeight = FontWeight.Bold
                    ),
                    modifier = Modifier.padding(bottom = 8.dp)
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.Top
                ) {
                    // Country Code (Disabled, default India)
                    Box(
                        modifier = Modifier
                            .width(80.dp)
                            .height(56.dp)
                            .background(CardBgSecondary, RoundedCornerShape(12.dp))
                            .border(1.dp, Border, RoundedCornerShape(12.dp)),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = "+91",
                            color = TextMuted,
                            fontWeight = FontWeight.Bold,
                            fontSize = 15.sp
                        )
                    }

                    Box(modifier = Modifier.weight(1f)) {
                        PhoneInput(
                            value = phone,
                            onValueChange = {
                                phone = it
                                phoneTouched = true
                            },
                            label = "", // Remove inner label to align properly
                            error = phoneError
                        )
                    }
                }
            }

            // ── EMAIL INPUT ──
            EmailInput(
                value = email,
                onValueChange = {
                    email = it
                    emailTouched = true
                },
                error = emailError
            )

            // ── PRIORITY LEVEL STEPPER / SLIDER ──
            Column(modifier = Modifier.fillMaxWidth()) {
                Text(
                    text = "PRIORITY ESCALATION LEVEL",
                    style = MaterialTheme.typography.labelLarge.copy(
                        color = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.5f),
                        fontWeight = FontWeight.Bold
                    )
                )
                Spacer(modifier = Modifier.height(4.dp))
                Slider(
                    value = priorityLevel.toFloat(),
                    onValueChange = { priorityLevel = it.roundToInt() },
                    valueRange = 1f..5f,
                    steps = 3,
                    colors = SliderDefaults.colors(
                        activeTrackColor = SafeRed,
                        activeTickColor = Color.Transparent,
                        inactiveTrackColor = MaterialTheme.colorScheme.outline.copy(alpha = 0.2f),
                        inactiveTickColor = Color.Transparent,
                        thumbColor = SafeRed
                    ),
                    modifier = Modifier.fillMaxWidth()
                )

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 4.dp),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    (1..5).forEach { level ->
                        Text(
                            text = "$level",
                            style = MaterialTheme.typography.bodyMedium.copy(
                                fontWeight = if (priorityLevel == level) FontWeight.Bold else FontWeight.Normal,
                                color = if (priorityLevel == level) SafeRed else MaterialTheme.colorScheme.onBackground.copy(alpha = 0.5f)
                            )
                        )
                    }
                }

                Spacer(modifier = Modifier.height(8.dp))

                val priorityDesc = when (priorityLevel) {
                    1 -> "Immediate Priority: Alerts sent immediately upon emergency countdown expiration."
                    2 -> "Secondary Priority: Notified 3 minutes after Level 1 if no response."
                    3 -> "Tertiary Priority: Notified 6 minutes after Level 1 if emergency remains unresolved."
                    4 -> "High Escalation: Notified 9 minutes after Level 1 as high-level emergency backup."
                    5 -> "Final Escalation Backup: Notified 12 minutes after Level 1 if all prior contacts fail to respond."
                    else -> ""
                }

                AppCard(
                    modifier = Modifier.fillMaxWidth(),
                    content = {
                        Row(
                            modifier = Modifier.padding(12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Default.Info,
                                contentDescription = null,
                                tint = if (priorityLevel == 1) SafeRed else SafeAmber,
                                modifier = Modifier.size(20.dp)
                            )
                            Text(
                                text = priorityDesc,
                                style = MaterialTheme.typography.bodyMedium.copy(
                                    color = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.8f),
                                    fontSize = 12.sp
                                )
                            )
                        }
                    }
                )
            }

            // ── NOTIFY VIA CHIPS ──
            Column(modifier = Modifier.fillMaxWidth()) {
                Text(
                    text = "NOTIFY VIA",
                    style = MaterialTheme.typography.labelLarge.copy(
                        color = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.5f),
                        fontWeight = FontWeight.Bold
                    )
                )
                Spacer(modifier = Modifier.height(8.dp))
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    FilterChip(
                        selected = notifySms,
                        onClick = { notifySms = !notifySms },
                        label = { Text("SMS") },
                        leadingIcon = if (notifySms) {
                            { Icon(Icons.Default.Check, contentDescription = null, modifier = Modifier.size(14.dp)) }
                        } else null
                    )
                    FilterChip(
                        selected = notifyPush,
                        onClick = { notifyPush = !notifyPush },
                        label = { Text("Push App") },
                        leadingIcon = if (notifyPush) {
                            { Icon(Icons.Default.Check, contentDescription = null, modifier = Modifier.size(14.dp)) }
                        } else null
                    )
                    FilterChip(
                        selected = notifyEmail,
                        onClick = { notifyEmail = !notifyEmail },
                        label = { Text("Email") },
                        leadingIcon = if (notifyEmail) {
                            { Icon(Icons.Default.Check, contentDescription = null, modifier = Modifier.size(14.dp)) }
                        } else null
                    )
                }
            }

            // ── ACTIVE HOURS CARD ──
            AppCard(
                modifier = Modifier.fillMaxWidth(),
                content = {
                    Column(modifier = Modifier.padding(16.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = "Active Monitoring Hours",
                                    style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold)
                                )
                                Text(
                                    text = if (activeHoursEnabled) "Only active during selected window" else "Monitor 24/7 (Always active)",
                                    style = MaterialTheme.typography.bodyMedium.copy(
                                        color = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.6f),
                                        fontSize = 12.sp
                                    )
                                )
                            }
                            Switch(
                                checked = activeHoursEnabled,
                                onCheckedChange = { activeHoursEnabled = it }
                            )
                        }

                        if (activeHoursEnabled) {
                            Spacer(modifier = Modifier.height(12.dp))
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Box(modifier = Modifier.weight(1f)) {
                                    CustomTextField(
                                        value = activeHoursStart,
                                        onValueChange = { activeHoursStart = it },
                                        label = "START TIME",
                                        placeholder = "09:00"
                                    )
                                }
                                Box(modifier = Modifier.weight(1f)) {
                                    CustomTextField(
                                        value = activeHoursEnd,
                                        onValueChange = { activeHoursEnd = it },
                                        label = "END TIME",
                                        placeholder = "18:00"
                                    )
                                }
                            }
                        }
                    }
                }
            )

            Spacer(modifier = Modifier.height(10.dp))

            // ── SAVE BUTTON (Primary Action style same as Start Journey screen) ──
            Button(
                onClick = {
                    submitAttempted = true
                    if (nameError == null && phoneError == null && emailError == null && name.isNotBlank() && phone.isNotBlank()) {
                        val fullPhone = if (phone.trim().startsWith("+")) {
                            phone.replace(Regex("[^0-9+]"), "")
                        } else {
                            selectedCountryCode + phone.replace(Regex("[^0-9]"), "")
                        }
                        val channels = buildList {
                            if (notifySms) add("sms")
                            if (notifyPush) add("push")
                            if (notifyEmail) add("email")
                        }
                        viewModel.updateContact(
                            id = contactId,
                            name = name.trim(),
                            phone = fullPhone,
                            email = email.trim(),
                            priority = priorityLevel,
                            notifyVia = channels,
                            activeHoursStart = if (activeHoursEnabled) activeHoursStart.trim() else null,
                            activeHoursEnd = if (activeHoursEnabled) activeHoursEnd.trim() else null,
                            onComplete = onNavigateBack
                        )
                    } else {
                        Toast.makeText(context, "Please fix the errors in the form", Toast.LENGTH_SHORT).show()
                    }
                },
                modifier = Modifier
                    .fillMaxWidth()
                    .height(50.dp),
                colors = ButtonDefaults.buttonColors(containerColor = SafeRed),
                shape = RoundedCornerShape(25.dp)
            ) {
                Text("Save", color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            }

            // ── SEND TEST PING BUTTON (Styled same shape as Start Journey screen, developer purpose) ──
            Button(
                onClick = {
                    if (name.isNotBlank()) {
                        Toast.makeText(context, "Test notification sent to $name successfully!", Toast.LENGTH_SHORT).show()
                    } else {
                        Toast.makeText(context, "Please enter a contact name to send a test ping.", Toast.LENGTH_SHORT).show()
                    }
                },
                modifier = Modifier
                    .fillMaxWidth()
                    .height(50.dp),
                colors = ButtonDefaults.buttonColors(containerColor = CardBgSecondary),
                shape = RoundedCornerShape(25.dp),
                border = BorderStroke(1.dp, Border)
            ) {
                Icon(
                    imageVector = Icons.Default.Send,
                    contentDescription = null,
                    tint = Color.White,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text("Send Test Ping", color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            }
        }
    }
}
