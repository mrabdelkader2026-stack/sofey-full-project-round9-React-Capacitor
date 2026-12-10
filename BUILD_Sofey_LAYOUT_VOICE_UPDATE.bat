@echo off
setlocal EnableExtensions EnableDelayedExpansion
 title Sofey - Visual Refresh and Offline Voice Update
cd /d "%~dp0"
echo ================================================
echo SOFEY - BUILD UPDATED ANDROID DEBUG APK
echo ================================================
echo.

REM Resolve the Android SDK without hard-coding this PC's user folder.
set "SDK_ROOT=%ANDROID_SDK_ROOT%"
if not defined SDK_ROOT set "SDK_ROOT=%ANDROID_HOME%"
if not defined SDK_ROOT if defined LOCALAPPDATA set "SDK_ROOT=%LOCALAPPDATA%\Android\Sdk"
if not defined SDK_ROOT (
  echo ERROR: Android SDK location could not be detected.
  echo Set ANDROID_SDK_ROOT or install Android SDK from Android Studio.
  goto failed
)
if not exist "%SDK_ROOT%" (
  echo ERROR: Android SDK folder does not exist:
  echo %SDK_ROOT%
  echo Open Android Studio ^> SDK Manager and confirm the SDK Location.
  goto failed
)

REM llama-cpp-pro requires this exact side-by-side NDK revision.
set "NDK_VERSION=27.0.12077973"
set "NDK_DIR=%SDK_ROOT%\ndk\%NDK_VERSION%"
if not exist "%NDK_DIR%\source.properties" (
  echo Required NDK %NDK_VERSION% is not installed. Looking for sdkmanager...
  set "SDKMANAGER="
  if exist "%SDK_ROOT%\cmdline-tools\latest\bin\sdkmanager.bat" set "SDKMANAGER=%SDK_ROOT%\cmdline-tools\latest\bin\sdkmanager.bat"
  if not defined SDKMANAGER (
    echo.
    echo ERROR: NDK %NDK_VERSION% is missing and sdkmanager was not found.
    echo Install it in Android Studio:
    echo   Tools ^> SDK Manager ^> SDK Tools
    echo   Check Show Package Details
    echo   NDK (Side by side) ^> 27.0.12077973
    echo Then run this script again.
    goto failed
  )
  call "!SDKMANAGER!" --sdk_root="%SDK_ROOT%" "ndk;%NDK_VERSION%"
  if errorlevel 1 (
    echo.
    echo ERROR: Android SDK Manager could not install NDK %NDK_VERSION%.
    echo Check internet access, SDK licenses, and proxy settings.
    goto failed
  )
)
if not exist "%NDK_DIR%\source.properties" (
  echo ERROR: NDK installation did not create:
  echo %NDK_DIR%
  goto failed
)

REM Write machine-specific SDK and NDK paths for Gradle/plugin configuration.
set "SOFEY_SDK_ROOT=%SDK_ROOT%"
set "SOFEY_NDK_DIR=%NDK_DIR%"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$p=Join-Path (Get-Location) 'android\local.properties'; $lines=@(); if(Test-Path $p){$lines=Get-Content $p}; $lines=@($lines | Where-Object {$_ -notmatch '^(sdk|ndk)\.dir='}); $lines += 'sdk.dir=' + $env:SOFEY_SDK_ROOT.Replace('\','/'); $lines += 'ndk.dir=' + $env:SOFEY_NDK_DIR.Replace('\','/'); Set-Content -LiteralPath $p -Value $lines -Encoding ASCII"
if errorlevel 1 (
  echo ERROR: Could not configure android\local.properties.
  goto failed
)
echo Android SDK: %SDK_ROOT%
echo Android NDK: %NDK_DIR%
echo.

echo Installing project dependencies...
call npm.cmd ci
if errorlevel 1 goto failed

echo.
echo Building web application...
call npm.cmd run build
if errorlevel 1 goto failed

echo.
echo Syncing Android project...
call npx.cmd cap sync android
if errorlevel 1 goto failed

echo.
echo Building Android debug APK...
pushd android
call gradlew.bat assembleDebug --no-daemon --console=plain
set "RESULT=%ERRORLEVEL%"
popd
if not "%RESULT%"=="0" goto failed

echo.
echo BUILD SUCCESSFUL
echo APK: android\app\build\outputs\apk\debug\app-debug.apk
echo.
pause
exit /b 0
:failed
echo.
echo BUILD FAILED. Copy the complete output and send it for diagnosis.
echo.
pause
exit /b 1
