package com.saferoam.app.feature.checkin

import com.saferoam.app.core.ui.AppLayout

import android.app.DatePickerDialog
import android.app.TimePickerDialog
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
import androidx.compose.material.icons.filled.CalendarToday
import androidx.compose.material.icons.filled.Email
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.core.ui.CustomTextField
import com.saferoam.app.core.ui.LoadingView
import com.saferoam.app.core.ui.SafeToolbar
import com.saferoam.app.feature.contacts.ContactsUiState
import com.saferoam.app.feature.contacts.ContactsViewModel
import com.saferoam.app.theme.*
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale

@Composable
fun CreateCheckinScreen(
    viewModel: CheckinViewModel,
    contactsViewModel: ContactsViewModel,
    onNavigateToAddContact: () -> Unit,
    onNavigateBack: () -> Unit
) {
    val context = LocalContext.current
    val contactsState by contactsViewModel.uiState.collectAsState()

    var selectedDateTime by remember { mutableStateOf<Calendar?>(null) }
    var customMessage by remember { mutableStateOf("") }
    val selectedContactIds = remember { mutableStateListOf<String>() }
    var reminderEnabled by remember { mutableStateOf(true) }

    LaunchedEffect(Unit) {
        contactsViewModel.fetchContacts()
    }

    val currentDateTime = selectedDateTime
    val isValid = currentDateTime != null && 
            (currentDateTime.timeInMillis > System.currentTimeMillis() + 4 * 60 * 1000) &&
            selectedContactIds.isNotEmpty()

    val calendar = remember { Calendar.getInstance() }
    val datePickerDialog = DatePickerDialog(
        context,
        { _, year, month, dayOfMonth ->
            calendar.set(Calendar.YEAR, year)
            calendar.set(Calendar.MONTH, month)
            calendar.set(Calendar.DAY_OF_MONTH, dayOfMonth)
            
            TimePickerDialog(
                context,
                { _, hourOfDay, minute ->
                    calendar.set(Calendar.HOUR_OF_DAY, hourOfDay)
                    calendar.set(Calendar.MINUTE, minute)
                    calendar.set(Calendar.SECOND, 0)
                    calendar.set(Calendar.MILLISECOND, 0)
                    
                    if (calendar.timeInMillis <= System.currentTimeMillis()) {
                        Toast.makeText(context, "Please select a future time", Toast.LENGTH_SHORT).show()
                    } else {
                        selectedDateTime = calendar.clone() as Calendar
                    }
                },
                calendar.get(Calendar.HOUR_OF_DAY),
                calendar.get(Calendar.MINUTE),
                false
            ).show()
        },
        calendar.get(Calendar.YEAR),
        calendar.get(Calendar.MONTH),
        calendar.get(Calendar.DAY_OF_MONTH)
    )
    datePickerDialog.datePicker.minDate = System.currentTimeMillis()

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Background)
            .padding(18.dp)
            ) {
        

        Spacer(modifier = Modifier.height(16.dp))

        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
        ) {
            Text(
                text = "DEADLINE TIMER",
                style = MaterialTheme.typography.labelMedium.copy(
                    color = TextMuted,
                    fontWeight = FontWeight.Bold
                ),
                modifier = Modifier.padding(vertical = 8.dp)
            )

            val formatter = remember { SimpleDateFormat("MMM dd, yyyy h:mm a", Locale.getDefault()) }
            val deadlineText = selectedDateTime?.let { formatter.format(it.time) } ?: "Select Date & Time"

            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, Border, RoundedCornerShape(12.dp))
                    .clickable { datePickerDialog.show() },
                colors = CardDefaults.cardColors(containerColor = CardBg),
                shape = RoundedCornerShape(12.dp)
            ) {
                Row(
                    modifier = Modifier.padding(16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Icon(
                        imageVector = Icons.Default.CalendarToday,
                        contentDescription = null,
                        tint = SafeRed,
                        modifier = Modifier.size(24.dp)
                    )
                    Column {
                        Text(
                            text = "Set Custom Deadline",
                            style = MaterialTheme.typography.titleMedium.copy(
                                color = Color.White,
                                fontWeight = FontWeight.Bold
                            )
                        )
                        Text(
                            text = deadlineText,
                            style = MaterialTheme.typography.bodyMedium.copy(color = if (selectedDateTime != null) SafeRed else TextMuted)
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(12.dp))

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                val presets = listOf(15 to "15m", 30 to "30m", 60 to "1h", 120 to "2h", 240 to "4h")
                presets.forEach { (mins, label) ->
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .height(40.dp)
                            .background(CardBg, RoundedCornerShape(8.dp))
                            .border(1.dp, Border, RoundedCornerShape(8.dp))
                            .clickable {
                                val cal = Calendar.getInstance()
                                cal.add(Calendar.MINUTE, mins)
                                selectedDateTime = cal
                            },
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = label,
                            color = Color.White,
                            style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Medium)
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(24.dp))

            CustomTextField(
                value = customMessage,
                onValueChange = { if (it.length <= 160) customMessage = it },
                label = "CUSTOM ALARM MESSAGE (OPTIONAL)"
            )
            
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 4.dp, end = 4.dp),
                contentAlignment = Alignment.CenterEnd
            ) {
                Text(
                    text = "${customMessage.length}/160",
                    style = MaterialTheme.typography.labelSmall.copy(color = TextMuted)
                )
            }

            Spacer(modifier = Modifier.height(24.dp))

            Text(
                text = "SELECT TRUSTED CONTACTS",
                style = MaterialTheme.typography.labelMedium.copy(
                    color = TextMuted,
                    fontWeight = FontWeight.Bold
                ),
                modifier = Modifier.padding(bottom = 8.dp)
            )

            when (val state = contactsState) {
                is ContactsUiState.Loading -> {
                    Box(
                        modifier = Modifier.fillMaxWidth().height(100.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        CircularProgressIndicator(color = SafeRed)
                    }
                }
                is ContactsUiState.Error -> {
                    Text(
                        text = "Error loading contacts: ${state.message}",
                        color = SafeRed,
                        style = MaterialTheme.typography.bodyMedium
                    )
                }
                is ContactsUiState.Success -> {
                    if (state.contacts.isEmpty()) {
                        Card(
                            modifier = Modifier
                                .fillMaxWidth()
                                .border(1.dp, Border, RoundedCornerShape(12.dp)),
                            colors = CardDefaults.cardColors(containerColor = CardBg),
                            shape = RoundedCornerShape(12.dp)
                        ) {
                            Column(
                                modifier = Modifier.padding(16.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Text(
                                    text = "Add trusted contacts before creating a check-in",
                                    style = MaterialTheme.typography.bodyMedium.copy(color = TextMuted),
                                    textAlign = TextAlign.Center
                                )
                                Button(
                                    onClick = onNavigateToAddContact,
                                    colors = ButtonDefaults.buttonColors(containerColor = SafeRed),
                                    shape = RoundedCornerShape(8.dp)
                                ) {
                                    Text("Add Contact", color = Color.White)
                                }
                            }
                        }
                    } else {
                        Card(
                            modifier = Modifier
                                .fillMaxWidth()
                                .border(1.dp, Border, RoundedCornerShape(12.dp)),
                            colors = CardDefaults.cardColors(containerColor = CardBg),
                            shape = RoundedCornerShape(12.dp)
                        ) {
                            Column(modifier = Modifier.padding(8.dp)) {
                                state.contacts.forEach { contact ->
                                    val isSelected = selectedContactIds.contains(contact.id)
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clickable {
                                                if (isSelected) {
                                                    selectedContactIds.remove(contact.id)
                                                } else {
                                                    selectedContactIds.add(contact.id)
                                                }
                                            }
                                            .padding(vertical = 8.dp, horizontal = 12.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.SpaceBetween
                                    ) {
                                        Row(
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(12.dp)
                                        ) {
                                            Box(
                                                modifier = Modifier
                                                    .size(36.dp)
                                                    .background(Border, CircleShape),
                                                contentAlignment = Alignment.Center
                                            ) {
                                                Text(
                                                    text = contact.contactName.take(1).uppercase(),
                                                    color = Color.White,
                                                    fontWeight = FontWeight.Bold
                                                )
                                            }
                                            Column {
                                                Text(
                                                    text = contact.contactName,
                                                    style = MaterialTheme.typography.bodyMedium.copy(
                                                        color = Color.White,
                                                        fontWeight = FontWeight.Bold
                                                    )
                                                )
                                                Row(
                                                    verticalAlignment = Alignment.CenterVertically,
                                                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                                                ) {
                                                    if (contact.contactPhone != null) {
                                                        Icon(
                                                            imageVector = Icons.Default.Phone,
                                                            contentDescription = null,
                                                            tint = TextMuted,
                                                            modifier = Modifier.size(12.dp)
                                                        )
                                                    }
                                                    if (contact.contactEmail != null) {
                                                        Icon(
                                                            imageVector = Icons.Default.Email,
                                                            contentDescription = null,
                                                            tint = TextMuted,
                                                            modifier = Modifier.size(12.dp)
                                                        )
                                                    }
                                                }
                                            }
                                        }

                                        Checkbox(
                                            checked = isSelected,
                                            onCheckedChange = { checked ->
                                                if (checked) {
                                                    selectedContactIds.add(contact.id)
                                                } else {
                                                    selectedContactIds.remove(contact.id)
                                                }
                                            },
                                            colors = CheckboxDefaults.colors(
                                                checkedColor = SafeRed,
                                                uncheckedColor = Border,
                                                checkmarkColor = Color.White
                                            )
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(24.dp))

            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, Border, RoundedCornerShape(12.dp)),
                colors = CardDefaults.cardColors(containerColor = CardBg),
                shape = RoundedCornerShape(12.dp)
            ) {
                Row(
                    modifier = Modifier.padding(16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "Send Reminder",
                            style = MaterialTheme.typography.bodyLarge.copy(
                                color = Color.White,
                                fontWeight = FontWeight.Bold
                            )
                        )
                        Text(
                            text = "Notify me 15 minutes before the deadline",
                            style = MaterialTheme.typography.bodySmall.copy(color = TextMuted)
                        )
                    }
                    Switch(
                        checked = reminderEnabled,
                        onCheckedChange = { reminderEnabled = it },
                        colors = SwitchDefaults.colors(
                            checkedThumbColor = Color.White,
                            checkedTrackColor = SafeRed,
                            uncheckedThumbColor = TextMuted,
                            uncheckedTrackColor = CardBg
                        )
                    )
                }
            }

            Spacer(modifier = Modifier.height(32.dp))
        }
    }
}
