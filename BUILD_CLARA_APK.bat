@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Clara - One-click Android APK build

echo ============================================================
echo  CLARA - RESTORE DEPENDENCIES, SYNC CAPACITOR, BUILD APK
echo ============================================================
echo.

where node >nul 2>&1
if errorlevel 1 goto NO_NODE
where npm >nul 2>&1
if errorlevel 1 goto NO_NPM
where java >nul 2>&1
if errorlevel 1 goto NO_JAVA
if not exist package.json goto NO_PACKAGE
if not exist package-lock.json goto NO_LOCK
if not exist android\gradlew.bat goto NO_GRADLE

rem Use the Android SDK location already confirmed on this PC.
if not exist android\local.properties (
  if not exist "%LOCALAPPDATA%\Android\Sdk\platforms" goto NO_SDK
  > android\local.properties echo sdk.dir=%LOCALAPPDATA:\=/%/Android/Sdk
)

rem Configure Gradle to use the same local HTTP proxy proven to work with Java.
findstr /I /C:"systemProp.https.proxyHost=127.0.0.1" android\gradle.properties >nul
if errorlevel 1 (
  >> android\gradle.properties echo.
  >> android\gradle.properties echo # Local Windows proxy for Google Maven downloads
  >> android\gradle.properties echo systemProp.http.proxyHost=127.0.0.1
  >> android\gradle.properties echo systemProp.http.proxyPort=50155
  >> android\gradle.properties echo systemProp.https.proxyHost=127.0.0.1
  >> android\gradle.properties echo systemProp.https.proxyPort=50155
)

echo [1/3] Restoring exact npm dependencies from package-lock.json...
echo Using local proxy 127.0.0.1:50155 for npm downloads.
call npm ci --include=dev --no-audit --no-fund --proxy=http://127.0.0.1:50155 --https-proxy=http://127.0.0.1:50155
if errorlevel 1 goto NPM_FAILED

if not exist node_modules\@capacitor\android\capacitor\build.gradle goto CAPACITOR_MISSING
if not exist node_modules\@capacitor\cli\bin\capacitor goto CAPACITOR_CLI_MISSING

echo.
echo [2/3] Building web assets and synchronizing all Capacitor plugins...
call npm run build:android
if errorlevel 1 goto WEB_SYNC_FAILED

echo.
echo [3/3] Compiling Android debug APK...
pushd android
call gradlew.bat --stop
call gradlew.bat assembleDebug
set BUILD_RESULT=%ERRORLEVEL%
popd
if not "%BUILD_RESULT%"=="0" goto ANDROID_FAILED

if not exist android\app\build\outputs\apk\debug\app-debug.apk goto APK_MISSING
copy /Y android\app\build\outputs\apk\debug\app-debug.apk Clara-debug.apk >nul

echo.
echo ============================================================
echo  SUCCESS - CLARA DEBUG APK CREATED
echo ============================================================
echo APK: %CD%\Clara-debug.apk
echo You can also find the original at:
echo android\app\build\outputs\apk\debug\app-debug.apk
echo.
pause
exit /b 0

:NO_NODE
echo ERROR: Node.js is not installed or is not on PATH.
goto FAIL
:NO_NPM
echo ERROR: npm is not installed or is not on PATH.
goto FAIL
:NO_JAVA
echo ERROR: Java is not installed or is not on PATH. JDK 21 is recommended.
goto FAIL
:NO_PACKAGE
echo ERROR: package.json is missing. Run this file from the Clara project root.
goto FAIL
:NO_LOCK
echo ERROR: package-lock.json is missing; refusing an unpinned install.
goto FAIL
:NO_GRADLE
echo ERROR: android\gradlew.bat is missing.
goto FAIL
:NO_SDK
echo ERROR: Android SDK was not found at %LOCALAPPDATA%\Android\Sdk.
echo Install the Android SDK or create android\local.properties with sdk.dir pointing to it.
goto FAIL
:NPM_FAILED
echo ERROR: npm ci failed. Check that the local proxy at 127.0.0.1:50155 is running and review the npm error above.
goto FAIL
:CAPACITOR_MISSING
echo ERROR: @capacitor/android was not installed correctly by npm ci.
goto FAIL
:CAPACITOR_CLI_MISSING
echo ERROR: @capacitor/cli was not installed correctly by npm ci.
goto FAIL
:WEB_SYNC_FAILED
echo ERROR: Web build or Capacitor sync failed. Review the first error above.
goto FAIL
:ANDROID_FAILED
echo ERROR: Gradle Android compilation failed. Review the first error above.
goto FAIL
:APK_MISSING
echo ERROR: Gradle returned success but the expected APK file was not found.
goto FAIL
:FAIL
echo.
echo BUILD NOT COMPLETED. No APK success is being claimed.
echo Fix the specific error above before retrying this same script.
echo.
pause
exit /b 1
