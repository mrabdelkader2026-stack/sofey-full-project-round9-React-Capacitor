# Clara Android startup fix — optional Supabase

The Android app is designed to work offline-first. Supabase credentials are not present in a standalone APK, so the previous startup path threw while initializing auth and prevented the entire app from rendering.

Changes in this package:
- `src/integrations/supabase/client.ts` exports `SUPABASE_CONFIGURED`, based on the existing Vite/runtime environment values.
- `src/clara/lib/cloudAuth.ts` skips cloud-session initialization when Supabase is not configured. It reports a clear message only if Google Calendar/Contacts cloud sign-in is requested.
- `src/integrations/supabase/auth-attacher.ts` skips attaching a cloud session when Supabase is not configured.

No service-role key or private credential is embedded in the Android app. Offline local features remain independent of Supabase. Google Calendar/Contacts account sync requires a configured Supabase project and is intentionally unavailable until that integration is configured.

Build with the existing `BUILD_CLARA_APK.bat` after extracting this package. This is a source correction; it is not itself a compiled or device-tested APK.
