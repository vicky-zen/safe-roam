package com.saferoam.app.feature.evidence

import android.app.Activity
import android.media.MediaRecorder
import android.widget.Toast
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import android.provider.MediaStore
import android.net.Uri
import android.content.Intent
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.NoteAdd
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.PictureAsPdf
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material.icons.filled.CameraAlt
import androidx.compose.material.icons.filled.Cached
import androidx.compose.material.icons.filled.Videocam
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.hilt.navigation.compose.hiltViewModel
import com.saferoam.app.core.permission.*
import com.saferoam.app.core.ui.*
import com.saferoam.app.core.ui.AppLayout
import com.saferoam.app.data.remote.dto.EvidenceResponse
import com.saferoam.app.theme.*
import java.io.File
import java.util.concurrent.Executors

@Composable
fun EvidenceJournalScreen(
    viewModel: EvidenceViewModel,
    permissionViewModel: PermissionViewModel = hiltViewModel(),
    onNavigateBack: () -> Unit
) {
    val context = LocalContext.current
    val uiState by viewModel.uiState.collectAsState()

    var showCameraPreview by remember { mutableStateOf(false) }

    var showTextDialog by remember { mutableStateOf(false) }
    var entryTitle by remember { mutableStateOf("") }
    var entryContent by remember { mutableStateOf("") }

    var isRecording by remember { mutableStateOf(false) }
    var mediaRecorder by remember { mutableStateOf<MediaRecorder?>(null) }
    var audioFile by remember { mutableStateOf<File?>(null) }

    val videoCaptureLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == Activity.RESULT_OK) {
            val videoUri: Uri? = result.data?.data
            if (videoUri != null) {
                try {
                    val inputStream = context.contentResolver.openInputStream(videoUri)
                    val tempFile = File(context.cacheDir, "saferoam_video_${System.currentTimeMillis()}.mp4")
                    inputStream?.use { input ->
                        tempFile.outputStream().use { output ->
                            input.copyTo(output)
                        }
                    }
                    viewModel.uploadVideoEvidence("Video Statement - ${System.currentTimeMillis()}", tempFile)
                    Toast.makeText(context, "Uploading evidence video...", Toast.LENGTH_SHORT).show()
                } catch (e: Exception) {
                    Toast.makeText(context, "Failed to process video file", Toast.LENGTH_SHORT).show()
                }
            } else {
                Toast.makeText(context, "No video data captured", Toast.LENGTH_SHORT).show()
            }
        }
    }

    LaunchedEffect(Unit) {
        viewModel.fetchEvidence()
    }

    LaunchedEffect(uiState) {
        if (uiState is EvidenceUiState.PdfExported) {
            val url = (uiState as EvidenceUiState.PdfExported).downloadUrl
            Toast.makeText(context, "Journal Exported!\nDownload: $url", Toast.LENGTH_LONG).show()
            viewModel.resetState()
        }
    }

    if (showCameraPreview) {
        CameraPreviewFlow(
            onCapture = { photoFile ->
                showCameraPreview = false
                viewModel.uploadPhotoEvidence("Camera Evidence - ${System.currentTimeMillis()}", photoFile)
                Toast.makeText(context, "Uploading evidence photo...", Toast.LENGTH_SHORT).show()
            },
            onClose = {
                showCameraPreview = false
            }
        )
    } else {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(Background)
                .padding(18.dp)
                ) {
            

            Spacer(modifier = Modifier.height(16.dp))

            // Record Bar
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Button(
                    onClick = {
                        if (isRecording) {
                            // Stop recording
                            try {
                                mediaRecorder?.apply {
                                    stop()
                                    release()
                                }
                                mediaRecorder = null
                                isRecording = false
                                audioFile?.let { file ->
                                    viewModel.uploadAudioEvidence("Voice Statement - ${System.currentTimeMillis()}", file)
                                    Toast.makeText(context, "Audio statement saved securely!", Toast.LENGTH_SHORT).show()
                                }
                            } catch (e: Exception) {
                                Toast.makeText(context, "Stop recording failed", Toast.LENGTH_SHORT).show()
                            }
                        } else {
                            // Start recording
                            permissionViewModel.checkAndRequestPermission(
                                AppPermission.Microphone,
                                activity = context.findActivity()
                            ) { result ->
                                if (result is PermissionResult.Granted) {
                                    try {
                                        val file = File(context.cacheDir, "saferoam_voice_${System.currentTimeMillis()}.mp4")
                                        audioFile = file
                                        mediaRecorder = MediaRecorder().apply {
                                            setAudioSource(MediaRecorder.AudioSource.MIC)
                                            setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
                                            setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
                                            setOutputFile(file.absolutePath)
                                            prepare()
                                            start()
                                        }
                                        isRecording = true
                                    } catch (e: Exception) {
                                        Toast.makeText(context, "Failed to start recording device", Toast.LENGTH_SHORT).show()
                                    }
                                } else {
                                    Toast.makeText(context, "Microphone permission is required to record statements.", Toast.LENGTH_SHORT).show()
                                }
                            }
                        }
                    },
                    modifier = Modifier
                        .weight(1f)
                        .height(52.dp),
                    shape = RoundedCornerShape(12.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = if (isRecording) SafeRed else CardBgSecondary)
                ) {
                    Icon(
                        imageVector = if (isRecording) Icons.Default.Stop else Icons.Default.Mic,
                        contentDescription = null,
                        tint = TextPrimary
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        text = if (isRecording) "STOP STATEMENT" else "RECORD STATEMENT",
                        color = TextPrimary,
                        fontWeight = FontWeight.Bold
                    )
                }

                Button(
                    onClick = { showTextDialog = true },
                    modifier = Modifier
                        .weight(1f)
                        .height(52.dp),
                    shape = RoundedCornerShape(12.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = CardBgSecondary)
                ) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Filled.NoteAdd,
                        contentDescription = null,
                        tint = TextPrimary
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        text = "ADD TEXT ENTRY",
                        color = TextPrimary,
                        fontWeight = FontWeight.Bold
                    )
                }
            }

            Spacer(modifier = Modifier.height(24.dp))

            var isRefreshing by remember { mutableStateOf(false) }
            LaunchedEffect(uiState) {
                if (uiState !is EvidenceUiState.Loading) {
                    isRefreshing = false
                }
            }

            // Main List
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
            ) {
                SafePullToRefresh(
                    isRefreshing = isRefreshing,
                    onRefresh = {
                        isRefreshing = true
                        viewModel.fetchEvidence()
                    }
                ) {
                    when (val state = uiState) {
                        is EvidenceUiState.Loading -> {
                            if (!isRefreshing) {
                                LoadingView()
                            } else {
                                val entries = (viewModel.uiState.value as? EvidenceUiState.Success)?.entries ?: emptyList()
                                EvidenceList(entries = entries)
                            }
                        }
                        is EvidenceUiState.Error -> {
                            // Offline fallback
                            EvidenceList(entries = emptyList())
                        }
                        is EvidenceUiState.Success -> {
                            if (state.entries.isEmpty()) {
                                EmptyView(
                                    title = "Journal Empty",
                                    message = "Write down statement accounts, record audio clips, and attach photos to document safety incidents.",
                                    icon = Icons.AutoMirrored.Filled.NoteAdd
                                )
                            } else {
                                EvidenceList(entries = state.entries)
                            }
                        }
                        else -> {}
                    }
                }
            }

            // Add Text dialog
            if (showTextDialog) {
                AlertDialog(
                    onDismissRequest = { showTextDialog = false },
                    title = { Text("New Statement Record", color = Color.White) },
                    text = {
                        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            CustomTextField(value = entryTitle, onValueChange = { entryTitle = it }, label = "Title")
                            CustomTextField(value = entryContent, onValueChange = { entryContent = it }, label = "Your Account Statement")
                        }
                    },
                    confirmButton = {
                        Button(
                            onClick = {
                                if (entryTitle.isNotBlank() && entryContent.isNotBlank()) {
                                    viewModel.addTextEvidence(entryTitle, entryContent)
                                    showTextDialog = false
                                    entryTitle = ""
                                    entryContent = ""
                                } else {
                                    Toast.makeText(context, "Fill in both fields", Toast.LENGTH_SHORT).show()
                                }
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = SafeRed)
                        ) {
                            Text("SAVE RECORD", color = TextPrimary)
                        }
                    },
                    dismissButton = {
                        TextButton(onClick = { showTextDialog = false }) {
                            Text("CANCEL", color = TextPrimary.copy(alpha = 0.6f))
                        }
                    },
                    containerColor = CardBg
                )
            }
            PermissionGate(viewModel = permissionViewModel)
        }
    }
}

@Composable
fun CameraPreviewFlow(
    onCapture: (File) -> Unit,
    onClose: () -> Unit
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val cameraProviderFuture = remember { ProcessCameraProvider.getInstance(context) }
    var lensFacing by remember { mutableStateOf(CameraSelector.LENS_FACING_BACK) }
    
    val previewView = remember { PreviewView(context) }
    val imageCapture = remember { ImageCapture.Builder().build() }
    val cameraExecutor = remember { Executors.newSingleThreadExecutor() }

    DisposableEffect(cameraExecutor) {
        onDispose {
            cameraExecutor.shutdown()
        }
    }

    LaunchedEffect(lensFacing) {
        val cameraProvider = cameraProviderFuture.get()
        cameraProvider.unbindAll()

        val preview = Preview.Builder().build().also {
            it.setSurfaceProvider(previewView.surfaceProvider)
        }

        val cameraSelector = CameraSelector.Builder()
            .requireLensFacing(lensFacing)
            .build()

        try {
            cameraProvider.bindToLifecycle(
                lifecycleOwner,
                cameraSelector,
                preview,
                imageCapture
            )
        } catch (e: Exception) {
            Toast.makeText(context, "Failed to bind camera: ${e.message}", Toast.LENGTH_SHORT).show()
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
    ) {
        AndroidView(
            factory = { previewView },
            modifier = Modifier.fillMaxSize()
        )

        // Overlay Controls
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .align(Alignment.TopCenter)
                .padding(16.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            IconButton(
                onClick = onClose,
                modifier = Modifier.background(Color.Black.copy(alpha = 0.5f), CircleShape)
            ) {
                Icon(
                    imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                    contentDescription = "Close Camera",
                    tint = Color.White
                )
            }

            IconButton(
                onClick = {
                    lensFacing = if (lensFacing == CameraSelector.LENS_FACING_BACK) {
                        CameraSelector.LENS_FACING_FRONT
                    } else {
                        CameraSelector.LENS_FACING_BACK
                    }
                },
                modifier = Modifier.background(Color.Black.copy(alpha = 0.5f), CircleShape)
            ) {
                Icon(
                    imageVector = Icons.Default.Cached,
                    contentDescription = "Switch Camera",
                    tint = Color.White
                )
            }
        }

        // Shutter Button
        Box(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .padding(bottom = 32.dp)
                .size(72.dp)
                .border(4.dp, Color.White, CircleShape)
                .clickable {
                    val photoFile = File(
                        context.cacheDir,
                        "saferoam_evidence_${System.currentTimeMillis()}.jpg"
                    )
                    val outputOptions = ImageCapture.OutputFileOptions.Builder(photoFile).build()

                    imageCapture.takePicture(
                        outputOptions,
                        cameraExecutor,
                        object : ImageCapture.OnImageSavedCallback {
                            override fun onImageSaved(outputFileResults: ImageCapture.OutputFileResults) {
                                (context as? Activity)?.runOnUiThread {
                                    onCapture(photoFile)
                                }
                            }

                            override fun onError(exception: ImageCaptureException) {
                                (context as? Activity)?.runOnUiThread {
                                    Toast.makeText(context, "Capture failed: ${exception.message}", Toast.LENGTH_SHORT).show()
                                }
                            }
                        }
                    )
                },
            contentAlignment = Alignment.Center
        ) {
            Box(
                modifier = Modifier
                    .size(56.dp)
                    .background(Color.White, CircleShape)
            )
        }
    }
}

@Composable
fun EvidenceList(entries: List<EvidenceResponse>) {
    LazyColumn(
        verticalArrangement = Arrangement.spacedBy(12.dp),
        modifier = Modifier.fillMaxSize()
    ) {
        items(entries) { entry ->
            EvidenceItemCard(entry = entry)
        }
    }
}

@Composable
fun EvidenceItemCard(entry: EvidenceResponse) {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .background(CardBg, RoundedCornerShape(12.dp))
            .border(1.dp, Border, RoundedCornerShape(12.dp))
            .padding(16.dp)
    ) {
        Column {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = entry.title ?: "Untitled statement",
                    style = MaterialTheme.typography.titleLarge.copy(
                        fontWeight = FontWeight.Bold,
                        color = Color.White
                    )
                )
                Box(
                    modifier = Modifier
                        .background(SafePurpleGlow, RoundedCornerShape(4.dp))
                        .border(1.dp, SafePurple, RoundedCornerShape(4.dp))
                        .padding(horizontal = 6.dp, vertical = 2.dp)
                ) {
                    Text(
                        text = entry.type.uppercase(),
                        style = MaterialTheme.typography.labelMedium.copy(
                            color = SafePurple,
                            fontWeight = FontWeight.Bold,
                            fontSize = 11.sp
                        )
                    )
                }
            }
            Spacer(modifier = Modifier.height(8.dp))
            Text(
                text = if (entry.type == "text") {
                    entry.content ?: ""
                } else {
                    entry.fileUrl?.let { "Secure attachment URL: $it" }
                        ?: entry.originalFilename?.let { "Encrypted attachment: $it" }
                        ?: "Encrypted attachment stored securely"
                },
                style = MaterialTheme.typography.bodyMedium.copy(color = TextMuted)
            )
            Spacer(modifier = Modifier.height(6.dp))
            Text(
                text = "Recorded at: ${entry.createdAt}",
                style = MaterialTheme.typography.labelMedium.copy(color = TextPrimary.copy(alpha = 0.35f))
            )
        }
    }
}
