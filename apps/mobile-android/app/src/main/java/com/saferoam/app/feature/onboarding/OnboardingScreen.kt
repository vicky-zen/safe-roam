package com.saferoam.app.feature.onboarding

import com.saferoam.app.core.ui.AppLayout

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.core.ui.TextButtonCustom
import com.saferoam.app.feature.auth.AuthViewModel
import com.saferoam.app.theme.*
import kotlinx.coroutines.launch

data class OnboardingPage(
    val title: String,
    val description: String
)

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun OnboardingScreen(
    viewModel: AuthViewModel,
    onNavigateToLogin: () -> Unit
) {
    val pages = listOf(
        OnboardingPage(
            title = "Passive Monitoring",
            description = "SafeRoam watch over your journey quietly, so you don't have to worry about the route."
        ),
        OnboardingPage(
            title = "Trusted Contacts",
            description = "Your safety network is alerted instantly, but only when it truly matters."
        ),
        OnboardingPage(
            title = "Community Map",
            description = "Navigate safely with crowd-sourced hazard zones and live updates from your community."
        ),
        OnboardingPage(
            title = "Your Safety, Your Control",
            description = "Your location is encrypted and only shared when a journey starts or an emergency triggers."
        )
    )

    val pagerState = rememberPagerState(pageCount = { pages.size })
    val scope = rememberCoroutineScope()

    val onFinish = {
        viewModel.completeOnboarding()
        onNavigateToLogin()
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Background)
            .padding(24.dp)
            ) {
        // Skip Button
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.End
        ) {
            if (pagerState.currentPage < pages.size - 1) {
                TextButtonCustom(
                    text = "Skip",
                    onClick = onFinish,
                    color = TextPrimary.copy(alpha = 0.6f)
                )
            } else {
                Spacer(modifier = Modifier.height(48.dp))
            }
        }

        // Pager View
        HorizontalPager(
            state = pagerState,
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
        ) { page ->
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 16.dp)
            ) {
                // Main Illustration Card with rounded corners
                Box(
                    modifier = Modifier
                        .fillMaxWidth(0.82f)
                        .aspectRatio(1f)
                        .clip(RoundedCornerShape(32.dp))
                        .background(CardBg)
                        .border(1.dp, Border, RoundedCornerShape(32.dp))
                        .padding(24.dp),
                    contentAlignment = Alignment.Center
                ) {
                    when (page) {
                        0 -> PassiveMonitoringGraphic()
                        1 -> TrustedContactsGraphic()
                        2 -> CommunityMapGraphic()
                        3 -> SafetyControlGraphic()
                    }
                }

                Spacer(modifier = Modifier.height(40.dp))

                Text(
                    text = pages[page].title,
                    style = MaterialTheme.typography.headlineLarge.copy(
                        fontWeight = FontWeight.Bold,
                        color = Color.White,
                        fontSize = 28.sp
                    ),
                    textAlign = TextAlign.Center
                )
                
                Spacer(modifier = Modifier.height(16.dp))
                
                Text(
                    text = pages[page].description,
                    style = MaterialTheme.typography.bodyLarge.copy(
                        color = TextPrimary.copy(alpha = 0.7f),
                        fontSize = 15.sp,
                        lineHeight = 22.sp
                    ),
                    textAlign = TextAlign.Center,
                    modifier = Modifier.padding(horizontal = 12.dp)
                )
            }
        }

        // Bottom Controls
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier.fillMaxWidth()
        ) {
            // Pill Page Indicators (Active is elongated)
            Row(
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.padding(bottom = 32.dp)
            ) {
                repeat(pages.size) { index ->
                    val isSelected = pagerState.currentPage == index
                    Box(
                        modifier = Modifier
                            .padding(horizontal = 4.dp)
                            .height(6.dp)
                            .width(if (isSelected) 20.dp else 6.dp)
                            .clip(CircleShape)
                            .background(if (isSelected) SafeRed else TextPrimary.copy(alpha = 0.2f))
                    )
                }
            }

            // Single capsule button
            Button(
                onClick = {
                    if (pagerState.currentPage == pages.size - 1) {
                        onFinish()
                    } else {
                        scope.launch {
                            pagerState.animateScrollToPage(pagerState.currentPage + 1)
                        }
                    }
                },
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = if (pagerState.currentPage == pages.size - 1) SafeRed else CardBgSecondary,
                    contentColor = Color.White
                ),
                shape = RoundedCornerShape(26.dp)
            ) {
                Text(
                    text = if (pagerState.currentPage == pages.size - 1) "Get Started" else "Next",
                    style = MaterialTheme.typography.titleMedium.copy(
                        fontWeight = FontWeight.Bold,
                        color = Color.White,
                        fontSize = 15.sp
                    )
                )
            }
        }
    }
}

// ── CUSTOM VECTOR GRAPHICS ───────────────────────────────────────────────────

@Composable
fun PassiveMonitoringGraphic(modifier: Modifier = Modifier) {
    Canvas(modifier = modifier.fillMaxSize()) {
        val width = size.width
        val height = size.height
        val centerX = width / 2f
        val centerY = height / 2f

        // Concentric dashed circles
        val circlesRadii = floatArrayOf(width * 0.14f, width * 0.24f, width * 0.34f)
        circlesRadii.forEach { r ->
            drawCircle(
                color = Color.White.copy(alpha = 0.12f),
                radius = r,
                center = Offset(centerX, centerY),
                style = Stroke(
                    width = 1.2.dp.toPx(),
                    pathEffect = PathEffect.dashPathEffect(floatArrayOf(10f, 10f), 0f)
                )
            )
        }

        // Horizontal wave path passing through central dot
        val wavePath = Path().apply {
            moveTo(width * 0.12f, height * 0.44f)
            cubicTo(
                width * 0.32f, height * 0.20f,
                width * 0.44f, height * 0.5f,
                centerX, centerY
            )
            cubicTo(
                width * 0.56f, height * 0.5f,
                width * 0.68f, height * 0.80f,
                width * 0.88f, height * 0.56f
            )
        }
        drawPath(
            path = wavePath,
            color = Color.White.copy(alpha = 0.85f),
            style = Stroke(
                width = 2.dp.toPx(),
                cap = StrokeCap.Round
            )
        )

        // Center dot
        drawCircle(
            color = SafeRed,
            radius = 6.dp.toPx(),
            center = Offset(centerX, centerY)
        )
    }
}

@Composable
fun TrustedContactsGraphic(modifier: Modifier = Modifier) {
    Canvas(modifier = modifier.fillMaxSize()) {
        val width = size.width
        val height = size.height
        val centerX = width / 2f
        val centerY = height / 2f

        // Three overlapping Venn circles
        val r = width * 0.16f
        val dist = r * 0.72f

        val topCenter = Offset(centerX, centerY - dist * 0.58f)
        val bottomLeftCenter = Offset(centerX - dist * 0.5f, centerY + dist * 0.29f)
        val bottomRightCenter = Offset(centerX + dist * 0.5f, centerY + dist * 0.29f)

        drawCircle(
            color = Color.White.copy(alpha = 0.7f),
            radius = r,
            center = topCenter,
            style = Stroke(width = 1.5.dp.toPx())
        )
        drawCircle(
            color = Color.White.copy(alpha = 0.7f),
            radius = r,
            center = bottomLeftCenter,
            style = Stroke(width = 1.5.dp.toPx())
        )
        drawCircle(
            color = Color.White.copy(alpha = 0.7f),
            radius = r,
            center = bottomRightCenter,
            style = Stroke(width = 1.5.dp.toPx())
        )

        // Overlap highlighted dot
        drawCircle(
            color = SafeRed,
            radius = 5.dp.toPx(),
            center = Offset(centerX, centerY)
        )
        drawCircle(
            color = SafeRed.copy(alpha = 0.25f),
            radius = 11.dp.toPx(),
            center = Offset(centerX, centerY)
        )
    }
}

@Composable
fun CommunityMapGraphic(modifier: Modifier = Modifier) {
    Canvas(modifier = modifier.fillMaxSize()) {
        val width = size.width
        val height = size.height
        val centerX = width / 2f
        val centerY = height / 2f

        val gridStart = width * 0.22f
        val gridEnd = width * 0.78f
        val gridStep = (gridEnd - gridStart) / 3f

        // Draw 4x4 Grid
        for (i in 0..3) {
            val x = gridStart + i * gridStep
            drawLine(
                color = Color.White.copy(alpha = 0.12f),
                start = Offset(x, height * 0.22f),
                end = Offset(x, height * 0.78f),
                strokeWidth = 1.dp.toPx()
            )
        }
        for (i in 0..3) {
            val y = height * 0.22f + i * gridStep
            drawLine(
                color = Color.White.copy(alpha = 0.12f),
                start = Offset(width * 0.22f, y),
                end = Offset(width * 0.78f, y),
                strokeWidth = 1.dp.toPx()
            )
        }

        // Central Map Marker
        val pinRadius = width * 0.1f
        val pinCenterY = centerY - pinRadius * 0.2f

        val pinPath = Path().apply {
            moveTo(centerX, pinCenterY + pinRadius * 1.8f)
            cubicTo(
                centerX - pinRadius * 1.3f, pinCenterY + pinRadius * 0.8f,
                centerX - pinRadius, pinCenterY + pinRadius * 0.1f,
                centerX - pinRadius, pinCenterY
            )
            arcTo(
                rect = Rect(
                    left = centerX - pinRadius,
                    top = pinCenterY - pinRadius,
                    right = centerX + pinRadius,
                    bottom = pinCenterY + pinRadius
                ),
                startAngleDegrees = 180f,
                sweepAngleDegrees = 180f,
                forceMoveTo = false
            )
            cubicTo(
                centerX + pinRadius, pinCenterY + pinRadius * 0.1f,
                centerX + pinRadius * 1.3f, pinCenterY + pinRadius * 0.8f,
                centerX, pinCenterY + pinRadius * 1.8f
            )
            close()
        }

        drawPath(
            path = pinPath,
            color = SafeRed
        )

        drawCircle(
            color = CardBg,
            radius = pinRadius * 0.35f,
            center = Offset(centerX, pinCenterY)
        )
    }
}

@Composable
fun SafetyControlGraphic(modifier: Modifier = Modifier) {
    Canvas(modifier = modifier.fillMaxSize()) {
        val width = size.width
        val height = size.height
        val cx = width / 2f
        val cy = height / 2f

        val w = width * 0.16f
        val h = height * 0.2f

        // Classic security shield outline
        val shieldPath = Path().apply {
            moveTo(cx - w, cy - h)
            cubicTo(
                cx - w * 0.5f, cy - h * 1.15f,
                cx + w * 0.5f, cy - h * 1.15f,
                cx + w, cy - h
            )
            lineTo(cx + w, cy + h * 0.2f)
            cubicTo(
                cx + w, cy + h * 0.75f,
                cx, cy + h * 1.05f,
                cx, cy + h * 1.15f
            )
            cubicTo(
                cx, cy + h * 1.05f,
                cx - w, cy + h * 0.75f,
                cx - w, cy + h * 0.2f
            )
            lineTo(cx - w, cy - h)
            close()
        }

        drawPath(
            path = shieldPath,
            color = Color.White.copy(alpha = 0.85f),
            style = Stroke(
                width = 2.dp.toPx(),
                cap = StrokeCap.Round,
                join = StrokeJoin.Round
            )
        )

        // Center cross "+" symbol
        val crossSize = 10.dp.toPx()
        drawLine(
            color = SafeRed,
            start = Offset(cx - crossSize, cy),
            end = Offset(cx + crossSize, cy),
            strokeWidth = 2.dp.toPx(),
            cap = StrokeCap.Round
        )
        drawLine(
            color = SafeRed,
            start = Offset(cx, cy - crossSize),
            end = Offset(cx, cy + crossSize),
            strokeWidth = 2.dp.toPx(),
            cap = StrokeCap.Round
        )
    }
}
