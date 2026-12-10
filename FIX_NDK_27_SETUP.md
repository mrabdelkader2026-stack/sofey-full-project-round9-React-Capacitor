# Sofey Android NDK setup fix

The `llama-cpp-pro` Android module requires Android NDK `27.0.12077973`.
The updated `BUILD_Sofey_LAYOUT_VOICE_UPDATE.bat` now:

1. Detects the Android SDK from `ANDROID_SDK_ROOT`, `ANDROID_HOME`, or the standard Windows SDK folder.
2. Checks for `%SDK%\ndk\27.0.12077973`.
3. Attempts to install that exact NDK revision with the SDK Manager when `cmdline-tools\latest\bin\sdkmanager.bat` is available.
4. Writes both `sdk.dir` and `ndk.dir` into the machine-local `android\local.properties` file while preserving unrelated properties.
5. Stops with an actionable message if the required NDK cannot be found or installed.

If automatic installation cannot run, open Android Studio > Tools > SDK Manager > SDK Tools, enable **Show Package Details**, and install **NDK (Side by side) > 27.0.12077973**. Then rerun the build script.

The SDK XML version 4 warning is separate from the missing-NDK failure. If it persists after the NDK is configured, update Android SDK Command-line Tools (latest) in SDK Manager and retry. It is not fixed by changing the NDK version.
