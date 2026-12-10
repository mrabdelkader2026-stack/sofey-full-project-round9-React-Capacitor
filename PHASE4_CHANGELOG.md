# Sofey Phase 4 — Avatar reliability and visual presence

This package continues from `Sofey-Android-Source-Phase3-Voice.zip`.

## Changes in this phase

1. **Corrected the built-in animated avatar catalog.** The previous selector advertised seven looks, but the archive contained media for only `sofia`. The selector now exposes the actual bundled animated look as **Sofey**, rather than presenting unavailable video files as selectable options.
2. **Preserved user customization.** Still-photo mode and user-imported MP4/WebM, GIF, JPG, PNG and WebP looks remain available. User-imported looks continue to be stored locally in IndexedDB.
3. **Added graceful media fallback.** If the selected animated clip fails to load, the local Sofey poster is shown instead of leaving the portrait blank.
4. **Corrected identity wording.** Selecting the still-photo option with the optional rename setting now keeps the companion name as Sofey rather than reverting to Clara.
5. **Updated the appearance selector text** to accurately describe the available options.

## Validation performed

- Confirmed the bundled Sofey poster and all three referenced clips (`idle`, `calm`, `happy`) exist.
- Transpiled the three changed TypeScript/TSX files with the installed TypeScript compiler; no syntax diagnostics were reported.
- Confirmed the Android Capacitor asset configuration still identifies the app as Sofey and retains the existing Android application ID for upgrade compatibility.
- Full dependency-based build, automated test suite, APK generation and physical Android playback test were **not** run. This source archive has no `node_modules` directory.

## Remaining avatar work

This phase is a reliable 2D animated-portrait foundation. It does not provide a 3D photorealistic avatar, facial rigging or phoneme-level lip synchronization. Those require additional avatar assets and a dedicated rendering/animation implementation.
