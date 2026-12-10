# Stage 5 — Native Android inference

## Source integration now present

- Android GGUF files are copied through the native Storage Access Framework bridge into app-private storage; multi-gigabyte model bytes do not pass through JavaScript Blob/base64.
- `llama-cpp-pro@0.2.4` is declared as the Capacitor llama.cpp engine dependency.
- Android-native imported model records call `initLlama()` with their private file path.
- `brainReply()` routes through native `LlamaContext.completion()` for Android-native models, streams tokens, suppresses Qwen thinking, and cancels with `stopCompletion()`.
- Native contexts are released when switching models/unloading; native model IDs are restored at startup.
- Android model admission is conservative for the current 6 GB handset: the unknown/6 GB profile only attempts native GGUFs up to approximately 1.35 GB, with a 1024–1536 token context.
- Browser/desktop GGUF imports retain the existing wllama/WebAssembly route.

## Build and verification blockers

- The package could not be downloaded in this environment because DNS resolution for `registry.npmjs.org` failed (`EAI_AGAIN`). The dependency declaration and lockfile entry are present, but npm installation is unverified.
- The plugin's Android CMake configuration requires an upstream llama.cpp source tree at `third_party/llama.cpp` or via `LLAMA_CPP_UPSTREAM`. The npm package's published file allowlist does not clearly include that git submodule. This packaging/source prerequisite must be resolved on a network-enabled build machine before Gradle compilation.
- The plugin's Android module is arm64-v8a only and requests NDK `29.0.13113456`; CMake 3.22.1 is also specified.
- No Gradle build, APK build, native `.so` compilation, physical-phone model load, or real offline answer has been verified.

## Current phone model guidance

For the Xiaomi Mi Note 10 Lite (6 GB RAM), begin with a Q4 model around 0.5–0.8 GB. A model around 1.2 GB is borderline and may still hit Android process memory limits. The supplied 2.3 GB+ GGUFs should not be loaded on this phone.

## Honest status

The JavaScript-to-native inference adapter and UI wiring are in the source. The native engine package installation, upstream CMake source resolution, Android compilation, APK generation, and real-device inference are still pending. Do not describe this as a verified working native APK.
