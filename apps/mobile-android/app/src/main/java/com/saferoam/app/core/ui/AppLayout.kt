package com.saferoam.app.core.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp

/**
 * AppLayout provides a standardized, unified layout scaffold for all screens in the application.
 * It enforces safe area insets centrally, ensuring no double-padding or overlapping with system bars.
 * It provides dedicated slots for a top bar, a bottom bar, and crucially, a bottom action area
 * that is anchored to the bottom of the screen (above the navigation bar) and does not scroll with content.
 */
@Composable
fun AppLayout(
    modifier: Modifier = Modifier,
    title: String? = null,
    onBackClick: (() -> Unit)? = null,
    topBar: @Composable () -> Unit = {
        if (title != null) {
            AppToolbar(title = title, onBackClick = onBackClick)
        }
    },
    bottomBar: @Composable () -> Unit = {},
    bottomAction: @Composable (ColumnScope.() -> Unit)? = null,
    floatingActionButton: @Composable () -> Unit = {},
    isLoading: Boolean = false,
    error: String? = null,
    onRetry: (() -> Unit)? = null,
    containerColor: Color = MaterialTheme.colorScheme.background,
    content: @Composable (PaddingValues) -> Unit
) {
    Scaffold(
        modifier = modifier.fillMaxSize().imePadding(),
        topBar = topBar,
        floatingActionButton = floatingActionButton,
        bottomBar = {
            Column(modifier = Modifier.fillMaxWidth()) {
                if (bottomAction != null) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 24.dp, vertical = 16.dp),
                        content = bottomAction
                    )
                }
                bottomBar()
            }
        },
        containerColor = containerColor,
        contentWindowInsets = WindowInsets.safeDrawing // Automatically handles safe area (status + nav bars)
    ) { innerPadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
        ) {
            if (isLoading) {
                AppLoadingState()
            } else if (error != null) {
                AppEmptyState(
                    title = "Something went wrong",
                    description = error,
                    icon = Icons.Default.Warning,
                    actionText = onRetry?.let { "Retry" },
                    onActionClick = onRetry ?: {}
                )
            } else {
                content(PaddingValues(0.dp))
            }
        }
    }
}
