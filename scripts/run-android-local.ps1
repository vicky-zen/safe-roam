 [CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'

$workspaceRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$androidRoot = Join-Path $workspaceRoot 'apps\mobile-android'
$gradleCache = Join-Path $workspaceRoot '.cache\gradle'
$androidEnvFile = Join-Path $androidRoot '.env.local'
$apiSetting = Get-Content -LiteralPath $androidEnvFile |
    Where-Object { $_ -match '^SAFEROAM_API_URL=' } |
    Select-Object -First 1
if (-not $apiSetting) {
    throw "SAFEROAM_API_URL is missing from $androidEnvFile"
}
$localApiOrigin = $apiSetting.Substring($apiSetting.IndexOf('=') + 1).Trim().Trim('"', "'")
$localApiUri = [Uri]$localApiOrigin
if ($localApiUri.Host -notin @('127.0.0.1', 'localhost')) {
    throw 'The Android local environment must target device loopback for ADB reverse.'
}
$localApiPort = $localApiUri.Port

try {
    Invoke-RestMethod -Uri ([Uri]::new($localApiUri, 'api/v1/health/ready')) -TimeoutSec 10 | Out-Null
} catch {
    throw "The local SafeRoam API is not reachable on port $localApiPort. Start the Docker stack first with: pnpm docker:up"
}

$sdkCandidates = @(
    $env:ANDROID_SDK_ROOT,
    $env:ANDROID_HOME,
    (Join-Path $env:LOCALAPPDATA 'Android\Sdk')
) | Where-Object { -not [string]::IsNullOrWhiteSpace($_) }

$adbPath = $sdkCandidates |
    ForEach-Object { Join-Path $_ 'platform-tools\adb.exe' } |
    Where-Object { Test-Path -LiteralPath $_ } |
    Select-Object -First 1

if (-not $adbPath) {
    throw 'adb.exe was not found. Set ANDROID_SDK_ROOT or install Android SDK Platform-Tools.'
}

$connectedDevices = @(& $adbPath devices) | Where-Object { $_ -match '\sdevice$' }
if ($connectedDevices.Count -eq 0) {
    throw 'No authorized Android device is connected. Connect the device, enable USB/wireless debugging, and retry.'
}
if ($connectedDevices.Count -gt 1 -and [string]::IsNullOrWhiteSpace($env:ANDROID_SERIAL)) {
    throw 'Multiple Android devices are connected. Set ANDROID_SERIAL to the target device and retry.'
}

& $adbPath reverse "tcp:$localApiPort" "tcp:$localApiPort"
if ($LASTEXITCODE -ne 0) {
    throw 'ADB could not create the reverse tunnel to the local API.'
}

$env:SAFEROAM_ENV = 'local'
$env:GRADLE_USER_HOME = $gradleCache

Push-Location $androidRoot
try {
    & .\gradlew.bat --no-daemon :app:installDebug -PsaferoamEnvironment=local
    if ($LASTEXITCODE -ne 0) {
        throw 'The Android debug build or installation failed.'
    }
} finally {
    Pop-Location
}

& $adbPath shell am force-stop com.saferoam.app
& $adbPath shell am start -n com.saferoam.app/.MainActivity
if ($LASTEXITCODE -ne 0) {
    throw 'SafeRoam was installed but could not be launched.'
}

Write-Host ''
Write-Host 'SafeRoam is running with the Android local environment.' -ForegroundColor Green
Write-Host "API origin: $localApiOrigin"
Write-Host 'Re-run this script after ADB reconnects.'
