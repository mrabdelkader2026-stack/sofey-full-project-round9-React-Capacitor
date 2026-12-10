# Sofey Stage 5 — Native Android build validation

The native inference adapter is wired in `src/clara/lib/offlineBrain.ts` and the pinned dependency is `llama-cpp-pro@0.2.4`. The next gate is not another UI change: it is proving that the dependency installs, Capacitor registers its Android plugin, Gradle builds the app, and the resulting APK contains the arm64 llama native library.

## One-command Windows verification

From the project root, run PowerShell:

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\VERIFY_SOFey_NATIVE_ANDROID.ps1
```

The script:

1. Installs the exact locked dependencies (`npm ci`).
2. Confirms the installed native package version is 0.2.4.
3. Runs `npx cap sync android` to register the native Capacitor plugin.
4. Checks that the package includes arm64-v8a `.so` libraries.
5. Builds `:app:assembleDebug`.
6. Inspects the APK and confirms an arm64 llama `.so` is actually packaged.

It stops at the first failed gate and prints the reason. It deliberately does not report a successful build if the native `.so` is absent.

## Current environment limitation

The source workspace used to prepare this update has no `node_modules`, Android SDK/NDK, or Android platform tools configured. Network access to the npm registry also timed out during the prior install attempt. Therefore the full Gradle/APK verification cannot honestly be marked passed in this environment. The new script performs that verification on the Windows development machine where the Android SDK is installed.

## After the APK passes

Install the debug APK on the Xiaomi Mi Note 10 Lite and test with a small Q4 GGUF (target roughly 0.5–0.8 GB for the 6 GB RAM phone):

- import the GGUF through Android's file picker;
- confirm it appears in Sofey's local model list;
- load it and check progress reaches completion;
- send a short message with Wi-Fi/mobile data disabled;
- confirm streamed tokens appear and a final answer is returned;
- stop generation, unload the model, reload it after app restart;
- check for crashes, excessive heat, or Android low-memory termination.

The 2.3 GB and larger models in the user's collection are not suitable first-test models for the current 6 GB phone.

## Status distinction

- TypeScript adapter and Android private-file import: present in source.
- Dependency installation / Capacitor sync / native `.so` packaging: pending machine build verification.
- APK build: pending.
- Physical-device GGUF inference: pending.
