import { createFileRoute } from "@tanstack/react-router";
import { insertSyncedActivity, uidFromSyncKey } from "@/lib/clara-api.server";

// Wearable / Tasker / Health Connect webhook. The X-Clara-Sync-Key header (HMAC of
// the user id) is the only accepted credential; nothing private is returned.
export const Route = createFileRoute("/api/public/activity/sync")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const uid = uidFromSyncKey(request.headers.get("x-clara-sync-key"));
        if (!uid) return Response.json({ error: "Invalid sync key." }, { status: 401 });
        let body: Record<string, unknown> = {};
        try { body = ((await request.json()) as Record<string, unknown>) ?? {}; } catch { /* empty body */ }
        const entry = await insertSyncedActivity(uid, body);
        return Response.json({ status: "synced", id: entry.id }, { status: 201 });
      },
    },
  },
});
