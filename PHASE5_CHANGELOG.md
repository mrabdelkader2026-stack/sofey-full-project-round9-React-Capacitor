# Stage 5 – Local GGUF library foundation

- Added a private IndexedDB library for GGUF files imported from the current device.
- Imported models are retained locally and can be selected again after closing/reopening Sofey.
- The last imported local model is automatically restored on startup when auto-load is enabled.
- Added a list of imported models with file size, load/unload, and delete controls.
- Kept model files local: no upload or cloud transfer is performed.
- Clarified that PC and Android each maintain their own local library; transfer a GGUF file to the phone and import it there to use it on both.

## Verification limits

This source update has not been built or run on a physical Android device. Browser/WebView IndexedDB capacity, large-file import behavior, and wllama compatibility for each user's GGUF architecture/quantization still require runtime testing. The current wllama WebAssembly backend remains the inference path; this change does not add a native Android llama.cpp backend or GPU acceleration.


## Stage 5 reliability update (2026-11-30)

- GGUF files are now persisted to the device library before inference is attempted. A model that the current runtime cannot load remains saved and visible for later use or transfer.
- Added GGUF magic-header validation and a clear rejection message for `mmproj`/projector sidecars, which are not standalone chat models.
- Added conservative context sizing for devices reporting 6 GB RAM or less, and a guard against exceptionally large imported models on those devices.
- The model list refreshes after an import attempt, including when inference fails after the file has been saved.
- Updated the UI copy to explain device-local libraries and the current WebAssembly architecture compatibility limitation.

## Verification for this update

- Source-level syntax transpilation: pending.
- Full dependency-backed TypeScript check, web build, Android Gradle build, and physical-device inference test: not run in this environment (dependencies are not installed and no Android device is attached).

## Stage 5 runtime safety update (2026-11-30)

- Imported GGUF files are persisted to the local IndexedDB library before an inference attempt, so a runtime rejection does not discard the user's model.
- Android WebAssembly loading is blocked for imported GGUF files above 1.5 GiB; the UI labels these entries as requiring the native engine instead of encouraging a likely out-of-memory failure.
- Android WebAssembly context size is reduced to 512 tokens for imported files at or above 1 GiB on constrained/unknown-memory devices.
- Fixed imported-model object URL cleanup during model switching/reload.
- Native llama.cpp integration remains outstanding; see `STAGE5_NATIVE_BACKEND_NEXT.md`.


## Stage 5 — Native llama.cpp adapter wiring (2026-11-30)
- Added `llama-cpp-pro@0.2.4` dependency declaration and lockfile package entry.
- Android-private GGUF model paths now load through `initLlama()` and generate through native completion with streaming/cancellation.
- Added conservative memory gating for the 6 GB Android handset and native context cleanup.
- Updated Offline AI UI for native model loading.
- Build remains unverified: npm registry DNS failed in this environment, and the plugin's Android CMake requires upstream llama.cpp source plus NDK 29.0.13113456.
