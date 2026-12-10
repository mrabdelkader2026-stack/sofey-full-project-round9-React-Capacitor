# Sofey Stage 5 – runtime hardening

This update improves the existing wllama/WebAssembly local inference path. It does not claim to add a native llama.cpp Android backend.

## Changes
- Added a model-load assessment that treats Android WebView memory reporting as potentially unavailable and selects conservative context sizes.
- Added explicit warnings for large GGUF files on Android, including 6 GB-class phones.
- Clears stale active-model state before attempting to load another imported model.
- On failed imported-model loads, attempts to release the runtime and revokes the temporary object URL.
- Shows per-model Android memory warnings in the local model library.

## Known limitations
- wllama remains the inference runtime; architecture support depends on the bundled llama.cpp/WebAssembly build.
- Android large-file handling and actual generation must be verified on a physical device.
- A native Android llama.cpp backend, vision projector pairing, and final APK validation remain future work.
