# Sofey Stage 5 — Native llama.cpp integration progress

## Implemented in this source update

- Added `llama-cpp-pro@0.2.4` as the native GGUF inference dependency.
- Connected Android-private GGUF records (`nativePath`) to `initLlama()` from the Capacitor plugin.
- Added conservative Android memory admission: on an unknown/6 GB Android profile, native imports above 1.35 GB are blocked from loading while remaining stored.
- Configured a small context (1024 tokens for models above ~850 MB, otherwise 1536), four CPU threads, batch 64, mmap enabled, mlock disabled, and GPU layers disabled.
- Routed `brainReply()` through native `LlamaContext.completion()` when a native model is loaded, including token streaming, thinking suppression, and cancellation via `stopCompletion()`.
- Added native context release when switching models or unloading, and restored `native:` model IDs during startup auto-load.
- Updated the Offline AI card so Android-native imported models can be loaded from the UI.

## Important build/runtime blockers not verified here

- The environment could not resolve `registry.npmjs.org` (DNS `EAI_AGAIN`), so the package could not be downloaded or installed here. The dependency and lockfile entries were added, but npm installation is not verified.
- The upstream plugin's Android CMake configuration requires a full upstream `llama.cpp` checkout at `third_party/llama.cpp` or an explicit `LLAMA_CPP_UPSTREAM` path. Its CMake config also targets `arm64-v8a` and requests NDK `29.0.13113456`. The published package contents/build setup must be checked on a machine with network access before Gradle can be expected to succeed.
- No Android Gradle build, APK build, native library compilation, physical-phone model load, or offline response test has been performed.

## Device guidance

For the current Xiaomi Mi Note 10 Lite (6 GB RAM), start with a Q4 model around 0.5–0.8 GB. Models around 1.2 GB are borderline and may still fail due to Android process memory pressure. The user's 2.3 GB+ models should not be selected on this phone.

## Status

The TypeScript inference adapter and UI wiring are now present in source. Native engine installation, CMake/NDK build, APK verification, and real-device inference remain pending. This is not yet a verified working native APK.

## Next gate prepared — Android package/build verification

- Added `VERIFY_SOFey_NATIVE_ANDROID.ps1` to install the locked dependency, run Capacitor Android sync, require the package's `arm64-v8a` native `.so`, build the debug APK, and inspect the APK for a packaged llama library.
- Added `STAGE5_NATIVE_BUILD_VALIDATION.md` with the exact Windows command and the subsequent offline-device acceptance test.
- The script intentionally fails if the native library is absent; a web-only APK is not treated as a successful native integration.
- This workspace still has no Android SDK/NDK and cannot reach npm reliably, so no Gradle/APK or physical-device test is claimed.
