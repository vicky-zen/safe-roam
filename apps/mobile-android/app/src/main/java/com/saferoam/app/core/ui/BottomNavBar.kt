package com.saferoam.app.core.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Map
import androidx.compose.material.icons.filled.People
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import com.saferoam.app.core.navigation.Screen
import com.saferoam.app.theme.*

@Composable
fun BottomNavBar(
    currentRoute: String?,
    onNavigate: (Screen) -> Unit,
    modifier: Modifier = Modifier
) {
    Box(
        modifier = modifier
            .fillMaxWidth()
            .background(MaterialTheme.colorScheme.surface.copy(alpha = 0.98f))
            .border(1.dp, MaterialTheme.colorScheme.outlineVariant)
            .navigationBarsPadding()
    ) {
        Row(
            modifier = Modifier
                .align(Alignment.Center)
                .widthIn(max = AppContentWidth.Screen)
                .fillMaxWidth()
                .heightIn(min = 64.dp)
                .padding(horizontal = AppSpacing.Space8),
            horizontalArrangement = Arrangement.SpaceAround,
            verticalAlignment = Alignment.CenterVertically
        ) {
            // 1. Home
            BottomNavItem(
                icon = Icons.Default.Home,
                label = "Home",
                active = currentRoute == Screen.Home.route,
                onClick = { onNavigate(Screen.Home) },
                modifier = Modifier.weight(1f)
            )

            // 2. Contacts
            BottomNavItem(
                icon = Icons.Default.People,
                label = "Contacts",
                active = currentRoute == Screen.Contacts.route,
                onClick = { onNavigate(Screen.Contacts) },
                modifier = Modifier.weight(1f)
            )

            // 3. SOS (Center Prominent Accent Tab)
            Box(
                modifier = Modifier
                    .weight(1.2f)
                    .fillMaxHeight()
                    .clickable { onNavigate(Screen.SosDashboard) },
                contentAlignment = Alignment.Center
            ) {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(2.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .size(40.dp)
                            .clip(CircleShape)
                            .background(SafeRed)
                            .border(1.dp, Color.White.copy(alpha = 0.3f), CircleShape),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = Icons.Default.Warning,
                            contentDescription = "SOS",
                            tint = Color.White,
                            modifier = Modifier.size(AppIconSize.Small)
                        )
                    }
                    Text(
                        text = "SOS",
                        style = MaterialTheme.typography.labelSmall,
                        color = SafeRed,
                        maxLines = 1
                    )
                }
            }

            // 4. Community Map (Labeled Community)
            BottomNavItem(
                icon = Icons.Default.Map,
                label = "Community",
                active = currentRoute == Screen.SafetyMap.route,
                onClick = { onNavigate(Screen.SafetyMap) },
                modifier = Modifier.weight(1f)
            )

            // 5. Profile
            BottomNavItem(
                icon = Icons.Default.Person,
                label = "Profile",
                active = currentRoute == Screen.Profile.route,
                onClick = { onNavigate(Screen.Profile) },
                modifier = Modifier.weight(1f)
            )
        }
    }
}

@Composable
private fun BottomNavItem(
    icon: ImageVector,
    label: String,
    active: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Column(
        modifier = modifier
            .fillMaxHeight()
            .clickable { onClick() },
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        Box(
            modifier = Modifier
                .size(width = 36.dp, height = 28.dp)
                .clip(RoundedCornerShape(AppRadius.Full))
                .background(if (active) MaterialTheme.colorScheme.primaryContainer else Color.Transparent),
            contentAlignment = Alignment.Center
        ) {
            Icon(
                imageVector = icon,
                contentDescription = label,
                tint = if (active) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(AppIconSize.Medium)
            )
        }
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall,
            color = if (active) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1
        )
    }
}
