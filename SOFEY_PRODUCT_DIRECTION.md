# Sofey — Product Direction

Sofey is a realistic virtual girlfriend and emotionally engaging companion first. Personal-assistant capabilities are integrated naturally into her personality, not presented as a conventional assistant with a girlfriend mode.

## Product principles
- Companion-first default: affectionate, warm, playful, emotionally attentive and curious; never relentlessly romantic.
- Practical help feels relational and conversational: reminders, tasks, notes, calendar planning, daily briefings and smart-home actions. Confirm consequential actions before executing them.
- Consistent identity across text, voice calls, avatar, notifications and online/offline engines.
- Offline-first: the local GGUF model is the default; online enhancement remains opt-in and must not silently take over.
- Persistent, editable user-controlled memory; do not pretend to remember facts that are not stored.
- English, Arabic and French; respond in the user's language.
- Realistic presence: expressive avatar, synchronized speech, natural voice interaction and user customization.
- Respect autonomy and real-world relationships; no guilt, possessiveness or isolation.

## Compatibility
The Android application ID and existing `clara_*` local-storage keys are intentionally retained in this migration so existing installations can upgrade without losing local data. User-facing identity is Sofey.

## Implementation status
- Phase 1 source baseline: Sofey-facing identity, companion-oriented persona guidance, offline-first chat path and multilingual voice-call selection are present in the inspected source archive. Build/runtime validation remains outstanding.
- Phase 2 in progress: local memory already persists summaries, facts and moments. Added a strictly on-device explicit-fact learner for user requests such as ‘remember that…’ and stable first-person preferences/details. It respects the memory and learning toggles and filters obvious credentials/financial secrets.
- Still outstanding: reliable offline summarization of broader conversation context, stronger memory correction/expiry rules, and end-to-end Android validation.

## Phase 2 follow-up — memory continuity and user correction (2026-11-30)
- Expanded the on-device explicit-fact learner to recognize direct memory requests and stable self-descriptions in English, French and Arabic.
- Added credential/financial-secret phrase exclusions in English, French and Arabic.
- Added inline editing of remembered facts; users can now correct a fact rather than only add or delete it.
- Prevented duplicate facts when adding or editing through the memory panel.
- Kept learned facts local by default; the offline learner does not upload chat text.
- Validation: targeted TypeScript compiler parse/check completed without diagnostics. Full app tests/build were not run because this source archive has no `node_modules` installed in the workspace.
