param(
  [Parameter(Mandatory = $true)]
  [string]$ApiBaseUrl,

  [string]$AppEnv = "staging",
  [string]$AppName = "Aashrya Hub",
  [switch]$EnableFcm
)

$ErrorActionPreference = "Stop"

if (-not (Get-Command flutter -ErrorAction SilentlyContinue)) {
  Write-Error "Flutter SDK (>= 3.24) is not installed on PATH. Install Flutter and Android SDK, or run the GitHub Actions 'Build Android APK' workflow."
}

if (-not $ApiBaseUrl.StartsWith("https://")) {
  Write-Error "Release APK requires an HTTPS API_BASE_URL (got '$ApiBaseUrl'). Never bake localhost or unverified cleartext URLs into an installable release APK."
}

$mobileRoot = Split-Path -Parent $PSScriptRoot
Set-Location $mobileRoot

$fcmFlag = if ($EnableFcm) { "true" } else { "false" }

Write-Host "Running flutter pub get..."
flutter pub get
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "Running flutter analyze..."
flutter analyze
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "Running flutter test..."
flutter test
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "Building release APK for $ApiBaseUrl ..."
flutter build apk --release `
  --dart-define="APP_NAME=$AppName" `
  --dart-define="APP_ENV=$AppEnv" `
  --dart-define="API_BASE_URL=$ApiBaseUrl" `
  --dart-define="ENABLE_FCM=$fcmFlag"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$apkPath = Join-Path $mobileRoot "build\app\outputs\flutter-apk\app-release.apk"
if (Test-Path $apkPath) {
  Write-Host "APK built successfully: $apkPath"
  Write-Host "Install via USB debugging: adb install -r `"$apkPath`""
} else {
  Write-Error "APK build completed without producing $apkPath"
}
