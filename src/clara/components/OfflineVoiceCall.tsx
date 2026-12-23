import React, { useEffect, useRef, useState } from 'react';
import { Captions, ChevronLeft, Mic, MicOff, PhoneOff, Settings, Volume2, AudioLines, X } from 'lucide-react';
import { AvatarPortrait } from './AvatarPortrait';
import { CALL_SLOT } from '../lib/sofeyMedia';
import { getLookId } from '../lib/looks';

const originalHaloMask = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="941" height="1672" preserveAspectRatio="none"><path fill="white" fill-rule="evenodd" d="M 0 0 H 100 V 100 H 0 Z M 44 2.4 C 36 2.8 29 5.8 24 9.8 C 18 15 17 20 16.5 25.5 C 16 32 15 37 12.5 43 C 11.8 46 9.2 48.8 7.2 52 C 5.2 56 7 65 6.5 74 C 5.8 82 7.4 90 9 100 H 98 C 95.5 95 94 91 91 86 C 89 78 90.2 69 91.5 62 C 92.7 54 89.3 48 84 45.3 C 80 43.7 77 43 75.2 41.4 C 76.8 36 72 32 72 28 C 72.8 21 70.8 16 66.9 11 C 63.5 6 55.7 2.2 44 2.4 Z"/></svg>')}")`;
import { Capacitor } from '@capacitor/core';
import { SpeechListenError, ensureMicPermission, listenOnce, phoneSupportsLanguage, stopListening } from '../lib/listenOnce';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';
import { checkRecognitionSupport, describeRecognitionSupport } from '../lib/recognitionSupport';
import { speakOnDevice, stopDeviceSpeech } from '../lib/deviceSpeech';
import { splitForTts } from '../lib/speechText';
import { setSpeaking } from '../lib/looks';
import { holdHandsFree, handsFreeParked } from '../lib/handsFree';
import { canInterrupt, runCallLoop, type CallLoopHandle } from '../lib/callLoop';
import { isLikelyEcho, startBargeProbe } from '../lib/bargeIn';
import { AutoText, Waveform } from './primitives';
import { resetAudioFocus } from '../lib/audioFocus';
import {
  describeTiming,
  nowMs,
  recordBargeLatency,
  recordFirstAudio,
  recordFirstToken,
  recordThroughput,
  saveTimingReport,
  setTimingEnabled,
  timingEnabled,
} from '../lib/voiceTiming';
import { clearCallSession, newCallId, restorableCallSession, saveCallSession, type CallSessionState } from '../lib/callSession';
import { voiceFromCall } from '../lib/voicePhase';
import type { LiveTranscriptEntry } from '../types';

type Phase = 'starting' | 'listening' | 'thinking' | 'speaking' | 'error';
const LABEL: Record<Phase, string> = {
  starting: 'Connecting…',
  listening: 'Listening…',
  thinking: 'Thinking…',
  speaking: 'Speaking…',
  error: 'Voice problem',
};

/**
 * The recogniser plugin reports Android's raw error text. Put it in words he can
 * act on, and keep the raw text visible so nothing is hidden from him.
 */
export function plainCallError(detail?: string): string {
  const raw = (detail || '').trim();
  if (!raw) return 'The call stopped without a reason. Tap Try again.';
  // listenOnce tags its failures with a short code. Anything else is the
  // platform's own text, shown once and never wrapped in our words again, so the
  // same instruction can never appear twice inside its own quotation.
  const coded = /^(mic-denied|mic-busy|speech-service|no-answer|locale|other)\b\s*/i.exec(raw);
  const code = coded ? coded[1].toLowerCase() : '';
  const rest = coded ? raw.slice(coded[0].length).trim() : raw;
  if (code === 'mic-denied') {
    return 'Sofey is not allowed to use the microphone. Allow the microphone for Sofey in Android settings, then tap Try again.';
  }
  if (code === 'mic-busy') {
    // Say what happened and keep the phone's own words in brackets: without them
    // there is no way to tell "another app has the mic" from "our own last turn
    // has not let go yet", and the two need different fixes.
    const own = rest ? ` (${rest})` : '';
    return `The phone was still using its microphone for something else. Tap Try again.${own}`;
  }
  if (code === 'speech-service') {
    return 'This phone has no speech recognition service switched on. Turn on the Google app (Speech Services), then tap Try again.';
  }
  if (code === 'no-answer') {
    return "The phone's own recogniser never answered this turn, so nothing was heard. Tap Try again.";
  }
  if (/didn't understand|no speech input|no match/i.test(rest)) {
    return 'Sofey did not catch that. Tap Try again and start speaking right after you tap.';
  }
  if (/insufficient permissions|permission/i.test(rest)) {
    return 'The phone refused the microphone just now. Tap Try again.';
  }
  return rest || 'The call stopped without a reason. Tap Try again.';
}

const LISTEN_TIMEOUT_MS = 12000;
const LISTEN_GRACE_MS = 1500;
/** How often the call state is written to storage while it runs (a kill gives no warning). */
const SESSION_WRITE_MS = 300;

/**
 * listenOnce with a ceiling, so a recogniser start the system dropped can never
 * freeze the call on "Listening". On timeout we ask it to stop (which makes a real
 * recogniser deliver what it heard so far) and give it a short grace before giving up.
 */
async function listenWithTimeout(lang: string, onEvidence: (line: string) => void): Promise<string> {
  onEvidence('turn open · waiting for speech');
  const p = listenOnce(lang);
  p.catch(() => undefined);
  // The plugin's "recogniser ready" callback is empty, so nothing tells us the mic is
  // actually open. If start has not been refused after a moment, say so: that is the
  // difference between "listening and you are silent" and "it never started".
  const openTimer = setTimeout(() => onEvidence(`mic open · ${lang} · waiting for you to speak`), 1500);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<'timeout'>((r) => { timer = setTimeout(() => r('timeout'), LISTEN_TIMEOUT_MS); });
  try {
    const first = await Promise.race([p, timeout]);
    if (first !== 'timeout') return first;
    void stopListening();
    const late = await Promise.race([p, new Promise<string>((r) => setTimeout(() => r(''), LISTEN_GRACE_MS))]).catch(() => '');
    // Nothing came back after the ceiling and the grace. That is not a quiet room:
    // the turn opened and the recogniser never answered, and saying "silence" here is
    // what made a dead microphone look like a working one for a whole call.
    if (!late.trim()) throw new SpeechListenError('no-answer', 'no-answer');
    return late;
  } finally {
    if (timer) clearTimeout(timer);
    clearTimeout(openTimer);
  }
}

/**
 * Hands-free voice call that needs no server: listen -> Sofey answers (on-device
 * model first) -> phone voice speaks sentence by sentence -> listen again, until
 * you hang up. Talking over her cuts her off (barge-in) where the phone allows it,
 * and the speaker button always does. Mute pauses the mic, never her.
 *
 * A call that is killed with the app comes back paused, with its conversation,
 * and waits for Resume: a restored call must never hold the microphone.
 */
export const OfflineVoiceCall: React.FC<{
  open: boolean;
  name: string;
  avatarSrc: string | null;
  originalPortrait?: boolean;
  greeting: string;
  onAsk: (text: string) => Promise<string | undefined>;
  /**
   * Optional streaming variant of onAsk. When provided, the brain hands over
   * sentences as it generates them and they are spoken immediately, so she
   * starts talking on the first sentence instead of waiting for the whole reply.
   * Kept separate from onAsk so a caller (and every existing test) that does not
   * stream behaves exactly as before.
   */
  onAskStream?: (
    text: string,
    opts: { onSentence: (sentence: string) => void; onToken?: () => void },
  ) => Promise<string | undefined>;
  onHangUp: (transcript: LiveTranscriptEntry[]) => void;
  /**
   * Hand this call's microphone to the online live-call path, which recognises
   * server-side and can hear languages the phone's own recogniser cannot.
   * Absent when no online voice key is configured on this phone.
   */
  onSwitchToOnline?: () => void;
}> = ({ open, name, avatarSrc, originalPortrait, greeting, onAsk, onAskStream, onHangUp, onSwitchToOnline }) => {
  const [phase, setPhase] = useState<Phase>('starting');
  // Evidence, on screen, that audio reaches the phone's recogniser. The plugin
  // reports onBeginningOfSpeech as a `listeningState` {status:'started'} event, and
  // that only fires when it is actually hearing speech. Nothing else on this screen
  // measures the microphone, so this line is the difference between a guess and a fact.
  const [evidence, setEvidence] = useState('');
  const heardAudioRef = useRef(false);
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let remove: (() => void) | undefined;
    const rec = SpeechRecognition as unknown as { addListener?: (event: string, cb: (d: { status?: string }) => void) => Promise<{ remove?: () => void }> };
    if (typeof rec?.addListener !== 'function') return;
    try {
      void Promise.resolve(
        rec.addListener('listeningState', (data) => {
          if (data?.status === 'started') {
            heardAudioRef.current = true;
            setEvidence('turn open · speech detected');
          }
        })
      ).then((handle) => {
        remove = () => { void handle?.remove?.(); };
      });
    } catch {
      // no listener on this platform
    }
    return () => remove?.();
  }, []);
  // Backgrounding the call must let go of the microphone. The Android plugin only
  // calls stopListening() on its recogniser, never destroy(), so a session left
  // open while the app is in the background keeps the microphone and the next
  // start comes back as "the phone was still using its microphone".
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibility = () => {
      if (document.hidden) void stopListening();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);
  const [lastHeard, setLastHeard] = useState('');
  const [lastSaid, setLastSaid] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const [callLanguage, setCallLanguage] = useState(() => {
    try { return localStorage.getItem('clara_call_language') || (navigator.language || 'en-US'); } catch { return navigator.language || 'en-US'; }
  });
  const alive = useRef(false);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const transcriptRef = useRef<LiveTranscriptEntry[]>([]);
  const languageRef = useRef(callLanguage);
  languageRef.current = callLanguage;
  const askRef = useRef(onAsk);
  const askStreamRef = useRef(onAskStream);
  askStreamRef.current = onAskStream;
  // Characters of the current reply already spoken while the model was still
  // generating. The loop speaks only the remainder, so nothing is said twice.
  const spokenRef = useRef(0);
  askRef.current = onAsk;
  const hangUpRef = useRef(onHangUp);
  hangUpRef.current = onHangUp;

  const loopRef = useRef<CallLoopHandle | null>(null);
  // The greeting is frozen when the call opens. App.tsx builds it inline, so a
  // parent re-render with a different string must not restart the call.
  const greetingRef = useRef(greeting);
  // Bumped to restart the loop on the same open call (retry, language change after an error).
  // It only forces a restart: the greeting is gated by greetedRef below, so restarting never
  // repeats it. Do not "clean this up" by dropping it from the effect deps (StrictMode bug).
  const [attempt, setAttempt] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  // Set when the on-device recogniser matched nothing three turns in a row on a
  // language that is not the phone's own: the call stops claiming to listen and
  // offers the two paths that can actually hear him.
  const [langStuck, setLangStuck] = useState<{ detail: string; message?: string } | null>(null);
  // The recogniser's own words, shown in the settings panel so the next report is
  // evidence rather than inference.
  const [lastRecognizerError, setLastRecognizerError] = useState('');

  // True once this open cycle has started its first loop (and so spoken the greeting).
  const greetedRef = useRef(false);

  /* ---------------- a call that survived a kill ---------------- */

  // Read once, on the first render with the call open. A restored call is shown
  // paused: no loop, no recogniser, no hold on the mic until the user resumes.
  const restoredInit = useRef<CallSessionState | null | undefined>(undefined);
  if (restoredInit.current === undefined) restoredInit.current = open ? restorableCallSession() : null;
  const [restored, setRestored] = useState<CallSessionState | null>(restoredInit.current ?? null);
  const [resumePending, setResumePending] = useState<boolean>(Boolean(restoredInit.current));
  const sessionIdRef = useRef<string>(restoredInit.current?.id || newCallId());
  const startedAtRef = useRef<number>(restoredInit.current?.startedAt || Date.now());
  const phaseRef = useRef<Phase>(phase);
  phaseRef.current = phase;
  const saveTimer = useRef<number | null>(null);
  const lastSaveAt = useRef(0);
  // When the user tapped (call open / resume) — the start of the first-audio measurement.
  const firstAudioFrom = useRef<number | null>(null);

  /* ---------------- barge-in + timing status (shown in the call sheet) ---------------- */

  // Barge-in is off for now (see bargeIn: false in the loop config), so the sheet
  // says the truth from the first frame instead of "not tried yet".
  const [bargeState, setBargeState] = useState<'unknown' | 'on' | 'tap-only'>('tap-only');
  const [timingOn, setTimingOn] = useState(() => timingEnabled());
  const [timingLine, setTimingLine] = useState(() => describeTiming());
  const [timingPath, setTimingPath] = useState<string | null>(null);
  const [timingText, setTimingText] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      greetedRef.current = false; // a real close: the next open greets again
      setRestored(null);
      setResumePending(false);
      setTimingPath(null);
      setTimingText(null);
      // The next open is a new call, not the one that just ended.
      restoredInit.current = null;
      sessionIdRef.current = newCallId();
      startedAtRef.current = Date.now();
      setElapsed(0);
      return;
    }
    greetingRef.current = greeting;
    transcriptRef.current = [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  /**
   * Write the call to storage, throttled. Called on every transcript line, phase
   * change, mute and language change, so a process kill loses at most the last
   * few hundred milliseconds.
   */
  const persistCall = () => {
    const write = () => {
      saveTimer.current = null;
      lastSaveAt.current = Date.now();
      saveCallSession({
        id: sessionIdRef.current,
        open: true,
        phase: phaseRef.current,
        voicePhase: voiceFromCall(phaseRef.current),
        lang: languageRef.current,
        muted: mutedRef.current,
        startedAt: startedAtRef.current,
        transcript: transcriptRef.current.map((t) => ({ role: t.role, text: t.text })),
      });
    };
    if (saveTimer.current !== null) return;
    const since = Date.now() - lastSaveAt.current;
    if (since >= SESSION_WRITE_MS) write();
    else saveTimer.current = window.setTimeout(write, SESSION_WRITE_MS - since);
  };

  useEffect(() => () => {
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
  }, []);

  useEffect(() => {
    if (!open) return;
    alive.current = true;
    // A restored call is only being displayed: it must not touch the mic at all.
    if (resumePending) {
      // A call that is only being displayed is not a running call: nothing here
      // may hold the microphone or keep hands-free parked.
      alive.current = false;
      // Resuming continues the conversation; it does not greet the user again.
      greetedRef.current = true;
      const s = restored;
      if (s) {
        transcriptRef.current = s.transcript.map((t, i) => ({ id: `restored-${i}-${t.role}`, role: t.role, text: t.text }));
        const lastUser = [...s.transcript].reverse().find((t) => t.role === 'user');
        const lastHer = [...s.transcript].reverse().find((t) => t.role === 'assistant');
        if (lastUser) setLastHeard(lastUser.text);
        if (lastHer) setLastSaid(lastHer.text);
        setMuted(Boolean(s.muted));
        startedAtRef.current = s.startedAt;
        setElapsed(Math.max(0, Math.floor((Date.now() - s.startedAt) / 1000)));
      }
      return;
    }
    // Own the one Android recogniser for the whole call: hands-free is parked until hang-up.
    const releaseHold = holdHandsFree('call');
    let parked = false;
    // Set by the loop's own silence count (see onSilence below); spoken before the next listen.
    let nudgePending = false;
    const FALLBACK = "Sorry, I didn't catch that. Say it again?";
    const NUDGE = "I'm still here whenever you want to talk.";
    const remember = (role: 'user' | 'assistant', text: string) => {
      const clean = text.trim();
      if (!clean) return;
      transcriptRef.current = [
        ...transcriptRef.current,
        { id: `call-${Date.now()}-${role}`, role, text: clean },
      ];
      persistCall();
    };
    // The language is the full BCP-47 tag (en-US, ar-EG, ...), read fresh every turn.
    const speakChunk = (chunk: string) => {
      if (firstAudioFrom.current !== null) {
        recordFirstAudio(firstAudioFrom.current, nowMs());
        firstAudioFrom.current = null;
      }
      return speakOnDevice(chunk, { language: languageRef.current });
    };
    const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    // Start in a microtask. React StrictMode mounts, cleans up and mounts again in one
    // synchronous pass; the cleanup cancels the first start, so the greeting is spoken once.
    let cancelled = false;
    const start = () => {
      if (cancelled) return;
      // On the phone, ask for the microphone before the call opens, not inside the
      // first listen turn: the prompt used to arrive after he had already started
      // talking. In a browser there is nothing to ask for, so start at once and keep
      // the loop's timing exactly as it was.
      if (!Capacitor.isNativePlatform()) {
        beginLoop();
        return;
      }
      void (async () => {
        const granted = await ensureMicPermission();
        if (cancelled) return;
        if (!granted) {
          setError('mic-denied Microphone access for Sofey is off. Allow the microphone for Sofey in Android settings, then tap Try again.');
          setPhase('error');
          return;
        }
        // Ask the phone whether it can recognise this language at all, instead of
        // starting the call and inferring it from three empty turns. Android 13+ only;
        // anywhere else this returns null and the in-call detection still applies.
        // The language check is an optimisation, never a gate: if the plugin does not
        // answer, start the call anyway. Without this the screen could sit on
        // "Connecting" for ever waiting for a reply that never came.
        const support = await Promise.race([
          checkRecognitionSupport(languageRef.current),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000)),
        ]);
        if (cancelled) return;
        if (support) setLastRecognizerError(describeRecognitionSupport(support));
        if (support && support.supported === false) {
          setLangStuck({ detail: describeRecognitionSupport(support) });
          setPhase('error');
          return;
        }
        beginLoop();
      })();
    };
    const beginLoop = () => {
      if (cancelled) return;
      // Greet once per open cycle; retries and language restarts do not repeat it.
      const opening = greetedRef.current ? '' : greetingRef.current;
      greetedRef.current = true;
      setError(null);
      setPhase('starting');
      firstAudioFrom.current = nowMs();
      if (opening) {
        setLastSaid(opening);
        remember('assistant', opening);
      }
      loopRef.current = runCallLoop({
        lang: languageRef.current,
        opening,
        // Barge-in OFF. The Android plugin keeps ONE recogniser and one `listening`
        // flag for the whole app (SpeechRecognition.java:126-138), and its listener
        // calls the shared stopListening() from onError (:284-291). A second session
        // therefore stops the one that just opened, which is exactly "listening and
        // hearing nothing". One session at a time; talking over her is the Interrupt
        // button, which already works.
        bargeIn: false,
        bargeProbe: ({ onSpeech, onUnavailable }) => {
          const probe = startBargeProbe({
            lang: languageRef.current,
            onSpeech,
            onUnavailable: (reason) => {
              setBargeState('tap-only');
              onUnavailable?.(reason);
            },
          });
          if (!probe.available) setBargeState('tap-only');
          else setBargeState((s) => (s === 'tap-only' ? s : 'on'));
          return probe;
        },
        isEcho: isLikelyEcho,
        onBargeUnavailable: () => setBargeState('tap-only'),
        // Mute here means "mic off": the loop waits instead of listening. She is never silenced by it.
        isMuted: () => false,
        listen: async () => {
          while (alive.current && mutedRef.current) await sleep(250);
          if (!alive.current) return '';
          // Speak the nudge before the mic opens, so she never hears herself.
          if (nudgePending) {
            nudgePending = false;
            setLastSaid(NUDGE);
            remember('assistant', NUDGE);
            setSpeaking(true);
            try { await speakChunk(NUDGE); } finally { setSpeaking(false); }
            if (!alive.current) return '';
          }
          if (!parked) {
            // Wait for hands-free to finish parking before touching the one
            // recogniser: idle() only waits for a start in flight, parked() also
            // waits for its stop to settle.
            const parkStarted = Date.now();
            await handsFreeParked();
            parked = true;
            if (Date.now() - parkStarted > 1400) {
              // The other consumer of this plugin's single recogniser did not let go.
              // Recording it here is what turns a guess into a fact on his screen.
              setEvidence('hands-free still holding the mic');
            }
            if (!alive.current) return '';
          }
          heardAudioRef.current = false;
          let heard = '';
          try {
            heard = await listenWithTimeout(languageRef.current, (line) => setEvidence(line));
          } catch (err) {
            // A thrown turn used to leave the line frozen on "waiting for speech",
            // which is exactly what a dead recogniser looked like for a whole call.
            const detail = err instanceof Error ? err.message : String(err || 'no reason given');
            setEvidence(`turn failed · ${languageRef.current} · ${detail}`);
            throw err;
          }
          setEvidence(
            heard.trim()
              ? 'turn open · heard words'
              : heardAudioRef.current
                ? 'turn open · speech detected, nothing matched'
                : 'turn open · no audio reached the recogniser'
          );
          if (!alive.current || mutedRef.current) return '';
          return heard;
        },
        stopListening: () => { void stopListening(); },
        // The loop owns the silence count: it sees both an empty result and a "no match"
        // error, which is how Android usually reports "nobody said anything". Nudge on
        // every third silent turn. There is no second counter in this component.
        onSilence: (consecutive) => {
          if (consecutive % 3 === 0) nudgePending = true;
        },
        // A recogniser that matches nothing is not a quiet room. Three in a row on
        // a language that is not the phone's own means this phone cannot hear that
        // language, so stop saying Listening and offer the paths that can.
        onNoMatch: (consecutive, detail) => {
          setLastRecognizerError(detail);
          const callBase = (languageRef.current.split(/[-_]/)[0] ?? '').toLowerCase();
          const phoneBase = (((typeof navigator !== 'undefined' && navigator.language) || '').split(/[-_]/)[0] ?? '').toLowerCase();
          // One is enough. A recogniser with no model for the language answers every
          // turn the same way, so the second and third turn only cost him time; the
          // first one already proves the phone cannot match this language.
          if (callBase && phoneBase && callBase !== phoneBase) {
            setLangStuck({ detail });
            setPhase('error');
            loopRef.current?.stop();
          }
        },
        ask: async (text, opts) => {
          const streaming = askStreamRef.current;
          if (!streaming) {
            spokenRef.current = 0;
            try {
              return (await askRef.current(text)) || FALLBACK;
            } catch {
              return FALLBACK;
            }
          }
          spokenRef.current = 0;
          let queue: Promise<void> = Promise.resolve();
          let spokeAnything = false;
          // What he can read on the phone: first token, first audio, tokens/second.
          const askedAt = nowMs();
          let tokenCount = 0;
          let firstTokenAt: number | null = null;
          try {
            const reply = await streaming(text, {
              onToken: () => {
                tokenCount += 1;
                if (firstTokenAt === null) {
                  firstTokenAt = nowMs();
                  recordFirstToken(askedAt, firstTokenAt);
                }
              },
              onSentence: (sentence) => {
                const clean = (sentence || '').trim();
                if (!clean) return;
                if (!spokeAnything) opts?.onFirstSpoken?.();
                spokeAnything = true;
                queue = queue.then(() => speakChunk(clean)).catch(() => undefined);
              },
            });
            recordThroughput(tokenCount, nowMs() - askedAt);
            // Let the last sentence finish before the loop returns to listening.
            if (spokeAnything) await queue;
            const final = reply || FALLBACK;
            // Everything was already spoken; the loop must not repeat it.
            spokenRef.current = spokeAnything ? final.length : 0;
            return final;
          } catch {
            spokenRef.current = 0;
            return FALLBACK;
          }
        },
        spokenSoFar: () => spokenRef.current,
        speak: speakChunk,
        stopSpeaking: (reason) => {
          // The barge-in number the handoff asks for: first speech callback ->
          // audio actually stopped (the platform's own stop() resolving).
          const detected = nowMs();
          const stopped = stopDeviceSpeech();
          if (reason === 'barge') {
            void stopped.then(() => recordBargeLatency(detected, nowMs())).catch(() => undefined);
          }
          // The loop waits on this before it opens the mic again, so listening can
          // never start on top of her own voice.
          return stopped;
        },
        split: splitForTts,
        maxChunk: 220,
        onPhase: (next, detail) => {
          setPhase(next);
          setSpeaking(next === 'speaking');
          if (next === 'error') setError(plainCallError(detail));
          else if (next === 'listening') setError(null);
          persistCall();
        },
        onHeard: (text) => {
          setLastHeard(text);
          remember('user', text);
        },
        onReply: (text) => {
          setLastSaid(text);
          remember('assistant', text);
        },
      });
    };
    queueMicrotask(start);
    return () => {
      cancelled = true;
      releaseHold();
      alive.current = false;
      loopRef.current?.stop();
      loopRef.current = null;
      void stopListening();
      void stopDeviceSpeech();
      setSpeaking(false);
      // A probe still open at teardown would otherwise leave her voice ducked.
      resetAudioFocus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, attempt, resumePending]);

  // Unmuting mid-listen restarts the recognizer cleanly; muting stops it.
  useEffect(() => {
    if (!open) return;
    if (muted) void stopListening();
    persistCall();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [muted, open]);

  useEffect(() => {
    if (!open) return;
    setElapsed((e) => (e > 0 ? e : Math.max(0, Math.floor((Date.now() - startedAtRef.current) / 1000))));
    const t = window.setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => window.clearInterval(t);
  }, [open]);

  if (!open) return null;

  const paused = resumePending;

  const interrupt = () => {
    loopRef.current?.interrupt();
  };

  const hangUp = () => {
    // Silence her and the recogniser first, then hand over the transcript.
    alive.current = false;
    loopRef.current?.stop();
    loopRef.current = null;
    void stopListening();
    void stopDeviceSpeech();
    setSpeaking(false);
    clearCallSession();
    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    hangUpRef.current(transcriptRef.current);
  };
  const retry = () => setAttempt((a) => a + 1);


  /** Resume a restored call: from here on it is a real call again, and it saves again. */
  const resume = () => {
    firstAudioFrom.current = nowMs();
    setRestored(null);
    setResumePending(false);
    setAttempt((a) => a + 1);
  };

  const toggleTiming = (on: boolean) => {
    setTimingEnabled(on);
    setTimingOn(on);
    setTimingLine(describeTiming());
  };

  const saveTimings = async () => {
    const res = await saveTimingReport();
    setTimingPath(res.path);
    setTimingText(res.path ? null : res.text);
    setTimingLine(describeTiming());
  };

  const timer = `${String(Math.floor(elapsed / 60)).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`;
  const stateLabel = paused ? 'Paused' : muted ? 'Muted' : phase === 'listening' ? 'Listening' : phase === 'speaking' ? 'Speaking' : phase === 'thinking' ? 'Thinking' : phase === 'error' ? 'Issue' : 'Connecting';
  const stateColor = paused ? '#94a3b8' : phase === 'error' ? '#f43f5e' : muted ? '#94a3b8' : phase === 'speaking' ? '#22d3ee' : phase === 'thinking' ? '#fbbf24' : '#34d399';
  const warm = paused || phase !== 'speaking';
  const ringA = warm ? '#ff8a7a' : '#5eead4';
  const ringB = warm ? '#ffc58a' : '#f5d77a';
  const glow = warm ? 'rgba(255,140,110,0.22)' : 'rgba(80,220,210,0.22)';
  // Single-language captions: the most recent line, whoever said it.
  const showHer = phase === 'speaking' || !lastHeard;
  const capText = showHer ? lastSaid : lastHeard;
  const capWho = showHer ? name : 'You';
  const isAr = /[\u0600-\u06FF]/.test(capText || '');
  const setLang = (code: string) => {
    setCallLanguage(code);
    try { localStorage.setItem('clara_call_language', code); } catch {}
    persistCall();
    // A dead (error) screen restarts in the new language instead of staying dead.
    if (phase === 'error') setAttempt((a) => a + 1);
    // Ask the phone, once, whether its own recogniser has this language at all. If it
    // does not, say so now instead of after a listening turn that was never going to
    // match anything.
    void (async () => {
      const base = code.split(/[-_]/)[0] || '';
      const phoneBase = (((typeof navigator !== 'undefined' && navigator.language) || '').split(/[-_]/)[0] ?? '').toLowerCase();
      if (!base || base === phoneBase) return;
      const supported = await phoneSupportsLanguage(code).catch(() => null);
      if (supported !== false) return;
      setLangStuck({
        detail: '',
        message: `This phone's own recogniser has no ${base.toUpperCase()} on it, so no listening turn can match anything.`,
      });
      // Stop pretending to listen: the card below is the only thing left to answer.
      setPhase('error');
      loopRef.current?.stop();
    })();
  };
  const enOn = callLanguage.startsWith('en');
  const arOn = callLanguage.startsWith('ar');
  // The mic is genuinely open only in `listening`, with no mute and no paused call.
  const listeningNow = !paused && !muted && phase === 'listening';
  // Honest label. This badge shows the call phase, not a microphone level: nothing
  // on this screen measures the mic, so it must not claim the mic is open.
  const vadLabel = listeningNow
    ? 'A listening turn is open. This is the call phase, not a microphone level.'
    : 'No listening turn is open right now.';
  const dockBtn = 'w-12 h-12 rounded-full grid place-items-center border border-white/10 bg-white/10 text-white active:scale-95 transition';
  const restoredLines = restored ? restored.transcript.slice(-4) : [];

  return (
    <div className="fixed inset-0 z-[70] text-slate-100 overflow-hidden" style={{ background: '#0B0A10' }} role="dialog" aria-label={`Voice call with ${name}`}>
      <div className="absolute inset-x-0 top-0 h-[80%] pointer-events-none" aria-hidden="true">
        <div className="absolute inset-0" style={{ background: `radial-gradient(ellipse at 50% 40%, ${glow} 0%, transparent 62%)` }} />
        <div className={`absolute inset-x-0 top-0 bottom-0 overflow-hidden ${phase === 'speaking' ? 'clara-speaking' : ''} sofey-call-${paused ? 'paused' : phase}`} style={{ WebkitMaskImage: 'linear-gradient(to bottom,transparent 0,#000 16%,#000 62%,transparent 100%)', maskImage: 'linear-gradient(to bottom,transparent 0,#000 16%,#000 62%,transparent 100%)' }}>
          <AvatarPortrait src={avatarSrc} name={name} sizeClass="w-full h-full" roundedClass="rounded-none" slot={CALL_SLOT} />
        </div>
        {/* Use the same photo silhouette as the live call. */}
        {originalPortrait && getLookId() === 'photo' && <div className="absolute inset-0 pointer-events-none" style={{ WebkitMask: `${originalHaloMask} center / cover no-repeat`, mask: `${originalHaloMask} center / cover no-repeat` }}>
          <svg viewBox="0 0 300 400" preserveAspectRatio="none" className={`absolute left-[2%] top-[5%] w-[96%] h-[57%] ${phase === 'speaking' || phase === 'listening' ? 'sofey-halo-live' : ''}`}>
            <defs>
              <linearGradient id="offHaloG" x1="0" x2="1" y1="0" y2="1">
                <stop offset="0" stopColor={ringA} />
                <stop offset="1" stopColor={ringB} />
              </linearGradient>
            </defs>
            <g fill="none" strokeLinecap="round">
              <ellipse cx="150" cy="200" rx="140" ry="190" stroke="url(#offHaloG)" strokeWidth="1.6" opacity="0.85" className="sofey-halo-a" vectorEffect="non-scaling-stroke" />
              <ellipse cx="150" cy="200" rx="146" ry="180" stroke="url(#offHaloG)" strokeWidth="1.2" opacity="0.6" className="sofey-halo-b" vectorEffect="non-scaling-stroke" />
            </g>
          </svg>
        </div>}
      </div>
      <div className="absolute inset-x-0 bottom-0 h-[48%] pointer-events-none" style={{ background: 'linear-gradient(to top,#0B0A10 35%,rgba(11,10,16,0))' }} aria-hidden="true" />
      <style>{`
        @keyframes sofeyHaloA{0%{transform:rotate(-3deg) scale(1)}50%{transform:rotate(3deg) scale(1.03)}100%{transform:rotate(-3deg) scale(1)}}
        @keyframes sofeyHaloB{0%{transform:rotate(4deg) scale(1.02)}50%{transform:rotate(-4deg) scale(0.98)}100%{transform:rotate(4deg) scale(1.02)}}
        @keyframes sofeyBreath{0%,100%{transform:scale(1)}50%{transform:scale(1.035)}}
        .sofey-halo-a{transform-origin:150px 200px;animation:sofeyHaloA 6s ease-in-out infinite}
        .sofey-halo-b{transform-origin:150px 200px;animation:sofeyHaloB 8s ease-in-out infinite}
        .sofey-halo-live{animation:sofeyBreath 2.4s ease-in-out infinite}
        /* Her body follows the call: leaning in while he talks, a gentle pulse while
           she talks, slow breathing in silence. Transform only, so nothing reflows. */
        @keyframes sofeyLean{0%,100%{transform:scale(1.015) rotate(-0.5deg)}50%{transform:scale(1.035) rotate(0.45deg)}}
        @keyframes sofeySpeakPulse{0%,100%{transform:scale(1.01)}50%{transform:scale(1.04)}}
        @keyframes sofeyBreathe{0%,100%{transform:scale(1)}50%{transform:scale(1.018)}}
        .sofey-call-listening{animation:sofeyLean 5.2s ease-in-out infinite}
        .sofey-call-speaking{animation:sofeySpeakPulse 1.7s ease-in-out infinite}
        .sofey-call-thinking{animation:sofeyBreathe 3.4s ease-in-out infinite}
        .sofey-call-starting,.sofey-call-error,.sofey-call-paused{animation:sofeyBreathe 4.6s ease-in-out infinite}
        @media (prefers-reduced-motion: reduce){
          .sofey-halo-a,.sofey-halo-b,.sofey-halo-live,
          .sofey-call-listening,.sofey-call-speaking,.sofey-call-thinking,
          .sofey-call-starting,.sofey-call-error,.sofey-call-paused{animation:none}
        }
      `}</style>

      <div className="absolute inset-x-0 top-0 z-10 px-4 pt-[max(14px,env(safe-area-inset-top))] flex items-start justify-between">
        <button type="button" onClick={hangUp} aria-label="Back (ends the call)" className="w-11 h-11 rounded-full grid place-items-center bg-white/10 border border-white/10">
          <ChevronLeft className="w-5 h-5" />
        </button>
        <div className="flex flex-col items-center gap-1.5 pt-0.5">
          <h2 className="text-2xl font-display font-bold text-white leading-none">{name}</h2>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/10 px-3 py-1 text-xs text-slate-200 tabular-nums" role="status">
            <span className="w-2 h-2 rounded-full" style={{ background: stateColor }} />
            {timer} · {stateLabel}
          </span>
          <Waveform active={phase === 'speaking' || phase === 'listening'} label={phase === 'speaking' ? 'Sofey is speaking' : 'Listening'} />
        </div>
        <button type="button" onClick={() => { setTimingLine(describeTiming()); setSheetOpen(true); }} aria-label="Call settings" className="w-11 h-11 rounded-full grid place-items-center bg-white/10 border border-white/10">
          <Settings className="w-5 h-5" />
        </button>
      </div>

      <div className="absolute inset-x-0 bottom-[104px] z-10 px-4 space-y-2.5">
        {paused && (
          <div role="status" className="rounded-2xl bg-sky-950/70 border border-sky-800 px-3.5 py-2.5 text-xs text-sky-100">
            <p className="font-semibold">Call restored</p>
            <p className="mt-0.5 text-sky-200/90">The app closed while this call was open. Nothing is listening until you tap Resume.</p>
            {restoredLines.length > 0 && (
              <ul className="mt-2 space-y-1">
                {restoredLines.map((t, i) => (
                  <li key={`${i}-${t.role}`} className="text-[12px] leading-snug text-sky-100/80">
                    <span className="text-sky-300/80">{t.role === 'user' ? 'You' : name}: </span>
                    {t.text}
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-2 flex gap-2">
              <button type="button" onClick={resume} className="min-h-[44px] px-5 rounded-full bg-white/15 border border-white/20 text-sm font-semibold text-white">Resume</button>
              <button type="button" onClick={hangUp} className="min-h-[44px] px-5 rounded-full bg-white/10 border border-white/15 text-sm text-slate-200">End call</button>
            </div>
          </div>
        )}
        {langStuck && (
          <div role="alertdialog" aria-label="This phone cannot hear this language" className="rounded-2xl bg-amber-950/90 border border-amber-700 px-3.5 py-3 text-xs text-amber-100">
            <p className="font-semibold text-[13px] text-amber-50">She cannot hear you in this language on the phone's own recogniser</p>
            <p className="mt-1 text-amber-200/90">
              {langStuck.message || "A listening turn came back with nothing it could match. The waveform only shows that a turn is open, not that anything is being understood."}
            </p>
            {langStuck.detail && (
              <p className="mt-1 text-[11px] text-amber-300/80 break-words">
                Recogniser said: {langStuck.detail.replace(/^no-match\s*/i, '') || langStuck.detail}
              </p>
            )}
            <div className="mt-2.5 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => { setLangStuck(null); onSwitchToOnline?.(); }}
                disabled={!onSwitchToOnline}
                className="min-h-[44px] px-5 rounded-full bg-[#E2923E] text-[#120E0B] text-sm font-bold disabled:opacity-50"
              >
                Use online voice
              </button>
              {!onSwitchToOnline && (
                <p className="text-[11px] text-amber-300/80">Online voice needs a Google key in Settings on this phone.</p>
              )}
              <button
                type="button"
                onClick={() => { setLangStuck(null); setLang('en-US'); setAttempt((a) => a + 1); }}
                className="min-h-[44px] px-5 rounded-full bg-white/10 border border-white/15 text-sm text-slate-200"
              >
                Switch to English
              </button>
            </div>
          </div>
        )}
        {evidence && (
          <p className="mt-2 text-[10px] text-slate-400/90 text-center" aria-live="polite">
            {evidence}
          </p>
        )}
        {error && (
          <div role="alert" className="rounded-2xl bg-rose-950/80 border border-rose-800 px-3.5 py-2.5 text-xs text-rose-200 text-center">
            <p>{error}</p>
            {phase === 'error' && (
              <button type="button" onClick={retry} className="mt-2 min-h-[44px] px-5 rounded-full bg-white/15 border border-white/20 text-sm font-semibold text-white">Try again</button>
            )}
          </div>
        )}
        {!paused && (
          <div className="flex justify-end">
            <button
              type="button"
              aria-pressed={showCaptions}
              aria-label={showCaptions ? 'Hide captions' : 'Show captions'}
              onClick={() => setShowCaptions((v) => !v)}
              className={`inline-flex items-center gap-1.5 min-h-[36px] rounded-full border px-3 py-1.5 text-[11px] font-semibold active:scale-95 transition ${showCaptions ? 'bg-white/20 border-white/20 text-white' : 'bg-black/30 border-white/10 text-slate-400'}`}
            >
              <Captions className="w-4 h-4" />
              <span>Captions</span>
            </button>
          </div>
        )}
        {!paused && showCaptions && (
          <div className="rounded-[24px] bg-white/10 border border-white/10 backdrop-blur-md px-4 py-3" role="log" aria-live="polite" aria-atomic="true">
            <div className="overflow-hidden space-y-1.5" style={{ maxHeight: 112, WebkitMaskImage: 'linear-gradient(to bottom,transparent 0,#000 18px)', maskImage: 'linear-gradient(to bottom,transparent 0,#000 18px)' }}>
              {capText ? (
                <>
                  <p className="text-[10px] uppercase tracking-wide text-slate-400">{capWho}</p>
                  <AutoText as="p" text={capText} className={`text-[15px] leading-snug ${isAr ? 'text-amber-100/90' : 'text-white'}`} />
                </>
              ) : (
                <p className="text-xs text-slate-400 text-center py-3">Captions appear here as you talk.</p>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="absolute inset-x-0 bottom-0 z-10 px-3 pb-[max(14px,env(safe-area-inset-bottom))]">
        <div className="mx-auto max-w-md flex items-center justify-between gap-1.5 rounded-full bg-white/10 border border-white/10 backdrop-blur-md px-3 py-2.5">
          <div className="flex rounded-full bg-black/30 p-0.5 text-[11px] font-semibold" role="group" aria-label="Call language">
            <button type="button" aria-pressed={enOn} onClick={() => setLang('en-US')} className={`px-2.5 py-1.5 rounded-full ${enOn ? 'bg-white/20 text-white' : 'text-slate-400'}`}>EN</button>
            <button type="button" aria-pressed={arOn} onClick={() => setLang('ar-EG')} className={`px-2.5 py-1.5 rounded-full ${arOn ? 'bg-white/20 text-white' : 'text-slate-400'}`}>AR</button>
          </div>
          <button type="button" onClick={() => setMuted((m) => !m)} aria-label={muted ? 'Unmute microphone' : 'Mute microphone'} aria-pressed={muted} className={`${dockBtn} ${muted ? '!bg-amber-500 !text-slate-950' : ''}`}>
            {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          </button>
          <button type="button" onClick={hangUp} aria-label="Hang up" style={{ background: '#ef4444' }} className="w-[72px] h-[72px] -my-3 rounded-full text-white grid place-items-center shadow-lg shadow-rose-900/50 active:scale-95 transition">
            <span className="flex flex-col items-center gap-0.5 text-[10px] font-semibold"><PhoneOff className="w-6 h-6" />End Call</span>
          </button>
          <button type="button" onClick={interrupt} disabled={paused || !canInterrupt(phase)} aria-label="Interrupt her" title={bargeState === 'tap-only' ? 'This phone cannot listen while she speaks, so tapping here is how you stop her' : 'Stop her mid-reply'} className={`${dockBtn} disabled:opacity-40`}>
            <Volume2 className="w-5 h-5" />
          </button>
          {/* No LISTEN badge and no pulsing ring any more. Nothing on this screen
              measures the microphone, and a green light that pulsed on every turn read
              as "she is hearing you" on a phone that was hearing nothing at all. The
              call phase is named once, in the pill at the top. */}
          <div
            className={`${dockBtn} relative`}
            role="img"
            aria-label={vadLabel}
            title={vadLabel}
          >
            <AudioLines className="w-5 h-5 text-slate-300" />
          </div>
        </div>
      </div>

      {sheetOpen && (
        <div className="absolute inset-0 z-20 flex flex-col justify-end bg-black/60" onClick={() => setSheetOpen(false)}>
          <div className="rounded-t-[28px] bg-[#16141f] border-t border-white/10 px-5 pt-4 pb-6 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Call settings</h3>
              <button type="button" onClick={() => setSheetOpen(false)} aria-label="Close" className="w-9 h-9 rounded-full grid place-items-center bg-white/10"><X className="w-4 h-4" /></button>
            </div>
            <label className="text-xs text-slate-300 flex items-center justify-between gap-3">
              Call language
              <select value={callLanguage} onChange={(e) => setLang(e.target.value)} className="rounded-lg bg-white/10 border border-white/20 px-2 py-1 min-h-[40px] text-white">
                <option className="text-slate-900" value="en-US">English</option>
                <option className="text-slate-900" value="ar-EG">العربية (مصرى)</option>
                <option className="text-slate-900" value="ar-SA">العربية</option>
                <option className="text-slate-900" value="fr-FR">Français</option>
              </select>
            </label>
            <p className="text-[11px] text-slate-400">On-device engine. Works offline and uses your phone's installed speech services. Captions show one language, as spoken. The badge under the waveform shows the call phase (LISTEN while a listening turn is open); it is not a microphone level.</p>
            <div className="rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 space-y-1.5">
              <p className="text-[11px] text-slate-300">
                Talk-over: <span className="font-semibold text-white">{bargeState === 'tap-only' ? 'tap only on this phone' : bargeState === 'on' ? 'on' : 'not tried yet'}</span>
              </p>
              <label className="flex items-center justify-between gap-3 text-[11px] text-slate-300">
                Record voice timings (debug)
                <input type="checkbox" checked={timingOn} onChange={(e) => toggleTiming(e.target.checked)} aria-label="Record voice timings" className="h-4 w-4" />
              </label>
              <p className="text-[11px] text-slate-400">{timingLine}</p>
              <p className="text-[11px] text-slate-400 break-words">
                Recogniser: <span className="text-slate-200">{lastRecognizerError || 'nothing reported yet'}</span>
              </p>
              <button type="button" onClick={saveTimings} className="min-h-[38px] px-3 rounded-full bg-white/10 border border-white/15 text-[11px] font-semibold text-white">Save timing file</button>
              {timingPath && <p className="text-[11px] text-emerald-300">Saved to {timingPath}</p>}
              {timingText && (
                <textarea readOnly value={timingText} aria-label="Voice timing report" className="w-full h-28 rounded-lg bg-black/40 border border-white/10 p-2 text-[10px] text-slate-200" />
              )}
              <p className="text-[10px] text-slate-500">Recorded, not claimed: the numbers are what the app can see from JavaScript. Judge the pass lines on the phone.</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
