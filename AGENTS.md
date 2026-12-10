<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Clara migration
- Original Clara app code lives in src/clara/ with `// @ts-nocheck`; it was ported verbatim, so keep edits minimal there rather than retyping it.
- `/` renders Clara client-only (`ssr: false` + lazy import) because it uses microphone, on-device model and local storage at load.
- All Clara `/api/*` calls go through src/routes/api/$.ts -> src/lib/clara-api.server.ts, which checks the Cloud session on every request; the wearable webhook is /api/public/activity/sync, authenticated only by the HMAC X-Clara-Sync-Key (SYNC_SECRET).
- Online AI uses Lovable AI (user's choice, not their Gemini key): src/lib/clara-gateway.server.ts adapts claraCore's Gemini-shaped generateContent calls to the gateway.
- Live phone call has no server WebSocket on this hosting; it only works in direct mode with a user-entered Gemini key.
- Chat routing is offline-first: on-device model when loaded, else Lovable AI only while under the daily caps (client src/clara/lib/onlineBudget.ts, server DAILY_AI_LIMIT via clara_use_ai RPC), else canned offline replies; protects free daily credit.
- Voice Call uses src/clara/components/OfflineVoiceCall.tsx (device speech in/out) unless the user entered their own Gemini key.
- User-added looks (MP4/GIF/JPG) live only in the device's IndexedDB (src/clara/lib/customLooks.ts), never uploaded.
