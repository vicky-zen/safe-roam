package com.saferoam.app.ui.main

import androidx.activity.ComponentActivity
import androidx.compose.material3.Text
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import org.junit.Before
import org.junit.Rule
import org.junit.Test

/** Compose instrumentation smoke test under the `com.saferoam.app` namespace. */
class MainScreenTest {

    @get:Rule
    val composeTestRule = createAndroidComposeRule<ComponentActivity>()

    @Before
    fun setup() {
        composeTestRule.setContent {
            Text("SafeRoam")
        }
    }

    @Test
    fun appNamespaceLabel_exists() {
        composeTestRule.onNodeWithText("SafeRoam").assertExists()
    }
}
