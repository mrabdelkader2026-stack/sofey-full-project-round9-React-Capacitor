# Clara Android build notes

## One-click Windows build

1. Keep the local proxy application running on `127.0.0.1:50155` (the same HTTP proxy that was verified to return HTTP 200 for Google Maven through Java).
2. Confirm Node.js/npm, JDK 21, and the Android SDK are installed. The known SDK location on the target PC is `%LOCALAPPDATA%\Android\Sdk`.
3. Double-click `BUILD_CLARA_APK.bat` from the project root.

The script restores the exact dependency versions from `package-lock.json` with `npm ci --include=dev`, builds the web app, runs `npx cap sync android` through the `build:android` script, and runs `gradlew.bat assembleDebug`. It also creates `Clara-debug.apk` in the project root if all stages succeed. It stops at the first failure and does not report success unless the APK exists.

Manual equivalent, from the folder containing `package.json`:

```bat
npm ci --include=dev --no-audit --no-fund --proxy=http://127.0.0.1:50155 --https-proxy=http://127.0.0.1:50155
npm run build:android
cd android
gradlew.bat assembleDebug
```

## Android toolchain

- JDK 21
- Android SDK Platform 36 (the project `compileSdkVersion` is 36)
- Android Gradle Plugin 8.13.0
- Gradle wrapper 8.14.3
- Google Services plugin 4.4.4

Gradle may install the Android Build-Tools revision it selects automatically. The first build can take several minutes while npm and Gradle download dependencies.

## Web assets and Capacitor

The Capacitor config uses `webDir: '.output/public'`. TanStack Start SPA mode is enabled and writes its shell as `.output/public/index.html`, which Capacitor requires. The `build:android` npm script runs the production web build followed by `npx cap sync android`. Do not run Gradle compilation before this synchronization step.

## Offline AI setup and limitations

The app does not bundle a 500+ MB model in the APK. After installing, connect to Wi-Fi once, open the companion's **Full offline AI** section, and download the **Light** model. After it is cached, Clara can load and use it without internet. The first model download is a required setup step; the first install is not a fully preloaded offline-AI experience.

Online chat fallback is OFF by default and can be explicitly enabled in Online AI settings. The current local safeguard limits chat fallback to 30 requests per device-local day; this is a request-count limit, not a provider-token quota or server-enforced limit. Other separately invoked online services may make their own online requests.

## Security

Do not put `.env` files or API keys in source archives or share them publicly. Use environment variables on the hosting service, or enter a personal Gemini key only inside the app's key settings. Rotate any real key that has been exposed.

## Verification status

This archive is source code plus a repeatable build script, not a prebuilt or tested APK. The Android build must complete on the Windows PC with its SDK and network access before an APK can be claimed as produced.
