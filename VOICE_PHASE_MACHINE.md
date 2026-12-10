# The voice phase machine

Four surfaces in Sofey talk and listen. Before Phase B each one carried its own idea of
"listening" and "speaking", so a fix in one never reached the others. `src/clara/lib/voicePhase.ts`
is now the single table; a surface reports events and the table decides the phase.

## The six phases

| phase | what is true |
| --- | --- |
| `idle` | open, nothing running (the call screen just opened, dictation not started) |
| `listening` | the microphone is open and we are waiting for words |
| `thinking` | words are in, the reply is being produced |
| `speaking` | her audio is playing |
| `interrupted` | she was cut off (by the user's voice or a tap) |
| `error` | something failed that the user must see and retry |

`interrupted` is a real state in the table, and it is short-lived: the call screen maps it
straight to `listening` because she is listening again the moment she is cut off, and the
label should say so.

## The events

`open`, `start-listening`, `heard`, `silence`, `listen-retry`, `reply`, `think-failed`,
`speak-started`, `speak-finished`, `interrupt`, `barge-in`, `mute`, `fail`, `reset`.

Two rules the table enforces that matter on a real phone:

- `heard` is only legal in `listening`. A recogniser that resolves late cannot inject words
  into a turn that already ended.
- `speak-started` is only legal in `idle` (the opening greeting) and `speaking` (the next
  sentence). Two voices can never overlap.
- `silence` keeps the phase. A quiet room is not an error.

An event that is not legal leaves the phase untouched, so a late promise from a torn-down
turn cannot knock a surface out of a newer turn's state.

## Who uses it

| surface | state today |
| --- | --- |
| Offline call (`OfflineVoiceCall.tsx` -> `callLoop.ts`) | **on the shared machine.** `callLoop` keeps its own phase names (`starting`, `listening`, `thinking`, `speaking`, `error`) for its UI and its tests, and maps them onto the shared table for every transition. |
| Chat dictation (`AssistantChatView.tsx`) | **on the shared machine.** `idle -> listening` when the mic opens, `listening -> thinking` while it transcribes, back to `idle`; a failure lands in `error` and the next tap starts listening again through `beginListening()`. |
| Live call (`LivePhoneCallModal.tsx`) | **still its own model.** Gemini Live drives it; it has no `interrupted` state and no barge-in of its own. Next round. |
| Wake word (`handsFree.ts`) | **still its own model**: `off / listening / awake / error`. It is a listener, not a conversation, so it needs its own mapping rather than the full table. Next round. |

`voiceFromCall()` / `callFromVoice()` / `voiceEventFromCall()` are the adapters for the call;
they are the only place where two vocabularies meet.

## What the shared table is not

It is not a loop and it does not own audio. `callLoop.ts` still decides when to open a
recogniser, when to speak and when to stop; the table only answers "is this event legal here,
and where does it land". That separation is why the call's 25 original tests still pass
unmodified after the switch.
