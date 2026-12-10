# Sofey Stage 3 — Voice implementation notes

## Implemented in source
- The offline voice-call route now uses the Capacitor Community Speech Recognition plugin through `listenOnce`, including its Android permission request, instead of relying on the browser Web Speech API inside Android WebView.
- The offline call uses a managed listen → offline response → device TTS loop and stops listening/speech when the call is cleaned up.
- Added a persistent English / Arabic / French language selector to the offline call.
- Device TTS now selects a voice matching the requested language before considering a fallback voice, avoiding an English voice being selected for Arabic/French.
- Added Android `RECORD_AUDIO` and `MODIFY_AUDIO_SETTINGS` permissions.

## Important limitations / verification still required
- Android speech recognition availability and true offline recognition depend on the speech service and language packs installed on the phone. The app cannot guarantee offline recognition if the device has no offline language pack.
- This is turn-based half-duplex conversation: Sofey listens, thinks, speaks, then listens again. Full-duplex interruption/barge-in is not implemented in this stage.
- No APK build or physical-device microphone/TTS test has been run in this environment.
