# Clara upgrade work log — 30 November 2026

## Changes in this source package

- Conversational routing now prioritizes the loaded on-device GGUF model for ordinary conversation, rather than allowing a phrasebook response to suppress the model. Existing local task/action handling remains ahead of free conversation.
- Added a local `.gguf` file picker in Full offline AI. The selected file is loaded through a browser object URL and is not uploaded. **Current limitation:** user-selected files are session-only; this import path does not yet persist a custom GGUF file across app restarts. The bundled model catalog retains its existing download/cache behavior.
- Offline voice calls now allow English (`en-US`), Arabic (`ar-SA`), or French (`fr-FR`) selection and apply the selected locale to speech recognition and device text-to-speech.
- The app's intro uses the existing `public/brand/logo.jpg` picture, and the header/splash name follows the editable companion name.
- The offline conversation system prompt explicitly supports Arabic, English, and French and follows the language the user writes in.
- Online fallback remains off by default and is limited locally to 8 requests per day, with at least 30 seconds between requests. This is a client-side request cap, not a server-enforced token quota.
- Existing local learning/memory and flirty/suggestive (non-explicit) relationship mode remain enabled/present in the project.
- Existing Supabase-optional startup patch is retained so offline features do not require Supabase configuration.

## Not claimed as completed / validation limits

- The locally selected GGUF import is not yet persisted across restarts.
- Full app UI translation (all menus, settings, and activity labels) has not been completed; conversational language handling and voice-call language selection support Arabic, English, and French.
- Android's offline voice quality and available voices depend on speech engines and language packs installed on the phone. This project cannot manufacture or guarantee an erotic voice; voice style controls affect supported providers/engines only.
- A full build and device test have not been completed in this environment. `npm ci` did not finish within the available execution window; consequently `vite` was absent and `npm run build` could not run. No APK is included or represented as verified.
