# Sofey — Visual Refresh + Offline Voice Parity Update

## Included changes
- Updated the mobile bottom navigation to the four reference destinations: Chat, Call, Persona, Engine.
- Applied the warm charcoal / rose glass visual theme across the app shell and cards.
- Added an engine status pill showing the loaded on-device GGUF model, online readiness, or offline voice state.
- Reworked the offline voice-call screen to use the reference-style avatar/orbit, live captions, call timer, mute, speaker-output toggle, language selection, and end-call control.
- Fixed offline call transcript handoff so ending a call safely saves the conversation recap.
- Routed calls to the live online call UI only when an online backend is available; otherwise calls use the on-device conversation path.
- Expanded the local GGUF conversation prompt so offline voice/text use the selected persona mode, relationship tone, warmth, humor, conciseness, memory, tasks, preferences, activity, and device context.
- Removed the app-imposed native GGUF file-size/load ceiling. Native imports can be attempted at any size; Android RAM, storage, process limits, and model compatibility still apply. Large-model warnings remain advisory. WebAssembly safety checks remain separate.

## Important offline voice note
Offline replies use the selected local GGUF model when it is loaded. Speech output uses the phone's installed Text-to-Speech voices. Speech recognition uses Android's speech-recognition service; reliable fully offline recognition requires the relevant offline language pack to be installed on the phone. The app cannot guarantee that Android's recognition provider itself is offline.

## Build on Windows
1. Extract this ZIP.
2. Open PowerShell or Command Prompt in `Sofey-Android-Project`.
3. Run `BUILD_Sofey_LAYOUT_VOICE_UPDATE.bat`, or run these commands:

```powershell
npm.cmd ci
npm.cmd run build
npx.cmd cap sync android
cd android
.\gradlew.bat assembleDebug --no-daemon --console=plain
```

APK output:
`android\app\build\outputs\apk\debug\app-debug.apk`

## Validation performed here
- TypeScript/TSX syntax transpilation passed for all four changed TypeScript files.
- Full Vite/Android build was not run: dependency installation (`npm ci`) timed out in this environment before Vite was installed. Run the Windows build script above in the project environment to perform the full build.
