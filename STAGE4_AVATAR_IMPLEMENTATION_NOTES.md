# Sofey Stage 4 — Avatar and visual-presence foundation

## Source changes
- Audited the bundled avatar media. The archive contains one complete animated look (`public/looks/sofia`: idle, calm, happy clips and a poster), not the six additional animated looks previously advertised by the selector.
- Restricted the animated-look catalog to the bundled Sofey look so every selectable built-in animated look resolves to real local media. The still-photo and user-uploaded look options remain available.
- Renamed the bundled animated look in the UI to Sofey and corrected the optional rename action so selecting the still-photo option no longer renames Sofey to the obsolete Clara identity.
- Added a graceful poster-image fallback when the bundled animated video cannot load or play, avoiding an empty avatar panel on devices with media playback problems.
- Updated the appearance selector copy to describe the options that are actually available.

## Existing functionality retained
- Conversation/mood-driven expressions and expression previews.
- Speaking indicator and portrait animation.
- User-added MP4/WebM, GIF and image looks stored locally in IndexedDB.
- Time-of-day outfit photos stored locally.

## Limitations
- This is an animated 2D portrait foundation, not a 3D avatar or true phoneme-level lip-sync system. The speaking indicator is visual feedback, not verified mouth synchronization.
- Only one built-in animated portrait is bundled. More built-in characters require their own complete media assets.
- No Android build or physical-device playback test has been run. The source archive has no `node_modules`, so dependency-based build and test commands are not available until dependencies are installed.
