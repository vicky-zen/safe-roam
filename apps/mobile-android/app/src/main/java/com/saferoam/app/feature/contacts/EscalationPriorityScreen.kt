package com.saferoam.app.feature.contacts

import com.saferoam.app.core.ui.AppLayout

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowDownward
import androidx.compose.material.icons.filled.ArrowUpward
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.core.ui.PrimaryButton
import com.saferoam.app.core.ui.SafeToolbar
import com.saferoam.app.data.remote.dto.ContactResponse
import com.saferoam.app.theme.*

@Composable
fun EscalationPriorityScreen(
    viewModel: ContactsViewModel,
    onNavigateBack: () -> Unit
) {
    val context = LocalContext.current
    val uiState by viewModel.uiState.collectAsState()

    val initialLevel1 by viewModel.level1Timeout.collectAsState()
    val initialLevel2 by viewModel.level2Timeout.collectAsState()
    val initialLevel3 by viewModel.level3Timeout.collectAsState()

    var level1Timeout by remember { mutableStateOf(4) }
    var level2Timeout by remember { mutableStateOf(3) }
    var level3Timeout by remember { mutableStateOf(2) }

    LaunchedEffect(Unit) {
        viewModel.fetchContacts()
        viewModel.fetchEscalationSettings()
    }

    LaunchedEffect(initialLevel1, initialLevel2, initialLevel3) {
        level1Timeout = initialLevel1
        level2Timeout = initialLevel2
        level3Timeout = initialLevel3
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Background)
            .padding(18.dp)
            ) {
        

        Spacer(modifier = Modifier.height(16.dp))

        Text(
            text = "ESCALATION TIMEOUTS (MINUTES)",
            style = MaterialTheme.typography.labelLarge.copy(color = TextPrimary.copy(alpha = 0.5f))
        )
        Spacer(modifier = Modifier.height(8.dp))

        // Timeouts Config Card
        Card(
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, Border, RoundedCornerShape(12.dp)),
            colors = CardDefaults.cardColors(containerColor = CardBg),
            shape = RoundedCornerShape(12.dp)
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                TimeoutConfigRow(label = "Level 1 Contact Timeout", value = level1Timeout, onValueChange = { level1Timeout = it })
                TimeoutConfigRow(label = "Level 2 Contact Timeout", value = level2Timeout, onValueChange = { level2Timeout = it })
                TimeoutConfigRow(label = "Level 3 Contact Timeout", value = level3Timeout, onValueChange = { level3Timeout = it })
            }
        }

        Spacer(modifier = Modifier.height(24.dp))

        Text(
            text = "REORDER CONTACT PRIORITY",
            style = MaterialTheme.typography.labelLarge.copy(color = TextPrimary.copy(alpha = 0.5f))
        )
        Text(
            text = "Use arrows to rank contacts. High priority contacts are alerted first.",
            style = MaterialTheme.typography.bodySmall.copy(color = TextMuted)
        )
        Spacer(modifier = Modifier.height(12.dp))

        when (val state = uiState) {
            is ContactsUiState.Loading -> Box(modifier = Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = SafeRed) }
            is ContactsUiState.Error -> Text("Failed to load contacts", color = SafeRed)
            is ContactsUiState.Success -> {
                val contacts = remember(state.contacts) { mutableStateListOf(*state.contacts.toTypedArray()) }

                Box(modifier = Modifier.weight(1f)) {
                    LazyColumn(
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                        modifier = Modifier.fillMaxSize()
                    ) {
                        itemsIndexed(contacts) { index, contact ->
                            PriorityContactItem(
                                contact = contact,
                                onMoveUp = if (index > 0) {
                                    {
                                        val temp = contacts[index]
                                        contacts[index] = contacts[index - 1]
                                        contacts[index - 1] = temp
                                    }
                                } else null,
                                onMoveDown = if (index < contacts.size - 1) {
                                    {
                                        val temp = contacts[index]
                                        contacts[index] = contacts[index + 1]
                                        contacts[index + 1] = temp
                                    }
                                } else null
                            )
                        }
                    }
                }

                Spacer(modifier = Modifier.height(16.dp))

                PrimaryButton(
                    text = "SAVE PRIORITY ORDER",
                    onClick = {
                        val orderedIds = contacts.map { it.id }
                        viewModel.updatePriorities(orderedIds)
                        viewModel.updateEscalationTimeouts(level1Timeout, level2Timeout, level3Timeout) {
                            Toast.makeText(context, "Priority order and timeouts saved successfully", Toast.LENGTH_SHORT).show()
                            onNavigateBack()
                        }
                    }
                )
            }
        }
    }
}

@Composable
fun TimeoutConfigRow(
    label: String,
    value: Int,
    onValueChange: (Int) -> Unit
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(text = label, style = MaterialTheme.typography.bodyMedium.copy(color = Color.White))
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            IconButton(
                onClick = { if (value > 1) onValueChange(value - 1) },
                colors = IconButtonDefaults.iconButtonColors(containerColor = CardBgSecondary)
            ) {
                Text("-", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 20.sp)
            }
            Text(
                text = "${value}m",
                style = MaterialTheme.typography.bodyLarge.copy(color = SafeRed, fontWeight = FontWeight.Bold)
            )
            IconButton(
                onClick = { if (value < 20) onValueChange(value + 1) },
                colors = IconButtonDefaults.iconButtonColors(containerColor = CardBgSecondary)
            ) {
                Text("+", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 20.sp)
            }
        }
    }
}

@Composable
fun PriorityContactItem(
    contact: ContactResponse,
    onMoveUp: (() -> Unit)?,
    onMoveDown: (() -> Unit)?
) {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .background(CardBg, RoundedCornerShape(10.dp))
            .border(1.dp, Border, RoundedCornerShape(10.dp))
            .padding(12.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column {
                Text(text = contact.contactName, style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.Bold, color = Color.White))
                Text(text = contact.contactPhone ?: "", style = MaterialTheme.typography.bodySmall.copy(color = TextMuted))
            }
            Row {
                IconButton(
                    onClick = { onMoveUp?.invoke() },
                    enabled = onMoveUp != null
                ) {
                    Icon(imageVector = Icons.Default.ArrowUpward, contentDescription = null, tint = if (onMoveUp != null) SafeRed else TextMuted)
                }
                IconButton(
                    onClick = { onMoveDown?.invoke() },
                    enabled = onMoveDown != null
                ) {
                    Icon(imageVector = Icons.Default.ArrowDownward, contentDescription = null, tint = if (onMoveDown != null) SafeRed else TextMuted)
                }
            }
        }
    }
}
