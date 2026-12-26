@file:OptIn(ExperimentalAnimationApi::class, ExperimentalLayoutApi::class)

package com.saferoam.app.feature.splash

import androidx.compose.animation.ExperimentalAnimationApi
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.saferoam.app.feature.auth.AuthViewModel
import com.saferoam.app.theme.*
import kotlinx.coroutines.delay

@Composable
fun SplashScreen(
    viewModel: AuthViewModel,
    onNavigateToOnboarding: () -> Unit,
    onNavigateToLogin: () -> Unit,
    onNavigateToHome: () -> Unit
) {
    var animationFinished by remember { mutableStateOf(false) }

    LaunchedEffect(animationFinished) {
        if (animationFinished) {
            viewModel.checkLoginStatus { isLoggedIn ->
                if (isLoggedIn) {
                    onNavigateToHome()
                } else {
                    viewModel.onboardingCompleteState.value.let { completed ->
                        if (completed) onNavigateToLogin() else onNavigateToOnboarding()
                    }
                }
            }
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(
                brush = Brush.verticalGradient(
                    colors = listOf(
                        Background,
                        Background.copy(red = 0.08f, green = 0.06f, blue = 0.06f)
                    )
                )
            ),
        contentAlignment = Alignment.Center
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
            modifier = Modifier.wrapContentSize()
        ) {
            SplashAnimationScreen(
                modifier = Modifier.size(220.dp),
                onFinished = {
                    animationFinished = true
                }
            )
            
            Spacer(modifier = Modifier.height(16.dp))
            
            Text(
                text = buildAnnotatedString {
                    withStyle(SpanStyle(color = Color.White)) { append("Safe") }
                    withStyle(SpanStyle(color = Color(0xFFD9303F))) { append("Roam") }
                },
                fontSize = 44.sp,
                fontWeight = FontWeight.Bold
            )
        }
    }
}

@Composable
fun SplashAnimationScreen(
    modifier: Modifier = Modifier,
    onFinished: () -> Unit = {}
) {
    val progress = remember { androidx.compose.animation.core.Animatable(0f) }
    var showFinalPin by remember { mutableStateOf(false) }

    val logoTopPath = remember {
        PathParser().parsePathString("M834.84 548.63c-34.2-39.95-82.6-67.45-135.37-74.22-79.51-1-259.81 2.02-289-1.21-48.08-13.36-53.83-79.26-9.21-100.81 2.84-1.56 9.23-3.78 11.42-4.07 22.92-.07 450.67.02 470.97-.03.34-.03.6-.26.86-1.05 3.92-20.48 4.09-44.09 1.45-64.94-12.89-105.88-103.92-190.06-212.41-191.75-95.5-.54-247.36.2-340.82-.09-98.24 9.15-179.11 87.33-193.68 184.14-14.09 85.25 26.11 174.77 99.62 220.43 33.58 21.57 75.69 33.9 117.45 33.65 20.52-.03 236.58.02 312.68 0 68.4-.55 127.42 52.57 139.91 118.12.69 3.04 1.71 6.21 4.04 8.16 2.12 1.89 5.49 2.72 8.44 3.18 21.49 3.19 41.2 11.61 58.02 23.97 1.03.72 2 1.35 2.89 1.8 1.63.83 2.91.97 3.77.19 1.31-1.06 1.64-4.93 1.65-7.26.25-11.06-.33-22.23-1.7-33.03-5.33-42.71-23.5-83.14-50.86-115.04l-.13-.16Zm-526-179.14c-10.33 22.63-13.69 48.76-9.75 73.27.68 4.3 1.59 8.57 2.7 12.77.46 1.87 1.2 4.39 1.05 5.95-.33 4.11-5.92.93-8.29-.15-23.79-11.78-43.84-30.08-57.88-52.61-55.73-88.86.44-209.13 106.26-219.75 5.99-.55 10.32-.78 15.28-.81 80.71-.04 292.67.03 315.26 0 62.34-.71 118.43 41.31 136.61 99.49.95 2.95 1.93 5.73.82 5.88-19.28.05-280.31-.02-353.98 0h-20.46c-55.71-3.35-104.96 26.18-127.54 75.76l-.09.19Z").toPath()
    }

    val logoBottomPath = remember {
        PathParser().parsePathString("M719.56 905.95c.72.68 1.05 1.05 1.03 1.22 0 .09-.11.13-.27.14-3.48.02-18.94 0-41.83 0-110.3-1.26-335.09 2.71-363.9-1.89-94.43-17.03-167.79-96.68-177.15-191.68-2.04-19.01-1.4-40.3 1.9-58.75.3-1.3.56-1.74.91-1.81 18.44-.13 383.84.04 501.39-.02 3.42.04 7.94.84 11.59 1.91 38.49 11.59 35.97 65.33-3.41 73.13-87.09 2.55-392.82.03-429.5.92-.28.05-.42.26-.38.85.05.9.57 2.82 1.43 5.56 16.49 53.69 65.71 94.27 122.53 99.03 86.27.65 307.68-1.23 331.09.65 8.28 28.44 21.86 51.7 44.49 70.68l.07.07Z").toPath()
    }

    val pinPath = remember {
        PathParser().parsePathString("M865.28,748.45c-14.93,-14.68,-35.17,-23.01,-55.95,-22.07c-23.66,-0.06,-46.37,12.55,-59.86,31.85c-36.52,53.36,11.7,118.39,55.12,151.62c2.13,1.69,4.82,3.49,7.32,3.75c2.83,0.37,5.56,-1.2,7.78,-3.07c16.3,-14.15,33.45,-32.27,46.31,-52.06c23.04,-33.81,31.33,-78.18,-0.56,-109.86l-0.16,-0.16ZM833.87,820.15c-27.2,32.01,-72.07,-13.23,-40.04,-40.64c16.46,-13.33,41.47,-2.73,45.55,17.29c1.72,7.36,-0.06,16.8,-5.36,23.15l-0.15,0.19Z").toPath()
    }

    val motionPath = remember {
        PathParser().parsePathString(
            """
M348.23 463.52
s-41.87-104.04 54.13-131.69
h443.23
s41.06-99.39-125-178.67
l-410.15-5.73
s-138.9 14.94-138.9 183.45
S338.01 512 338.01 512
l397.58 7.86
S859.34 597.41 846.6 711.8
c0 0-13.28 113.23-171.57 162.38
l-387.83-8.93
s-140.17-69.7-100.34-176.94
l452.43 1.02
L811.91 913.6
"""
        ).toPath()
    }

    val measure = remember { androidx.compose.ui.graphics.PathMeasure() }
    val topMeasure = remember { androidx.compose.ui.graphics.PathMeasure() }
    val bottomMeasure = remember { androidx.compose.ui.graphics.PathMeasure() }

    val (topLength, bottomLength) = remember(logoTopPath, logoBottomPath) {
        topMeasure.setPath(logoTopPath, false)
        bottomMeasure.setPath(logoBottomPath, false)
        Pair(topMeasure.length, bottomMeasure.length)
    }

    val animatorsEnabled = remember {
        runCatching { android.animation.ValueAnimator.areAnimatorsEnabled() }.getOrDefault(true)
    }

    LaunchedEffect(animatorsEnabled) {
        if (!animatorsEnabled) {
            progress.snapTo(1f)
            showFinalPin = true
            onFinished()
            return@LaunchedEffect
        }
        progress.animateTo(
            targetValue = 1f,
            animationSpec = androidx.compose.animation.core.tween(
                durationMillis = 3000
            )
        )
        showFinalPin = true
        delay(500)
        onFinished()
    }

    measure.setPath(motionPath, false)
    val distance = measure.length * progress.value
    val pinPosition = measure.getPosition(distance)
    val wobble = (kotlin.math.sin(progress.value * 18f) * 20f)

    Box(
        modifier = modifier,
        contentAlignment = Alignment.Center
    ) {
        Canvas(
            modifier = Modifier.fillMaxSize()
        ) {
            val logoBounds = Rect(50f, 50f, 900f, 920f)
            val scaleX = size.width / logoBounds.width
            val scaleY = size.height / logoBounds.height
            val scaleVal = minOf(scaleX, scaleY) * 0.85f
            
            val dx = (size.width - logoBounds.width * scaleVal) / 2f - logoBounds.left * scaleVal
            val dy = (size.height - logoBounds.height * scaleVal) / 2f - logoBounds.top * scaleVal

            translate(left = dx, top = dy) {
                scale(scaleVal, pivot = Offset.Zero) {
                    val progressVal = progress.value
                    val fillAlpha = if (progressVal > 0.6f) ((progressVal - 0.6f) / 0.4f).coerceIn(0f, 1f) else 0f
                    val strokeAlpha = if (progressVal < 0.9f) 1f else ((1f - progressVal) / 0.1f).coerceIn(0f, 1f)

                    if (strokeAlpha > 0f) {
                        val strokeWidth = 5f / scaleVal // Maintain visual stroke thickness
                        if (topLength > 0f) {
                            drawPath(
                                path = logoTopPath,
                                color = Color(0xFFD9303F).copy(alpha = strokeAlpha),
                                style = Stroke(
                                    width = strokeWidth,
                                    pathEffect = PathEffect.dashPathEffect(
                                        intervals = floatArrayOf(topLength, topLength),
                                        phase = topLength * (1f - (progressVal / 0.8f).coerceAtMost(1f))
                                    )
                                )
                            )
                        }
                        if (bottomLength > 0f) {
                            drawPath(
                                path = logoBottomPath,
                                color = Color(0xFFD9303F).copy(alpha = strokeAlpha),
                                style = Stroke(
                                    width = strokeWidth,
                                    pathEffect = PathEffect.dashPathEffect(
                                        intervals = floatArrayOf(bottomLength, bottomLength),
                                        phase = bottomLength * (1f - (progressVal / 0.8f).coerceAtMost(1f))
                                    )
                                )
                            )
                        }
                    }

                    if (fillAlpha > 0f) {
                        drawPath(
                            path = logoTopPath,
                            color = Color(0xFFD9303F).copy(alpha = fillAlpha)
                        )
                        drawPath(
                            path = logoBottomPath,
                            color = Color(0xFFD9303F).copy(alpha = fillAlpha)
                        )
                    }

                    if (showFinalPin) {
                        drawPath(
                            path = pinPath,
                            color = Color(0xFFD9303F)
                        )
                    } else {
                        rotate(
                            degrees = wobble,
                            pivot = pinPosition
                        ) {
                            drawMovingPin(pinPosition, pinPath)
                        }
                    }
                }
            }
        }
    }
}

private fun DrawScope.drawMovingPin(
    center: Offset,
    pinPath: Path
) {
    translate(left = center.x - 811.91f, top = center.y - 913.6f) {
        drawPath(
            path = pinPath,
            color = Color(0xFFD9303F)
        )
    }
}
