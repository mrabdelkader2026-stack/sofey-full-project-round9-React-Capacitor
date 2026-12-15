# Sofey round checklist

Run every item before a round reaches Sameh. Each item names the failure it prevents and
how to check it here, in this app. If an item cannot be checked, say so in the delivery
note instead of skipping it silently.

Built from the rounds that went wrong: the StrictMode double mount (round 2), the shared
Android recogniser (round 3), the silence counter that never fired on a phone (round 3), and
the four findings a static review raised on round 4 (T11-T14). A finding that got past this
list becomes an item on it.

## The five hard gates

1. `npx tsc --noEmit` prints nothing. Zero errors is the gate; there is no baseline to
   compare against any more. If it ever goes above zero, that is the round's problem to fix
   before anything ships. (Until December 10 the gate was "identical to a 184-line baseline",
   but 157 of those lines came from a dead legacy `src/App.tsx` nobody imports, so the number
   measured noise. That dead tree was deleted on 2026-12-10.) New test files count here
   first: a broken mock path shows up as a tsc error.
2. The full `npx vitest run` is green, and the count only goes up. Current: 122.
3. `npm run build` succeeds.
4. Every new guard has a mutation check: remove it, watch the test fail, put it back.
   A guard with no failing mutation is not proven.
5. Every changed file was read in full, and the delivery note has a tested / not tested
   list. No zip without both.

## Trap list

### T1 - StrictMode double mount
TanStack Start's default client entry mounts StrictMode, so in dev every effect runs,
cleans up, and runs again in one synchronous pass. Anything that starts hardware, speaks,
or takes a hold must be idempotent or gated.
- The greeting is spoken once per open cycle through `greetedRef` (OfflineVoiceCall.tsx),
  and the loop starts in a `queueMicrotask` guarded by `cancelled`.
- Check: `OfflineVoiceCall.test.tsx` - "StrictMode: greeting reaches speakOnDevice exactly
  once" and "close then reopen greets again (also in StrictMode)". Any new component that
  speaks or listens needs the same pair.

### T2 - One Android recogniser, one owner
`@capacitor-community/speech-recognition` holds a single recogniser. A second `start()`
cancels and destroys the first, and the destroyed promise may never settle. There are
exactly three users: `lib/handsFree.ts`, `lib/listenOnce.ts` (only via OfflineVoiceCall),
and `components/AssistantChatView.tsx`.
- Any new caller must take `holdHandsFree()` for as long as it owns the mic, or run through
  `withRecognizer()` for a single start. Never call `SpeechRecognition.start` directly.
- The hands-free loop parks on `holds > 0`; the web restart in `onend` also checks it.
- Check: `lib/recognizerGate.test.tsx` - max concurrent starts never above 1, no start from
  hands-free while a call holds, resumes after release, holds are reference counted.

### T3 - Never await a plugin start() unbounded
A start the plugin destroyed can hang forever, which freezes whatever awaited it.
- hands-free: 15 s start guard (`START_GUARD_MS`).
- the call: 12 s listen ceiling plus 1.5 s grace after `stopListening()`.
- `handsFreeIdle()`: 1.5 s cap before another owner starts.
- Check: "a hung recogniser start cannot freeze the call" and "handsFreeIdle waits for a
  start in flight but never longer than its cap".

### T4 - BCP-47 tags intact
The full tag (`en-US`, `ar-EG`) goes unchanged to `listenOnce`, `speakOnDevice`, and the
hands-free recogniser. Never slice it to two letters, never map it to a language name,
never rebuild it from a label.
- Check: "passes the full BCP-47 language to both listenOnce and speakOnDevice".

### T5 - Effect dependency arrays
Restart triggers are deliberate. `attempt` is in the loop effect's deps on purpose and the
comment says so; dropping it "because it looks unused" reintroduces the StrictMode bug.
- Every effect that starts or stops hardware has a cleanup that reverses it exactly once.
- Callbacks read through refs (`askRef`, `mutedRef`, `languageRef`, `greetingRef`) so a
  re-render cannot swap the loop's dependencies underneath it.

### T6 - One counter per signal
The silence nudge used to be counted twice: once here and once in `callLoop`. Worse, the
component's counter only saw a resolved empty string, while Android usually reports "nobody
spoke" as a no-match error, which `listenOnce` rethrows. On a phone the nudge would never
have fired.
- Silence is counted in one place (`callLoop.ts`, `consecutiveSilence`) and consumed through
  `onSilence`. Do not add a second counter for the same event.
- Check: "nudges on the third silent turn (counted once, by the loop) and again on the sixth".

### T7 - Holds are reference counted, released first
`holdHandsFree()` returns an idempotent release. Release is the first line of the cleanup,
before stopping anything else, so a crash later in cleanup cannot leak the hold.
- A double release must not drop someone else's hold. Playback (App.tsx), the offline call,
  and the Gemini call each hold their own.

### T8 - Mic owners are not only the recogniser
`components/LivePhoneCallModal.tsx` opens the mic with `getUserMedia` plus AudioContext and
streams to Gemini Live; it holds the gate for the whole call. `AssistantChatView`'s web
branch records with MediaRecorder and is still ungated (web only, recorded as a next-stage
item). When adding a mic user, decide explicitly whether it needs the gate.
- Check: `components/LivePhoneCallModal.test.tsx` - hands-free parked while open, resumes on
  close, no leak when hands-free was not running.

### T9 - She must never hear herself
The mic is closed while she speaks: the nudge is spoken before the next listen, TTS and
listening never overlap, and a hold stops hands-free the moment she starts a message.
- Check: the call's mute test and the nudge test; a hold taken at playback in App.tsx.

### T10 - Open cycles are idempotent
Greeting, transcript, and hold are per open cycle. Close then reopen must greet again and
leave no hold behind. Check "close then reopen greets again (also in StrictMode)".

### T11 - Every wait on a plugin promise needs a ceiling
`withRecognizer()` holds the recogniser and releases it in a `finally`, but a `finally` only
runs when the awaited call settles. A `start()` the plugin dropped never settles, so the hold
leaked and hands-free stayed parked until the app restarted.
- Rule: pass `maxMs` to `withRecognizer()` for any plugin call that can hang (the chat mic
  uses `CHAT_MIC_MAX_MS`, 60 s), and cap any other wait on a plugin promise.
- Check: "withRecognizer releases the hold when its start never settles" and "a start that
  never settles releases the hold, so hands-free is not parked forever".

### T12 - A hold is not the same as a free mic
Taking the hold sends `stop()` to hands-free, but the recogniser takes time to let go. The
Gemini call opened `getUserMedia` immediately after taking the hold, so both owners captured
for as long as the stop took.
- Rule: before opening the mic yourself, `await handsFreeParked()` (capped), not just
  `handsFreeIdle()`, which only covers a `start()` in flight.
- Check: "opens the mic only after hands-free has actually stopped" (slow-stop fake).

### T13 - Take the hold where the effect happens, not one commit later
The playback hold lived in a `useEffect` keyed on `playingMessageId`, so it ran a commit
after `playSpeech()` began, and speech could start while hands-free was still listening.
- Rule: if a function starts or stops audio or the mic, take and release the hold inside that
  function, synchronously, not in an effect that observes its state.
- Check: "a hold taken synchronously stops hands-free before any await (the playback
  pattern)". App.tsx itself has no component test; the mechanism is what is covered.

### T14 - User-initiated async actions need a synchronous in-flight guard
`toggleRecording` set `transcribing` only after two awaited permission checks, so two quick
taps both got through and started two recognisers.
- Rule: guard with a `useRef` set before the first `await` and cleared in `finally`; the
  `disabled` attribute and state flags land a render too late.
- Check: "two taps in the same tick start exactly one recogniser".

### T15 - A stop must end the wait, not only the sound
`stopSpeech()` paused the audio element, but `playSpeech()` was awaiting a promise that only
`onended` / `onerror` could settle. Pausing fires neither, so the await never returned, the
`finally` never ran, and the hands-free hold leaked: the wake word stayed parked until the
app restarted. Every interruption leaked one more hold. The device-voice branch had the same
shape (a stopped phone voice may never settle its `speak()` promise).
- Rule: whoever stops the playback ends the wait and releases the hold, and the release is
  idempotent so the playback's own `finally` can call it again. `lib/playbackHold.ts` owns
  both halves.
- Check: "stopping cloud speech mid-playback ends the wait, frees the mic and hands-free
  resumes once", plus "a second message replacing the first leaks no hold".

### T16 - Nothing dials out unless the user turned online mode on
Two things used to reach the network with no switch involved: the Her-tab weather check on
mount (with a spinner) and the health probe. The probe also ran whenever a server address was
in the build. Both now ask `onlineFeaturesAllowed()` (online mode on, device online, backend
answered) before anything else, the weather card falls back to the cached reading labelled
with its age, and calendar/contacts ride along with a chat request only if the user turned
that on (off by default). The Settings card shows what the last request contained.
- Rule: every unrequested network call asks `onlineFeaturesAllowed()` first. User-initiated
  actions (sign-in, book search, a web search they configured) are their own consent.
- Check: "the health probe never runs while the switch is off", "a card with online mode off
  shows the cached weather and never fetches", "the chat request does not carry contacts or
  the calendar by default", and the clean-install test that no /api call fetches at all.

### T17 - Barge-in is a real listener, and it can never hang the call
`bargeIn: false` meant the speaker button was the only way to stop her. Turning the flag on
was not enough either: the loop reused `listenOnce()` as its probe, which asks for one result
with no partials, so nothing fired until the user finished a whole sentence, and that probe
fought the next listening turn over the one Android recogniser. `lib/bargeIn.ts` now opens a
dedicated session with partial results: the first partial word stops her, with no final
transcript, no brain round trip and no timer. `lib/audioFocus.ts` ducks her to 45% while that
session is open so the user is louder than her in the mic, and the duck is released on every
exit path, including a failed start. A platform that refuses to listen while TTS plays reports
unavailable once and the call carries on with tap-to-interrupt. `isLikelyEcho()` stops her own
voice through the speaker from counting as an interruption.
- Rule: one probe per speaking turn, opened after the audio starts and stopped before the next
  listening turn; never awaited; every exit releases the duck.
- Check: "stops her on the first partial word and makes it the next turn", "ducks her voice
  for exactly as long as the probe is open", "is safe to stop twice", "reports unavailable
  instead of throwing when the platform refuses to open", "keeps the call alive and tappable
  when the platform refuses to listen while she speaks", "ignores her own voice coming back
  through the speaker".

### T18 - A stuck TTS promise must not park the call
A `speak()` the platform never settles (the usual cause: `stop()` arriving mid-utterance)
would keep the loop inside `speaking` forever: no listening, no barge-in, no way out but hang
up. Every chunk now goes through `awaitSpeak()`, which stops waiting the moment she is
interrupted or the call stops, and has a 60 s ceiling of its own.
- Rule: never `await` a platform audio promise without a way out that does not depend on that
  promise.
- Check: "never stays stuck in speaking when the platform never settles its speak()",
  "gives up on a chunk that never settles rather than parking the call".

### T19 - A restored call is not a running call
The app can be killed mid-call, so the call is written to storage while it runs (open, phase,
language, mute, transcript). On relaunch it comes back **paused**, showing the conversation,
and starts nothing: no loop, no recogniser, no hands-free hold, until the user taps Resume.
Otherwise a killed call would come back holding the mic for a conversation nobody is having.
- Rule: restoring state never starts audio or a recogniser; the resume is a user action.
- Check: "a call that survived a kill comes back paused, with its conversation and no
  microphone" (asserts `listenOnce` and `speakOnDevice` were never called), "Resume makes it a
  real call again, continuing the same conversation without a second greeting", "hanging up
  clears the saved call so it is not offered back".

## One voice phase machine

`lib/voicePhase.ts` holds the six phases (idle, listening, thinking, speaking, interrupted,
error) and the transition table between them. The offline call (`callLoop.ts` reduces through
it, keeping its own phase names for its UI) and chat dictation (`AssistantChatView.tsx`) both
use it now. The live call (`LivePhoneCallModal.tsx`) and the wake word (`handsFree.ts`:
off/listening/awake/error) still carry their own models and are the remaining two; see
`VOICE_PHASE_MACHINE.md`.

## The legacy copy is gone

The root-level legacy copy of the app (the old `src/App.tsx`, `src/components/**`,
`src/hooks/**`, the generated gateway types, `src/lib/utils.ts` and the two Supabase auth
helpers: 55 files) was deleted on 2026-12-10 with Sameh's approval. Nothing imported it; the
live entry is `src/routes/index.tsx` -> `@/clara/App`. The matching `exclude` entry in
`tsconfig.json` and `ignores` entries in `eslint.config.js` were removed in the same change,
so tsc and lint now cover the whole tree and the gate is still zero errors.

Note that `npm run lint` is still red for its own reasons (about 5,300 problems, almost all
`prettier/prettier` formatting across files nobody has reformatted). Lint is not one of the
hard gates until someone decides to run `--fix` over the tree.

## Untouchables

- `lib/listenOnce.ts` stays as it is: no changes to how a single utterance is captured.
- `lib/deviceSpeech.ts` has exactly one change, the volume it speaks at (`speechVolume()`,
  which is 1 unless a barge-in probe has the mic open). Nothing else in it moved.
- `callLoop.ts` is no longer untouched: it now reduces through the shared phase table, takes a
  `bargeProbe`, and waits for speech through `awaitSpeak()`. Its public shape (phase names,
  events, `runCallLoop`, `canInterrupt`) is unchanged, and all 25 of its original tests still
  pass unmodified.
- The offline brain, model files, and the default character/look system stay untouched.
- appId stays `com.clara.personalassistant`. Signing and the APK build are Sameh's, through
  his GitHub secret. Never claim an APK.
- Back up / Restore keeps excluding secrets, the offline model registry, and model files.

## Only a phone can settle these

Keep this list current; it is what the delivery note should quote when something is
untested.
- Whether a destroyed Android `start()` hangs or rejects (drives T3's caps).
- Whether Android reports silence as a no-match error rather than an empty result (T6).
- Whether parking hands-free actually frees the mic for `getUserMedia` in the Gemini call.
- Real listen latency against the 12 s ceiling, and against the 60 s chat-mic ceiling.
- How long Android takes to release the mic after `stop()`, which is what the 1.5 s parked
  wait has to cover.
- The web hold path: it has no test at all.
- Whether Android lets a SpeechRecognizer start while TextToSpeech is playing, and whether it
  reports the recogniser as busy right after a barge-in probe stops (T17).
- Whether `TextToSpeech.stop()` resolves before or after the speaker actually goes quiet, which
  is what the barge-in number in the timing file really measures.
- The two pass lines themselves: barge-in 200 ms and first audio 800 ms. The harness records
  the numbers; only his phone can settle them.
- Whether ducking to 45% is enough to stop her own voice being transcribed as an interruption
  on a loudspeaker, or whether it needs to go lower on his handset.

## UI round, 15 Dec: Together screen

Done on branch `ui-dec15` (cut from `step1-native-engine`); the palette, the light theme and the
Talk portrait are untouched.

- Fixed 236 dp stage band above the feed, holding the portrait at 150 dp with a status chip, so
  three full bubbles fit under it.
- Compact header: 32 dp avatar, one-line name, one status line driven by the engine that is
  actually answering, 44 dp overflow target.
- Composer: three separate 48 dp targets (attach, field, send) with a 12 px gap.
- Bubbles at 80 % width, direction decided per run (Arabic `dir="rtl" lang="ar"`, Latin runs in
  `<bdi dir="ltr">`).
- Bottom nav: accent bar plus `aria-current` on the active tab; order and names unchanged
  (Together, Talk, Her, Routines, Engine).
- Primitives behind it: `StatusDot`, `Waveform`, `TypingBubble`, `AutoText`, `BubbleText`, and the
  `sf-*` class layer with his colours as tokens.

Still to do in this round: Her, Routines, Engine.
