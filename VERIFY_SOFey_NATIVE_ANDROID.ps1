$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

function Stop-WithMessage([string]$Message) {
  Write-Host "`nFAILED: $Message" -ForegroundColor Red
  exit 1
}

Write-Host 'SOFEY — Native Android inference build verification' -ForegroundColor Cyan
Write-Host 'This installs locked dependencies, syncs Capacitor, builds the debug APK, and checks the APK native libraries.'

if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Stop-WithMessage 'Node.js is not installed or not on PATH.' }
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { Stop-WithMessage 'npm is not installed or not on PATH.' }
if (-not (Test-Path '.\android\gradlew.bat')) { Stop-WithMessage 'Run this script from the Sofey project root; android\gradlew.bat is missing.' }

$nodeVersion = (& node --version).Trim()
Write-Host "Node: $nodeVersion"

Write-Host "`n[1/5] Installing exact project dependencies from package-lock.json..." -ForegroundColor Yellow
& npm ci --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'npm ci failed. Check network access and the npm error above.' }

Write-Host "`n[2/5] Checking the pinned native inference package..." -ForegroundColor Yellow
$pkg = Get-Content '.\node_modules\llama-cpp-pro\package.json' -Raw | ConvertFrom-Json
if ($pkg.version -ne '0.2.4') { Stop-WithMessage "Expected llama-cpp-pro 0.2.4, found $($pkg.version). Review the lockfile before proceeding." }
Write-Host "llama-cpp-pro version: $($pkg.version)"

Write-Host "`n[3/5] Syncing Capacitor Android plugins..." -ForegroundColor Yellow
& npx cap sync android
if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'Capacitor Android sync failed.' }

$nativeRoot = '.\node_modules\llama-cpp-pro\android\src\main\jniLibs\arm64-v8a'
if (-not (Test-Path $nativeRoot)) {
  Stop-WithMessage "The installed llama-cpp-pro package has no arm64-v8a native library directory at $nativeRoot. Do not build or distribute an APK without the native engine."
}
$nativeLibs = @(Get-ChildItem $nativeRoot -Filter '*.so' -File)
if ($nativeLibs.Count -eq 0) { Stop-WithMessage 'No Android .so libraries were found in the native package.' }
Write-Host 'Package native libraries:'
$nativeLibs | ForEach-Object { Write-Host " - $($_.Name) ($([math]::Round($_.Length / 1MB, 1)) MB)" }

Write-Host "`n[4/5] Building Android debug APK..." -ForegroundColor Yellow
Push-Location '.\android'
try {
  & .\gradlew.bat --no-daemon :app:assembleDebug
  if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'Gradle assembleDebug failed. Review the first Gradle error above.' }
} finally { Pop-Location }

Write-Host "`n[5/5] Verifying native libraries are packaged in the APK..." -ForegroundColor Yellow
$apk = '.\android\app\build\outputs\apk\debug\app-debug.apk'
if (-not (Test-Path $apk)) { Stop-WithMessage 'Gradle reported success but app-debug.apk was not found.' }
$entries = @(& jar tf $apk)
$llamaEntry = $entries | Where-Object { $_ -match '^lib/arm64-v8a/.*llama.*\.so$' }
if (-not $llamaEntry) { Stop-WithMessage 'APK does not contain an arm64-v8a llama native library. The engine is not packaged.' }
Write-Host "Verified native engine in APK: $llamaEntry" -ForegroundColor Green
Write-Host "`nSUCCESS: Debug APK built and native llama library verified." -ForegroundColor Green
Write-Host "APK: $((Resolve-Path $apk).Path)"
Write-Host 'This verifies packaging only. A real GGUF load and offline response still require installation and testing on an Android phone.'
